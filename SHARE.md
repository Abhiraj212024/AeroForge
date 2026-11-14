# CL / CD surrogate models (MLPro)

Predicts the lift coefficient (C_L) and drag coefficient (C_D) of a 3D wing from 7 inputs, replacing slow RANS CFD runs.
Models are trained through the MLPro framework (`SLAdaptiveFunction` wrappers and the pool `PyTorchMLP`),
tracked and versioned in a local MLflow registry, and served by a small FastAPI app.

- **Inputs (7):** `aspect_ratio, taper_ratio, twist_tip_deg, angle_of_attack, naca_m, naca_p, naca_t`
- **Outputs (2):** `C_L, C_D`
- **Data:** `train.csv` (3987 rows), `test.csv` (490 rows). There is no flap-deflection column.

There is **no MLPro API key**. MLPro is an open-source library that runs locally. Nothing here needs a key or login.

## 1. Setup

Run everything from this folder. Use one Python environment (here it is the `MLPro/` virtualenv; do not copy that folder to someone else, recreate it).

```
python -m venv MLPro && source MLPro/bin/activate
pip install "mlpro[full]" scikit-learn torch xgboost joblib optuna mlflow fastapi uvicorn
```

Versions used: Python 3.15, mlpro 2.2.1, torch 2.15.0, scikit-learn 1.9.1, xgboost 3.4.1, optuna 5.0.0,
mlflow 3.18.0, fastapi 0.162.7. Pickled sklearn/XGBoost models can fail to load across versions, so match these
or retrain. This setup has not been tested on another machine. `torch` is a large download.

## 2. What each file does

| File | Purpose |
|---|---|
| `pipeline.py` | Core code: MLPro spaces, `SklearnRegressorSL` wrapper, MLPro MLP builder, metrics. Running it trains 6 default models (random forest, XGBoost, KNN, SVM, two MLPs) and saves them to `artifacts/` (about 3 min). |
| `cv_tune.py` | 5-fold cross-validation and Optuna tuning (CV on `train.csv` only), then tuned test scores. Saves to `artifacts_tuned/`. Slow (SVM and MLP dominate); it can take an hour or more. |
| `train_versions.py` | Splits `train.csv` into 3 parts (`data_parts/`), trains the tuned SVM on 1, 1+2, 1+2+3 parts, registers each as a model version in MLflow, then auto-promotes (see below). Quick (about 10 s). |
| `promote.py` | The promote/demote rule used by `train_versions.py`. |
| `api.py` | FastAPI server that pulls models from the MLflow registry. |
| `predict.py` | Older standalone helper that loads from `artifacts/` (the untuned models). The API supersedes it. |
| `mlflow_dir/` | The MLflow registry: `mlflow.db` plus model files. |

## 3. Run order

```
python pipeline.py          # optional: default models and baseline scores -> artifacts/
python cv_tune.py           # optional and slow: CV + Optuna -> artifacts_tuned/{cv,test}_results.csv, best_params.json
python train_versions.py    # build the versioned registry in mlflow_dir/
uvicorn api:app --port 8000 # serve it
```

Only the last two are needed to run the API. `train_versions.py` uses SVM settings hardcoded from a previous `cv_tune.py` run.
Re-running it adds new versions to the existing registry, so delete `mlflow_dir/` first for a clean start.
Scripts import each other (`pipeline`), so run them from this folder.

## 4. Model versions and promotion

Data "arrives" in parts. After each part, the model is retrained on all data so far and registered as a new version
(`cl_cd_surrogate`, versions 1, 2, 3). The score is the mean of C_L R² and C_D R² on `test.csv`.

- Strictly better than the current `champion` → the new version becomes `champion`, and the old one is demoted to `previous` (for rollback).
- Not better (a tie counts as not better) → the new version is tagged `rejected` and `champion` is unchanged.

Current result: v1 → v2 → v3 each improved, so v3 (all data) is `champion`, and v2 is `previous`. The rejection path was tested on fake scores only.
`previous` and `rejected` each point at one version, so a newer one overwrites the older.

## 5. The API

Start: `uvicorn api:app --port 8000`. Interactive docs: http://localhost:8000/docs

- `GET /models`: lists all versions with aliases, training rows and test metrics.
- `POST /predict?version=<champion|previous|1|2|3>`: body is a JSON list of wings, and `version` defaults to `champion`.

```
curl -X POST "localhost:8000/predict?version=champion" -H 'content-type: application/json' \
  -d '[{"aspect_ratio":9.485,"taper_ratio":0.821,"twist_tip_deg":-3.334,"angle_of_attack":7.2,"naca_m":2,"naca_p":5,"naca_t":13}]'
# {"version":"champion","predictions":[{"C_L":0.4205,"C_D":0.0283}]}
```

Models take raw (unscaled) inputs and return C_L and C_D in physical units, because the scalers are inside the model.
An unknown version returns a 404. The API caches each model after its first load, so **restart it after a promotion** to serve the new `champion`.
There is no authentication; keep it on a trusted network.
The API reads the registry from `mlflow_dir/mlflow.db`; set `MLFLOW_TRACKING_URI` to point it elsewhere.

## 6. Results (held-out `test.csv`, tuned models)

| Model | C_L R² | C_L MAPE | C_D R² | C_D MAPE |
|---|---|---|---|---|
| SVM | 0.972 | 3.7% | 0.982 | 5.6% |
| MLP (MLPro) | 0.957 | 5.9% | 0.978 | 8.9% |
| XGBoost | 0.956 | 5.7% | 0.947 | 9.1% |
| Random forest | 0.943 | 6.7% | 0.967 | 8.3% |
| KNN | 0.900 | 11.4% | 0.889 | 14.4% |

5-fold CV on `train.csv` is lower (R² about 0.85–0.88); SVM is still best. See the data note below.

## 7. Known issues and limits

- **Training-data outlier:** `train.csv` has C_D down to −0.28 (negative drag, almost certainly a failed CFD run), and C_L up to 0.84 against 0.70 in `test.csv`. This probably explains why CV scores are lower than test scores. It has not been verified or cleaned.
- **Small tuning budgets:** SVM used 15 Optuna trials, and the MLP used 4 trials on one split. The MLP in particular is not tuned thoroughly.
- **Small CV leak:** the scalers were fit on all of `train.csv` before CV.
- **MAPE** is unstable where C_L is near 0, so quote R² and RMSE alongside it.
- **Moving `mlflow_dir/`:** the registry stores absolute paths. If the folder moves, model loading breaks; rerun `train_versions.py` in the new location instead.
- **Not built:** learning-curve, residual and feature-importance plots, and gradient boosting / GPR / polynomial baselines from the original plan.
