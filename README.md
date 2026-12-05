# AeroForge — Parametric Aerodynamic Modeling & 3D Wing Performance Prediction

AeroForge is an end-to-end framework and interactive engineering studio for parametric aerodynamic modeling, 3D wing planform generation, and machine learning surrogate performance prediction ($C_L, C_D, L/D$) at a free stream velocity of 20 m/s for a family of STOL wings (wing area 4 m<sup>2</sup>).

---

## 🚀 Key Features

1. **Dual Independent Architecture**:
   - **Local Deterministic Geometry Engine**: NACA 4-digit formulation with cosine discretization for 2D airfoil cross-sections and 3D trapezoidal wing planforms.
   - **Machine Learning Inference Pipeline**: FastAPI serving MLPro/MultiOutput SVR surrogate models trained on aerodynamic CFD datasets, tracked and auto-promoted via MLflow.

2. **Full Aerodynamic Performance Prediction**:
   - **Single-Point Inference**: Real-time evaluation of Lift Coefficient ($C_L$), Drag Coefficient ($C_D$), and Aerodynamic Efficiency ($L/D$).
   - **Aerodynamic Polar Sweep**: Automated angle-of-attack sweeps ($\alpha \in [0^\circ, +15^\circ]$) returning complete lift curves $C_L(\alpha)$, drag polars $C_L - C_D$, and efficiency curves $L/D(\alpha)$, identifying $C_{L,max}$, stall $\alpha$, minimum drag $C_{D,min}$, lift slope $C_{L_\alpha}$, and zero-lift angle $\alpha_{0L}$.
   - **Parameter Normalization**: Transparently accepts both physical fractional NACA inputs ($m=0.02, p=0.40, t=0.12$) and integer digit conventions ($m=2, p=4, t=12$).

3. **3D Wing Planform & CAD Synthesis**:
   - Derives full 3D wing geometry: Wingspan ($b$), Root chord ($c_r$), Tip chord ($c_t$), Planform Area ($S$), Mean Aerodynamic Chord (MAC $\bar{c}$), spanwise MAC position ($y_{mac}$), and Oswald efficiency factor ($e$).
   - Interactive SVG Blueprint visualization with full-span and semi-span toggle, dimension callouts, and quarter-chord ($c/4$) reference axis.
   - One-click export to **OpenSCAD** 3D model script for CAD/CFD workflows.

4. **Model Registry & Auto-Promotion**:
   - Automated multi-version tracking via MLflow.
   - Automated champion/previous promotion rule based on mean $R^2$ score across $C_L$ and $C_D$.
   - Current champion (v3): $R^2(C_L) = 0.9724$, $R^2(C_D) = 0.9817$.

---

## 🛠️ Quick Start

### ⚡ One-Command Automatic Setup & Launch

Run the self-configuring launch script from the project root:

```bash
./start.sh
```

This single command automatically:
1. Detects Python and creates the `MLPro/` virtual environment if needed.
2. Installs required Python dependencies (`mlpro`, `torch`, `scikit-learn`, `mlflow`, `fastapi`, `uvicorn`).
3. Installs frontend `node_modules` in `client/` if needed.
4. Trains the versioned surrogate models into the local MLflow registry (if not already trained) and promotes `champion`.
5. Starts the **FastAPI ML serving backend** on port 8000 and the **React Vite studio** on port 5173.

Press `Ctrl+C` anytime to gracefully terminate both services.

#### Available Script Flags

```bash
./start.sh --setup    # Set up Python venv, dependencies, and model training only
./start.sh --api      # Run only the FastAPI backend server (port 8000)
./start.sh --client   # Run only the Vite frontend dev server (port 5173)
./start.sh --train    # Force retrain models and update MLflow registry
./start.sh --test     # Run automated functional & inference validation
```

---

### Manual Setup (Alternative)

Create virtual environment and install dependencies:

```bash
python3 -m venv MLPro
source MLPro/bin/activate
pip install "mlpro[full]" scikit-learn torch xgboost joblib optuna mlflow fastapi uvicorn
```

Train and register versioned surrogate models:

```bash
python train_versions.py
```

Start the FastAPI inference server:

```bash
uvicorn api:app --host 0.0.0.0 --port 8000
```

- Interactive API Documentation: [http://localhost:8000/docs](http://localhost:8000/docs)
- Health Check: [http://localhost:8000/health](http://localhost:8000/health)

### 2. Frontend Studio Setup

From the `client/` directory:

```bash
cd client
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173) in your browser.

---

## 📡 API Reference

| Endpoint | Method | Description |
|---|---|---|
| `GET /` | `GET` | Service overview, champion model, and available endpoints |
| `GET /health` | `GET` | Connectivity health check and active champion version |
| `GET /models` | `GET` | Registered models list, promotion aliases (`champion`, `previous`), training rows, and $R^2$ validation metrics |
| `POST /predict?version=champion` | `POST` | Single or batch prediction of $C_L$, $C_D$, and $L/D$ |
| `POST /predict/sweep?version=champion` | `POST` | Full aerodynamic polar sweep across angle of attack range |
| `GET /wing/planform` | `GET` | Complete 3D wing planform geometric specifications |

### Example Prediction Request

```bash
curl -X POST "http://localhost:8000/predict?version=champion" \
  -H "Content-Type: application/json" \
  -d '{
    "aspect_ratio": 8.0,
    "taper_ratio": 0.6,
    "twist_tip_deg": -2.0,
    "angle_of_attack": 4.0,
    "naca_m": 0.02,
    "naca_p": 0.40,
    "naca_t": 0.12
  }'
```

Response:

```json
{
  "version": "champion",
  "model_version": "champion",
  "cl": 0.29497,
  "cd": 0.01364,
  "l_over_d": 21.63,
  "predictions": [
    {
      "C_L": 0.29497,
      "C_D": 0.01364,
      "cl": 0.29497,
      "cd": 0.01364,
      "l_over_d": 21.63
    }
  ]
}
```

---

## 📊 7-Parameter Vector

| Parameter | Symbol | Description | Valid Range |
|---|---|---|---|
| `aspect_ratio` | $AR$ | Wing aspect ratio $b^2 / S$ | $1.0 - 20.0$ |
| `taper_ratio` | $\lambda$ | Tip chord / root chord ($c_t / c_r$) | $0.1 - 1.0$ |
| `twist_tip_deg` | $\theta_t$ | Geometric tip twist (washout) in degrees | $-10^\circ - +10^\circ$ |
| `angle_of_attack` | $\alpha$ | Freestream angle of attack in degrees | $-15^\circ - +25^\circ$ |
| `naca_m` | $m$ | Maximum camber (fraction or digit 0-6) | $0.0 - 0.095$ |
| `naca_p` | $p$ | Location of max camber (fraction or digit 2-7) | $0.05 - 0.90$ |
| `naca_t` | $t$ | Maximum thickness (fraction or percent 9-24) | $0.01 - 0.35$ |

Targets: $C_L$ (Lift Coefficient), $C_D$ (Drag Coefficient).
