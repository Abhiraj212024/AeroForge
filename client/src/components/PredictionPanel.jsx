import React, { useState, useEffect } from 'react';
import { predictAerodynamics, predictPolarSweep } from '../api/aeroForge.js';

export function PredictionPanel({
  parameters,
  apiEndpoint,
  onEndpointChange,
  selectedModelVersion,
  onModelVersionChange,
  availableModels = [],
  onPolarSweepComplete,
  isApiConnected,
  isSweepLoading = false,
  isSweepSynced = false,
  onRunSweep,
}) {
  const [loadingPredict, setLoadingPredict] = useState(false);
  const [loadingSweep, setLoadingSweep] = useState(false);
  const [prediction, setPrediction] = useState(null);
  const [showConfig, setShowConfig] = useState(false);
  const [showPayload, setShowPayload] = useState(false);

  const modelsList = Array.isArray(availableModels) ? availableModels : [];

  // Auto-predict initial baseline on first load
  useEffect(() => {
    let isMounted = true;
    predictAerodynamics(parameters, {
      apiBase: apiEndpoint,
      version: selectedModelVersion,
    }).then((res) => {
      if (isMounted) setPrediction(res);
    });
    return () => {
      isMounted = false;
    };
  }, []);

  const handlePredict = async () => {
    setLoadingPredict(true);
    try {
      const res = await predictAerodynamics(parameters, {
        apiBase: apiEndpoint,
        version: selectedModelVersion,
      });
      setPrediction(res);
    } catch (err) {
      setPrediction({
        error: err.message,
      });
    } finally {
      setLoadingPredict(false);
    }
  };

  const handleRunPolarSweep = async () => {
    if (onRunSweep) {
      onRunSweep();
      return;
    }
    setLoadingSweep(true);
    try {
      const sweepRes = await predictPolarSweep(
        parameters,
        { alpha_min: -4.0, alpha_max: 16.0, alpha_step: 1.0 },
        { apiBase: apiEndpoint, version: selectedModelVersion }
      );
      if (onPolarSweepComplete) {
        onPolarSweepComplete(sweepRes);
      }
    } catch (err) {
      console.error('Sweep failed:', err);
    } finally {
      setLoadingSweep(false);
    }
  };

  const currentPayload = {
    aspect_ratio: parameters.aspect_ratio,
    taper_ratio: parameters.taper_ratio,
    twist_tip_deg: parameters.twist_tip_deg,
    angle_of_attack: parameters.angle_of_attack,
    naca_m: parameters.naca_m,
    naca_p: parameters.naca_p,
    naca_t: parameters.naca_t,
  };

  const liftToDragRatio =
    prediction?.cl != null && prediction?.cd != null && prediction.cd > 0
      ? (prediction.cl / prediction.cd).toFixed(2)
      : null;

  // Active model metadata
  const activeModelMeta = modelsList.find(
    (m) =>
      m.version === selectedModelVersion ||
      (selectedModelVersion === 'champion' && m.is_champion)
  );

  return (
    <div className="prediction-panel-card">
      <div className="panel-header">
        <div>
          <h3 className="prediction-title">Aerodynamic Prediction Pipeline</h3>
          <p className="prediction-subtitle">
            FastAPI ML Inference ({'AR, λ, θt, α, m, p, t'} → {'CL, CD'})
          </p>
        </div>
        <div className="header-status-group">
          <span className={`status-pill ${isApiConnected ? 'online' : 'offline'}`}>
            {isApiConnected ? '● ML Online' : '○ Offline Mode'}
          </span>
          <button
            type="button"
            className="endpoint-toggle-btn"
            onClick={() => setShowConfig(!showConfig)}
            title="Configure API Endpoint"
          >
            ⚙ Endpoint
          </button>
        </div>
      </div>

      {showConfig && (
        <div className="endpoint-config-box">
          <label className="config-label">ML Backend URL:</label>
          <input
            type="text"
            className="endpoint-input"
            value={apiEndpoint}
            onChange={(e) => onEndpointChange(e.target.value)}
            placeholder="http://localhost:8000"
          />
          <small className="config-hint">
            FastAPI server hosting <code>POST /predict</code> &amp; <code>GET /models</code>
          </small>
        </div>
      )}

      {/* Model Version Selector */}
      <div className="model-selector-row">
        <label className="model-select-label" htmlFor="model-version-select">
          Model Version:
        </label>
        <select
          id="model-version-select"
          className="model-select-dropdown"
          value={selectedModelVersion}
          onChange={(e) => onModelVersionChange(e.target.value)}
        >
          <option value="champion">champion (Auto Best Model)</option>
          {modelsList.map((m) => (
            <option key={m.version} value={String(m.version)}>
              v{m.version} {m.aliases?.length ? `[${m.aliases.join(', ')}]` : ''} — R² CL:{' '}
              {m.test_metrics?.C_L_R2 ?? '—'}
            </option>
          ))}
          <option value="previous">previous (Rollback Challenger)</option>
        </select>
      </div>

      {activeModelMeta && (
        <div className="model-metrics-hint">
          <span>
            Training data: <strong>{activeModelMeta.n_train_rows} rows</strong>
          </span>
          <span>
            R² Test: CL <strong>{activeModelMeta.test_metrics?.C_L_R2}</strong> | CD{' '}
            <strong>{activeModelMeta.test_metrics?.C_D_R2}</strong>
          </span>
        </div>
      )}

      {/* Main Action Buttons */}
      <div className="predict-action-row">
        <button
          type="button"
          className={`predict-btn ${loadingPredict ? 'loading' : ''}`}
          onClick={handlePredict}
          disabled={loadingPredict}
        >
          {loadingPredict ? (
            <span className="spinner-label">
              <span className="btn-spinner"></span> Running Inference...
            </span>
          ) : (
            '⚡ Predict Aerodynamics (CL / CD)'
          )}
        </button>

        <button
          type="button"
          className={`sweep-btn ${loadingSweep || isSweepLoading ? 'loading' : ''}`}
          onClick={handleRunPolarSweep}
          disabled={loadingSweep || isSweepLoading}
          title="Compute complete aerodynamic polar curves across alpha = -4° to +16°"
        >
          {loadingSweep || isSweepLoading ? (
            <span className="spinner-label">
              <span className="btn-spinner"></span> Generating Polar...
            </span>
          ) : isSweepSynced ? (
            '✓ Polar Sweep Up-to-Date'
          ) : (
            '📈 Compute Polar Sweep (-4° to 16°)'
          )}
        </button>
      </div>

      {/* Results Display */}
      {prediction && (
        <div className="prediction-results">
          {prediction.error ? (
            <div className="prediction-error">
              <strong>Error:</strong> {prediction.error}
            </div>
          ) : (
            <>
              {prediction.offlineNotice && (
                <div className="backend-offline-banner">
                  <span className="offline-icon">ℹ</span>
                  <span>{prediction.offlineNotice}</span>
                </div>
              )}

              <div className="results-grid">
                <div className="result-metric-card lift-card">
                  <span className="metric-label">Lift Coefficient</span>
                  <div className="metric-val-row">
                    <span className="metric-symbol">CL</span>
                    <span className="metric-value">{prediction.cl}</span>
                  </div>
                </div>

                <div className="result-metric-card drag-card">
                  <span className="metric-label">Drag Coefficient</span>
                  <div className="metric-val-row">
                    <span className="metric-symbol">CD</span>
                    <span className="metric-value">{prediction.cd}</span>
                  </div>
                </div>

                <div className="result-metric-card efficiency-card">
                  <span className="metric-label">Aerodynamic Efficiency</span>
                  <div className="metric-val-row">
                    <span className="metric-symbol">L / D</span>
                    <span className="metric-value">{liftToDragRatio ?? '—'}</span>
                  </div>
                </div>
              </div>

              <div className="prediction-meta">
                <span>
                  <strong>Model:</strong> {prediction.model_version}
                </span>
                <span>
                  <strong>Latency:</strong> {prediction.latencyMs ? `${prediction.latencyMs}ms` : 'local'}
                </span>
                <span>
                  <strong>Status:</strong>{' '}
                  {prediction.isFallback ? 'Analytical Baseline' : 'ML Model Verified'}
                </span>
              </div>
            </>
          )}
        </div>
      )}

      {/* API Payload Inspector Toggle */}
      <div className="payload-inspector-container">
        <button
          type="button"
          className="payload-toggle-btn"
          onClick={() => setShowPayload(!showPayload)}
        >
          {showPayload ? '▼ Hide JSON Payload' : '▶ Inspect API Request Payload'}
        </button>
        {showPayload && (
          <pre className="payload-json-block">
            {JSON.stringify(currentPayload, null, 2)}
          </pre>
        )}
      </div>
    </div>
  );
}
