#!/usr/bin/env bash
# ==============================================================================
# AeroForge — End-to-End Aerodynamic Prediction Suite
# Automated Setup, ML Surrogate Training, Backend Serving & Frontend Launch
# ==============================================================================

set -eo pipefail

# Directory anchoring
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

# Terminal styling
BOLD='\033[1m'
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
RED='\033[0;31m'
NC='\033[0m'

log_info()    { echo -e "${CYAN}ℹ [AeroForge]${NC} $1"; }
log_success() { echo -e "${GREEN}✔ [AeroForge]${NC} $1"; }
log_warn()    { echo -e "${YELLOW}⚠ [AeroForge]${NC} $1"; }
log_error()   { echo -e "${RED}✖ [AeroForge]${NC} $1"; }

print_banner() {
  echo -e "${BOLD}${BLUE}"
  echo "    ___                     ______                     "
  echo "   /   | ___  _________    / ____/___  _________ ____ "
  echo "  / /| |/ _ \/ ___/ __ \  / /_  / __ \/ ___/ __ \`/ _ \\"
  echo " / ___ /  __/ /  / /_/ / / __/ / /_/ / /  / /_/ /  __/"
  echo "/_/  |_|\___/_/   \____/ /_/    \____/_/   \__, /\___/ "
  echo "                                          /____/       "
  echo -e "${NC}"
  echo -e "${BOLD}Parametric Aerodynamic Modeling & 3D Wing Performance Studio${NC}"
  echo -e "MLPro Surrogate Models • MLflow Version Registry • FastAPI • React\n"
}

# Ensure persistent Matplotlib cache in /tmp to prevent font-scan delays
export MPLCONFIGDIR="/tmp/matplotlib"
mkdir -p "$MPLCONFIGDIR"

VENV_DIR="$SCRIPT_DIR/MLPro"
PYTHON_BIN=""

# ------------------------------------------------------------------------------
# 1. Prerequisite Detection
# ------------------------------------------------------------------------------
find_python() {
  if [ -x "$VENV_DIR/bin/python" ]; then
    PYTHON_BIN="$VENV_DIR/bin/python"
    return 0
  fi

  for py in python3.11 python3.12 python3; do
    if command -v "$py" >/dev/null 2>&1; then
      PYTHON_BIN="$(command -v "$py")"
      return 0
    fi
  done

  log_error "No suitable Python 3 found (requires Python 3.10+)."
  exit 1
}

find_node() {
  if ! command -v node >/dev/null 2>&1; then
    log_error "Node.js is not installed or not in PATH."
    exit 1
  fi
  if ! command -v npm >/dev/null 2>&1; then
    log_error "npm is not installed or not in PATH."
    exit 1
  fi
}

# ------------------------------------------------------------------------------
# 2. Python Environment Setup
# ------------------------------------------------------------------------------
setup_python() {
  find_python

  if [ ! -d "$VENV_DIR" ]; then
    log_info "Creating virtual environment at $VENV_DIR..."
    "$PYTHON_BIN" -m venv "$VENV_DIR"
    PYTHON_BIN="$VENV_DIR/bin/python"
    log_success "Virtual environment created."
  else
    PYTHON_BIN="$VENV_DIR/bin/python"
  fi

  # Verify core packages exist
  if ! "$PYTHON_BIN" -c "import fastapi, uvicorn, mlflow, sklearn, mlpro" >/dev/null 2>&1; then
    log_info "Installing Python dependencies (MLPro, scikit-learn, PyTorch, MLflow, FastAPI)..."
    "$VENV_DIR/bin/pip" install -q --upgrade pip
    if [ -f "$SCRIPT_DIR/requirements.txt" ]; then
      "$VENV_DIR/bin/pip" install -q -r "$SCRIPT_DIR/requirements.txt"
    else
      "$VENV_DIR/bin/pip" install -q "mlpro[full]>=2.1.0" scikit-learn torch xgboost joblib optuna mlflow fastapi uvicorn pandas numpy pydantic
    fi
    log_success "Python dependencies installed."
  else
    log_success "Python dependencies verified in $VENV_DIR."
  fi
}

# ------------------------------------------------------------------------------
# 3. Frontend Client Setup
# ------------------------------------------------------------------------------
setup_frontend() {
  find_node
  if [ ! -d "$SCRIPT_DIR/client/node_modules" ]; then
    log_info "Installing frontend npm dependencies in client/..."
    (cd "$SCRIPT_DIR/client" && npm install --silent)
    log_success "Frontend packages installed."
  else
    log_success "Frontend node_modules verified."
  fi
}

# ------------------------------------------------------------------------------
# 4. MLflow Model Training & Registration
# ------------------------------------------------------------------------------
train_models() {
  find_python
  log_info "Checking MLflow registry..."
  local needs_train=0

  if [ ! -f "$SCRIPT_DIR/mlflow_dir/mlflow.db" ]; then
    needs_train=1
  else
    # Check if champion model alias exists
    if ! "$PYTHON_BIN" -c "
import os, mlflow
from mlflow.tracking import MlflowClient
mlflow.set_tracking_uri('sqlite:///' + os.path.abspath('mlflow_dir/mlflow.db'))
c = MlflowClient()
assert 'champion' in c.get_registered_model('cl_cd_surrogate').aliases
" >/dev/null 2>&1; then
      needs_train=1
    fi
  fi

  if [ "$needs_train" -eq 1 ] || [ "$1" == "--force" ]; then
    log_info "Training MLPro surrogate model versions (3-part sequential training)..."
    "$PYTHON_BIN" "$SCRIPT_DIR/train_versions.py"
    log_success "Models trained and registered in MLflow."
  else
    log_success "Model registry verified (Champion model active)."
  fi
}

# ------------------------------------------------------------------------------
# 5. Integration Test Suite
# ------------------------------------------------------------------------------
run_test_suite() {
  setup_python
  train_models
  log_info "Running comprehensive API & model inference validation..."
  "$PYTHON_BIN" -c "
import urllib.request, json
from api import app, root, health, models, predict, predict_sweep, wing_planform, Wing, SweepRequest

# Direct endpoint tests
assert root()['status'] == 'online'
assert health()['status'] == 'healthy'
assert len(models()) >= 3
p = predict(Wing(aspect_ratio=8.0, taper_ratio=0.6, twist_tip_deg=-2.0, angle_of_attack=4.0, naca_m=0.02, naca_p=0.40, naca_t=0.12))
assert p['cl'] > 0 and p['cd'] > 0 and p['l_over_d'] > 0
s = predict_sweep(SweepRequest(aspect_ratio=8.0, taper_ratio=0.6, twist_tip_deg=-2.0, naca_m=0.02, naca_p=0.40, naca_t=0.12))
assert len(s['polar']) >= 10
wf = wing_planform(8.0, 0.6, -2.0, 1.0)
assert wf['wingspan'] > 0 and wf['mac'] > 0
print('All functional test assertions passed!')
"
  log_success "All API and surrogate model tests passed!"
}

# ------------------------------------------------------------------------------
# 6. Service Launchers
# ------------------------------------------------------------------------------
start_backend() {
  setup_python
  train_models
  log_info "Starting FastAPI ML serving engine on port 8000..."
  exec "$VENV_DIR/bin/uvicorn" api:app --host 0.0.0.0 --port 8000
}

start_frontend() {
  setup_frontend
  log_info "Starting Vite frontend dev server..."
  (cd "$SCRIPT_DIR/client" && npm run dev)
}

start_all() {
  print_banner
  setup_python
  setup_frontend
  train_models

  echo ""
  log_info "Launching AeroForge dual-service stack..."

  # Start FastAPI backend
  "$VENV_DIR/bin/uvicorn" api:app --host 0.0.0.0 --port 8000 > /tmp/aeroforge_api.log 2>&1 &
  BACKEND_PID=$!

  # Graceful exit handler
  cleanup() {
    echo ""
    log_info "Shutting down AeroForge services..."
    if kill -0 "$BACKEND_PID" 2>/dev/null; then
      kill "$BACKEND_PID" 2>/dev/null || true
    fi
    log_success "Shutdown complete. Goodbye!"
    exit 0
  }
  trap cleanup SIGINT SIGTERM EXIT

  # Wait for backend healthcheck
  log_info "Waiting for ML backend to initialize..."
  for _ in {1..25}; do
    if "$PYTHON_BIN" -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=0.8)" 2>/dev/null; then
      break
    fi
    sleep 0.5
  done

  echo ""
  echo -e "${BOLD}${GREEN}================================================================${NC}"
  echo -e "${BOLD}${GREEN}   AeroForge is Ready!   ${NC}"
  echo -e "${BOLD}${GREEN}================================================================${NC}"
  echo -e " • ${BOLD}Frontend Studio:${NC}      ${CYAN}http://localhost:5173${NC}"
  echo -e " • ${BOLD}FastAPI Backend:${NC}      ${CYAN}http://localhost:8000${NC}"
  echo -e " • ${BOLD}Interactive API Docs:${NC} ${CYAN}http://localhost:8000/docs${NC}"
  echo -e " • ${BOLD}MLflow Model Registry:${NC}SQLite (mlflow_dir/mlflow.db)"
  echo -e "${BOLD}${GREEN}================================================================${NC}"
  echo -e "Press ${BOLD}Ctrl+C${NC} anytime to stop both services.\n"

  # Launch Vite frontend
  (cd "$SCRIPT_DIR/client" && npm run dev)
}

# ------------------------------------------------------------------------------
# 7. CLI Command Dispatcher
# ------------------------------------------------------------------------------
show_help() {
  print_banner
  echo -e "Usage: ${BOLD}./start.sh${NC} [COMMAND]\n"
  echo "Commands:"
  echo "  (no args)    Full auto-setup and launch both Backend & Frontend (Default)"
  echo "  --setup      Setup Python venv, install packages, and train models only"
  echo "  --api        Run the FastAPI backend server only (port 8000)"
  echo "  --client     Run the Vite frontend dev server only (port 5173)"
  echo "  --train      Force retrain all model versions and update MLflow registry"
  echo "  --test       Run the full test suite and inference validation"
  echo "  --help       Show this help message"
  echo ""
}

case "${1:-}" in
  --help|-h)
    show_help
    ;;
  --setup)
    print_banner
    setup_python
    setup_frontend
    train_models
    log_success "Setup complete! Run ./start.sh to launch the application."
    ;;
  --train)
    print_banner
    setup_python
    train_models --force
    ;;
  --test)
    print_banner
    run_test_suite
    ;;
  --api)
    print_banner
    start_backend
    ;;
  --client)
    print_banner
    start_frontend
    ;;
  *)
    start_all
    ;;
esac
