"""Simulate data arriving in 3 parts. After each part, retrain the tuned SVM (through MLPro's SklearnRegressorSL)
on all data received so far and register it as a new version in a local MLflow registry (mlflow_dir/)."""
import os, pandas as pd, numpy as np, mlflow, mlflow.sklearn
from mlflow.models import infer_signature
from mlflow.tracking import MlflowClient
from sklearn.compose import TransformedTargetRegressor
from sklearn.multioutput import MultiOutputRegressor
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVR

from mlpro.bf import Log
from promote import promote_if_better
from pipeline import COLS_IN, COLS_OUT, SklearnRegressorSL, make_space, scores

N_PARTS, NAME = 3, "cl_cd_surrogate"
SVM_PARAMS = dict(C=5.269208749519732, epsilon=0.041253633760033284, gamma=0.09631311718619744)  # from cv_tune.py
ROOT = os.path.abspath("mlflow_dir")
os.makedirs(f"{ROOT}/artifacts", exist_ok=True)
mlflow.set_tracking_uri(f"sqlite:///{ROOT}/mlflow.db")  # registry needs a DB backend; models go to mlflow_dir/artifacts
if mlflow.get_experiment_by_name(NAME) is None:
    mlflow.create_experiment(NAME, artifact_location=f"file://{ROOT}/artifacts")
mlflow.set_experiment(NAME)

# 1. data "arrives" in parts
os.makedirs("data_parts", exist_ok=True)
tr = pd.read_csv("train.csv").sample(frac=1, random_state=0).reset_index(drop=True)
for i, idx in enumerate(np.array_split(np.arange(len(tr)), N_PARTS), 1):
    tr.iloc[idx].to_csv(f"data_parts/part_{i}.csv", index=False)
te = pd.read_csv("test.csv")

sp_in, sp_out = make_space(COLS_IN), make_space(COLS_OUT)
client = MlflowClient()
seen = pd.DataFrame()
for i in range(1, N_PARTS + 1):
    seen = pd.concat([seen, pd.read_csv(f"data_parts/part_{i}.csv")], ignore_index=True)
    # scalers live inside the model, so it takes raw inputs and returns physical C_L, C_D
    est = TransformedTargetRegressor(
        regressor=make_pipeline(StandardScaler(), MultiOutputRegressor(SVR(**SVM_PARAMS))),
        transformer=StandardScaler())
    f = SklearnRegressorSL(p_input_space=sp_in, p_output_space=sp_out, p_logging=Log.C_LOG_NOTHING, p_estimator=est)
    f.adapt(p_dataset=(seen[COLS_IN], seen[COLS_OUT].values))  # MLPro adaptation
    model = f.get_model()
    pred = model.predict(te[COLS_IN])
    m = scores(te[COLS_OUT].values, pred)
    with mlflow.start_run(run_name=f"parts_1_to_{i}"):
        mlflow.log_params({**SVM_PARAMS, "parts_used": i, "n_train_rows": len(seen)})
        mlflow.log_metrics({k.replace("%", "pct"): v for k, v in m.items()})
        mlflow.log_metric("score", (m["C_L_R2"] + m["C_D_R2"]) / 2)
        mlflow.sklearn.log_model(model, name="model", registered_model_name=NAME,
                                 signature=infer_signature(te[COLS_IN].head(5), pred[:5]),
                                 input_example=te[COLS_IN].head(2))
    print(f"v{i}: rows={len(seen)}  CL R2={m['C_L_R2']:.4f}  CD R2={m['C_D_R2']:.4f}", flush=True)

    version = max(int(v.version) for v in client.search_model_versions(f"name='{NAME}'"))
    print("   ", promote_if_better(client, NAME, version), flush=True)
print("aliases:", client.get_registered_model(NAME).aliases)
