"""MLPro surrogate comparison: RF, XGBoost, KNN, SVM (wrapped sklearn) + two MLPro PyTorchMLPs. Saves to artifacts/."""
import os, joblib, numpy as np, pandas as pd, torch
from sklearn.ensemble import RandomForestRegressor
from sklearn.multioutput import MultiOutputRegressor
from sklearn.neighbors import KNeighborsRegressor
from sklearn.svm import SVR
from xgboost import XGBRegressor
from sklearn.metrics import r2_score, mean_squared_error, mean_absolute_percentage_error
from sklearn.preprocessing import StandardScaler

from mlpro.bf import Log
from mlpro.bf.math import Dimension, ESpace, Element
from mlpro.sl import SLAdaptiveFunction
from mlpro.sl.pool.afct.fnn.pytorch.mlp import PyTorchMLP

COLS_IN = ["aspect_ratio", "taper_ratio", "twist_tip_deg", "angle_of_attack", "naca_m", "naca_p", "naca_t"]
COLS_OUT = ["C_L", "C_D"]  # no flap column in your CSVs, so 7 inputs


def make_space(names):
    # ESpace, not MSpace: MSpace.distance() raises NotImplementedError and SL online adapt calls it
    s = ESpace()
    for n in names:
        s.add_dim(Dimension(p_name_short=n, p_base_set=Dimension.C_BASE_SET_R))
    return s


class SklearnRegressorSL(SLAdaptiveFunction):
    """Wraps any multi-output sklearn regressor behind MLPro's SLAdaptiveFunction."""
    C_NAME = "SklearnRegressorSL"

    def __init__(self, p_estimator, **kw):
        self._estimator = p_estimator  # must be set first: base __init__ calls _setup_model()
        super().__init__(**kw)

    def _setup_model(self):
        return self._estimator  # becomes self._sl_model

    def _adapt_offline(self, p_dataset):
        X, y = p_dataset  # (X, y) arrays; MLPro passes p_dataset through untyped
        self._sl_model.fit(X, y)
        return True

    def _map(self, p_input, p_output=None, p_dim=None):
        p_output.set_values(self._sl_model.predict(np.asarray(p_input.get_values()).reshape(1, -1))[0])
        return p_output


def make_mlp(sp_in, sp_out, hidden=64, layers=3, lr=1e-3):
    return PyTorchMLP(
        p_input_space=sp_in, p_output_space=sp_out,
        p_num_hidden_layers=layers, p_hidden_size=hidden,
        p_activation_fct=torch.nn.Tanh(),
        p_output_activation_fct=torch.nn.Identity(),  # default None breaks nn.Sequential
        p_optimizer=torch.optim.Adam, p_loss_fct=torch.nn.MSELoss,  # class, instantiated by MLPro
        p_learning_rate=lr, p_logging=Log.C_LOG_NOTHING)


def fit_mlp(f, X, y, epochs=300, bs=128, seed=0):
    g = torch.Generator().manual_seed(seed)
    X, y = torch.tensor(X, dtype=torch.float), torch.tensor(y, dtype=torch.float)
    for _ in range(epochs):
        idx = torch.randperm(len(X), generator=g).split(bs)
        f.adapt(p_dataset=[(X[i], y[i]) for i in idx])  # _adapt_offline iterates (input, target) tensor pairs


def predict(f, X, sp_in):
    """Row-by-row through MLPro's map(); returns (n, 2) array."""
    out = []
    for row in X:
        e = Element(sp_in); e.set_values(row)
        out.append(np.asarray(f.map(e).get_values(), dtype=float))
    return np.array(out)


def scores(y_true, y_pred):
    return {f"{t}_{m}": v for j, t in enumerate(COLS_OUT) for m, v in (
        ("R2", r2_score(y_true[:, j], y_pred[:, j])),
        ("RMSE", mean_squared_error(y_true[:, j], y_pred[:, j]) ** .5),
        ("MAPE%", 100 * mean_absolute_percentage_error(y_true[:, j], y_pred[:, j])))}


SKLEARN_MODELS = {  # all wrapped in SklearnRegressorSL
    "RandomForest": RandomForestRegressor(300, random_state=0, n_jobs=-1),
    "XGBoost": XGBRegressor(n_estimators=500, learning_rate=0.05, max_depth=6, random_state=0),  # multi-output native
    "KNN": KNeighborsRegressor(n_neighbors=5, weights="distance"),
    "SVM": MultiOutputRegressor(SVR(C=10, epsilon=0.01)),  # SVR is single-output
}
NN_MODELS = {"MLP_64x3": dict(hidden=64, layers=3), "MLP_128x4": dict(hidden=128, layers=4)}  # PyTorchMLP via MLPro

if __name__ == "__main__":
    os.makedirs("artifacts", exist_ok=True)
    tr, te = pd.read_csv("train.csv"), pd.read_csv("test.csv")
    sx, sy = StandardScaler().fit(tr[COLS_IN]), StandardScaler().fit(tr[COLS_OUT])  # fit on train only
    Xtr, ytr = sx.transform(tr[COLS_IN]), sy.transform(tr[COLS_OUT])
    Xte, yte = sx.transform(te[COLS_IN]), te[COLS_OUT].values
    sp_in, sp_out = make_space(COLS_IN), make_space(COLS_OUT)
    joblib.dump({"x_scaler": sx, "y_scaler": sy, "cols_in": COLS_IN, "cols_out": COLS_OUT}, "artifacts/scalers.joblib")

    rows = {}
    for name, est in SKLEARN_MODELS.items():
        f = SklearnRegressorSL(p_input_space=sp_in, p_output_space=sp_out, p_logging=Log.C_LOG_NOTHING, p_estimator=est)
        f.adapt(p_dataset=(Xtr, ytr))
        rows[name] = scores(yte, sy.inverse_transform(predict(f, Xte, sp_in)))
        joblib.dump(est, f"artifacts/{name}.joblib")
        print(name, rows[name], flush=True)
    for name, cfg in NN_MODELS.items():
        f = make_mlp(sp_in, sp_out, **cfg)
        fit_mlp(f, Xtr, ytr)
        rows[name] = scores(yte, sy.inverse_transform(predict(f, Xte, sp_in)))
        torch.save(f.get_model(), f"artifacts/{name}.pt")  # whole nn.Sequential
        print(name, rows[name], flush=True)

    res = pd.DataFrame(rows).T.round(5)
    res.to_csv("artifacts/results.csv")
    print(res.to_string())
