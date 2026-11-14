"""Model-serving API that pulls models from the local MLflow registry.
Supports single-point prediction, batch inference, polar sweeps, and wing planform geometry.
Run:  MLPro/bin/uvicorn api:app --host 0.0.0.0 --port 8000      Docs: http://localhost:8000/docs
"""
import os
import math
from functools import lru_cache
from typing import Union, List, Optional

import mlflow
import mlflow.sklearn
import numpy as np
import pandas as pd
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from mlflow.tracking import MlflowClient
from pydantic import BaseModel, Field

# Ensure MLflow directory is resolved relative to this file
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DEFAULT_TRACKING_URI = f"sqlite:///{os.path.join(BASE_DIR, 'mlflow_dir', 'mlflow.db')}"
NAME = "cl_cd_surrogate"

mlflow.set_tracking_uri(os.getenv("MLFLOW_TRACKING_URI", DEFAULT_TRACKING_URI))
client = MlflowClient()

app = FastAPI(
    title="AeroForge Aerodynamic Prediction API",
    description="Machine Learning surrogate models (MLPro/SVM) for 3D wing CL and CD aerodynamic performance prediction.",
    version="1.0.0"
)

# Enable CORS for browser frontend clients
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class Wing(BaseModel):
    aspect_ratio: float = Field(..., description="Wing aspect ratio AR = b^2 / S")
    taper_ratio: float = Field(..., description="Taper ratio lambda = ct / cr")
    twist_tip_deg: float = Field(..., description="Tip twist angle in degrees (washout)")
    angle_of_attack: float = Field(..., description="Freestream angle of attack alpha in degrees")
    naca_m: float = Field(..., description="NACA max camber (e.g. 0.02 or 2)")
    naca_p: float = Field(..., description="NACA camber position (e.g. 0.40 or 4)")
    naca_t: float = Field(..., description="NACA max thickness (e.g. 0.12 or 12)")


class SweepRequest(BaseModel):
    aspect_ratio: float = Field(8.0, description="Wing aspect ratio")
    taper_ratio: float = Field(0.6, description="Taper ratio")
    twist_tip_deg: float = Field(-2.0, description="Tip twist in degrees")
    naca_m: float = Field(0.02, description="NACA max camber")
    naca_p: float = Field(0.40, description="NACA camber position")
    naca_t: float = Field(0.12, description="NACA max thickness")
    alpha_min: float = Field(-4.0, description="Minimum angle of attack in degrees")
    alpha_max: float = Field(16.0, description="Maximum angle of attack in degrees")
    alpha_step: float = Field(1.0, description="Angle of attack step size in degrees")


def normalize_wing(w: Wing) -> dict:
    """Normalize input parameters to match the training data conventions.
    
    In training data:
    - naca_m: integer digit (0 to 6, e.g. 2 for 2% camber)
    - naca_p: integer digit (2 to 7, e.g. 4 for 40% chord position)
    - naca_t: integer percent (9 to 24, e.g. 12 for 12% thickness)
    
    If the caller sends fractional parameters (e.g. m=0.02, p=0.40, t=0.12),
    automatically convert them to training scale:
    - naca_m: round(m * 100) if m <= 0.15 else m
    - naca_p: round(p * 10) if p <= 1.0 else p
    - naca_t: round(t * 100) if t <= 1.0 else t
    """
    d = w.model_dump()
    m = float(d["naca_m"])
    p = float(d["naca_p"])
    t = float(d["naca_t"])

    if m <= 0.15:
        m = round(m * 100)
    if p <= 1.0:
        p = round(p * 10)
    if t <= 1.0:
        t = round(t * 100)

    d["naca_m"] = float(m)
    d["naca_p"] = float(p)
    d["naca_t"] = float(t)
    return d


def clean_version(version) -> str:
    """Normalizes model version alias or string (e.g. 'v3' -> '3')."""
    if hasattr(version, "default"):
        version = version.default
    v = str(version).strip()
    if v.lower().startswith("v") and v[1:].isdigit():
        return v[1:]
    return v


@lru_cache(maxsize=16)
def load(version: str):
    """Load model by version string ('3') or alias ('champion'); cached after the first pull."""
    v = clean_version(version)
    uri = f"models:/{NAME}/{v}" if v.isdigit() else f"models:/{NAME}@{v}"
    try:
        return mlflow.sklearn.load_model(uri)
    except Exception as e:
        raise HTTPException(status_code=404, detail=f"Model '{version}' not found in registry: {e}")


@app.get("/")
def root():
    """Service overview and status."""
    champ = None
    try:
        aliases = client.get_registered_model(NAME).aliases
        champ = aliases.get("champion")
    except Exception:
        pass

    return {
        "service": "AeroForge ML Aerodynamic Inference Engine",
        "status": "online",
        "champion_version": champ,
        "endpoints": {
            "health": "GET /health",
            "models": "GET /models",
            "predict": "POST /predict?version=champion",
            "sweep": "POST /predict/sweep?version=champion",
            "planform": "GET /wing/planform",
            "docs": "GET /docs"
        }
    }


@app.get("/health")
def health():
    """Health check endpoint for frontend connectivity and load balancers."""
    try:
        reg = client.get_registered_model(NAME)
        aliases = reg.aliases
        versions = client.search_model_versions(f"name='{NAME}'")
        return {
            "status": "healthy",
            "model_name": NAME,
            "champion_version": aliases.get("champion"),
            "versions_count": len(versions),
        }
    except Exception as e:
        return {
            "status": "degraded",
            "detail": f"Model registry check warning: {e}"
        }


@app.get("/models")
def models():
    """List all registered surrogate model versions, promotion aliases, and validation metrics."""
    try:
        out = []
        reg = client.get_registered_model(NAME)
        al = reg.aliases  # {alias: version}
        versions = sorted(client.search_model_versions(f"name='{NAME}'"), key=lambda v: int(v.version))

        for v in versions:
            r = client.get_run(v.run_id)
            aliases_for_ver = [a for a, ver in al.items() if str(ver) == str(v.version)]
            out.append({
                "version": int(v.version),
                "aliases": aliases_for_ver,
                "is_champion": "champion" in aliases_for_ver,
                "n_train_rows": r.data.params.get("n_train_rows"),
                "test_metrics": {k: round(x, 5) for k, x in r.data.metrics.items()},
                "run_id": v.run_id
            })
        return out
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to query model registry: {e}")


@app.post("/predict")
def predict(
    payload: Union[Wing, List[Wing]],
    version: str = Query("champion", description="Model version or alias: 'champion', 'previous', or '1', '2', '3'")
):
    """Predict aerodynamic lift coefficient (CL) and drag coefficient (CD).
    
    Accepts either a single wing object or a list of wings.
    Parameters can be provided in physical fractional units (m=0.02, p=0.40, t=0.12)
    or integer digit representations (m=2, p=4, t=12).
    """
    is_single = isinstance(payload, Wing)
    wings_list = [payload] if is_single else payload

    if not wings_list:
        raise HTTPException(status_code=400, detail="Empty wing list provided.")

    model = load(version)
    norm_data = [normalize_wing(w) for w in wings_list]
    df = pd.DataFrame(norm_data)

    try:
        y = model.predict(df)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Model prediction inference failed: {e}")

    results = []
    for a, b in y:
        cl_val = round(float(a), 5)
        cd_val = round(float(b), 5)
        ld_val = round(cl_val / cd_val, 2) if cd_val > 0 else None
        results.append({
            "C_L": cl_val,
            "C_D": cd_val,
            "cl": cl_val,
            "cd": cd_val,
            "l_over_d": ld_val
        })

    if is_single or len(results) == 1:
        first = results[0]
        return {
            "version": version,
            "model_version": version,
            "cl": first["cl"],
            "cd": first["cd"],
            "C_L": first["C_L"],
            "C_D": first["C_D"],
            "l_over_d": first["l_over_d"],
            "predictions": results
        }

    return {
        "version": version,
        "model_version": version,
        "predictions": results
    }


@app.post("/predict/sweep")
def predict_sweep(
    sweep: SweepRequest,
    version: str = Query("champion", description="Model version or alias")
):
    """Generate a full aerodynamic polar sweep across an angle of attack range.
    
    Returns CL(alpha), CD(alpha), CD(CL), and L/D(alpha) curves,
    plus key performance figures: CL_max, stall alpha, minimum CD, and max L/D.
    """
    step = max(0.2, min(5.0, sweep.alpha_step))
    alpha_min = sweep.alpha_min
    alpha_max = sweep.alpha_max

    if alpha_min >= alpha_max:
        raise HTTPException(status_code=400, detail="alpha_min must be less than alpha_max")

    alphas = np.arange(alpha_min, alpha_max + 0.001, step).tolist()
    wings = [
        Wing(
            aspect_ratio=sweep.aspect_ratio,
            taper_ratio=sweep.taper_ratio,
            twist_tip_deg=sweep.twist_tip_deg,
            angle_of_attack=a,
            naca_m=sweep.naca_m,
            naca_p=sweep.naca_p,
            naca_t=sweep.naca_t
        )
        for a in alphas
    ]

    model = load(version)
    df = pd.DataFrame([normalize_wing(w) for w in wings])
    y = model.predict(df)

    polar_points = []
    max_ld = -float("inf")
    opt_alpha = alphas[0]
    max_cl = -float("inf")
    cl_max_alpha = alphas[0]
    min_cd = float("inf")
    cd_min_alpha = alphas[0]

    for a, (cl_raw, cd_raw) in zip(alphas, y):
        cl = round(float(cl_raw), 5)
        cd = round(float(cd_raw), 5)
        ld = round(cl / cd, 2) if cd > 0 else 0.0

        if ld > max_ld:
            max_ld = ld
            opt_alpha = a
        if cl > max_cl:
            max_cl = cl
            cl_max_alpha = a
        if cd < min_cd:
            min_cd = cd
            cd_min_alpha = a

        polar_points.append({
            "alpha": round(a, 2),
            "cl": cl,
            "cd": cd,
            "l_over_d": ld
        })

    # Estimate lift curve slope dCL/dalpha around linear region [-2, 6] deg
    linear_pts = [p for p in polar_points if -2.0 <= p["alpha"] <= 6.0]
    if len(linear_pts) >= 2:
        x_vals = [p["alpha"] for p in linear_pts]
        y_vals = [p["cl"] for p in linear_pts]
        slope_deg, intercept = np.polyfit(x_vals, y_vals, 1)
        slope_rad = slope_deg * (180.0 / math.pi)
        alpha0_deg = -intercept / slope_deg if slope_deg != 0 else 0.0
    else:
        slope_deg = 0.10
        slope_rad = 5.73
        alpha0_deg = -1.0

    return {
        "version": version,
        "polar": polar_points,
        "metrics": {
            "max_l_over_d": round(max_ld, 2),
            "optimum_alpha_deg": round(opt_alpha, 2),
            "cl_max": round(max_cl, 4),
            "cl_max_alpha_deg": round(cl_max_alpha, 2),
            "cd_min": round(min_cd, 5),
            "cd_min_alpha_deg": round(cd_min_alpha, 2),
            "lift_curve_slope_per_deg": round(float(slope_deg), 4),
            "lift_curve_slope_per_rad": round(float(slope_rad), 3),
            "zero_lift_alpha_deg": round(float(alpha0_deg), 2)
        }
    }


@app.get("/wing/planform")
def wing_planform(
    aspect_ratio: float = Query(8.0, ge=1.0, le=25.0, description="Aspect ratio b^2 / S"),
    taper_ratio: float = Query(0.6, ge=0.05, le=1.5, description="Taper ratio ct / cr"),
    twist_tip_deg: float = Query(-2.0, ge=-15.0, le=15.0, description="Tip twist in degrees"),
    root_chord: float = Query(1.0, gt=0, description="Reference root chord in meters or normalized units")
):
    """Calculates 3D wing planform geometry specifications from aerodynamic parameters.
    
    Implements trapezoidal wing formulations from WING_RENDERER.md Section 14.
    """
    cr = float(root_chord)
    lam = float(taper_ratio)
    ar = float(aspect_ratio)

    ct = cr * lam
    c_geom = (cr + ct) / 2.0
    b = ar * c_geom
    semispan = b / 2.0
    s_area = b * c_geom

    # Mean Aerodynamic Chord (MAC): c_bar = (2/3) * cr * (1 + lam + lam^2) / (1 + lam)
    mac = (2.0 / 3.0) * cr * (1.0 + lam + lam ** 2) / (1.0 + lam)
    # Spanwise location of MAC: y_mac = (b / 6) * (1 + 2 * lam) / (1 + lam)
    y_mac = (b / 6.0) * (1.0 + 2.0 * lam) / (1.0 + lam)

    # Oswald efficiency factor approximation for tapered wing
    delta_lam = abs(lam - 0.4)
    e = max(0.70, min(0.98, 0.95 - 0.05 * delta_lam))
    induced_drag_factor = 1.0 / (math.pi * ar * e)

    return {
        "aspect_ratio": ar,
        "taper_ratio": lam,
        "twist_tip_deg": twist_tip_deg,
        "root_chord": round(cr, 4),
        "tip_chord": round(ct, 4),
        "wingspan": round(b, 4),
        "semispan": round(semispan, 4),
        "planform_area": round(s_area, 4),
        "mac": round(mac, 4),
        "y_mac": round(y_mac, 4),
        "oswald_efficiency_e": round(e, 3),
        "induced_drag_k": round(induced_drag_factor, 5)
    }
