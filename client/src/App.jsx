import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { DEFAULT_AERO_PARAMETERS } from './types/aero.js';
import { generateNacaAirfoilGeometry, validateNacaParams } from './geometry/naca.js';
import { checkApiHealth, fetchModels, predictPolarSweep } from './api/aeroForge.js';
import { ParameterPanel } from './components/ParameterPanel.jsx';
import { AirfoilPlot } from './components/AirfoilPlot.jsx';
import { WingPlanformPlot } from './components/WingPlanformPlot.jsx';
import { PolarPlot } from './components/PolarPlot.jsx';
import { getWingConfigSignature } from './geometry/wing.js';
import { PredictionPanel } from './components/PredictionPanel.jsx';
import { GeometrySummary } from './components/GeometrySummary.jsx';
import './App.css';

function App() {
  // Theme state: 'slate' (default), 'paper' (technical light), 'warm' (low blue light)
  const [theme, setTheme] = useState(() => {
    return localStorage.getItem('aeroforge_theme') || 'slate';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('aeroforge_theme', theme);
  }, [theme]);

  // AeroForge 7-parameter state vector
  const [parameters, setParameters] = useState(DEFAULT_AERO_PARAMETERS);

  // Mesh resolution & spacing configuration
  const [pointCount, setPointCount] = useState(100);
  const [spacing, setSpacing] = useState('cosine');

  // Viewport mode: 'airfoil' (2D NACA), 'planform' (3D Wing Planform), 'polar' (Aerodynamic Sweep)
  const [activeView, setActiveView] = useState('airfoil');

  // Backend API & ML Model State
  const [apiEndpoint, setApiEndpoint] = useState('http://127.0.0.1:8000');
  const [isApiConnected, setIsApiConnected] = useState(false);
  const [availableModels, setAvailableModels] = useState([]);
  const [selectedModelVersion, setSelectedModelVersion] = useState('champion');
  const [polarData, setPolarData] = useState(null);
  const [isSweepLoading, setIsSweepLoading] = useState(false);

  // Poll / check backend API health and models
  const refreshBackendState = useCallback(async (endpoint) => {
    const health = await checkApiHealth(endpoint);
    setIsApiConnected(health.online);

    if (health.online) {
      const modelsList = await fetchModels(endpoint);
      setAvailableModels(modelsList);
    }
  }, []);

  useEffect(() => {
    refreshBackendState(apiEndpoint);
    const interval = setInterval(() => {
      refreshBackendState(apiEndpoint);
    }, 10000);
    return () => clearInterval(interval);
  }, [apiEndpoint, refreshBackendState]);

  // Handle individual parameter change
  const handleParamChange = (key, value) => {
    setParameters((prev) => ({
      ...prev,
      [key]: value,
    }));
  };

  // Reset to default baseline parameters
  const handleReset = () => {
    setParameters(DEFAULT_AERO_PARAMETERS);
    setPointCount(100);
    setSpacing('cosine');
  };

  // Geometry validation for m, p, t
  const validation = useMemo(() => {
    return validateNacaParams({
      m: parameters.naca_m,
      p: parameters.naca_p,
      t: parameters.naca_t,
    });
  }, [parameters.naca_m, parameters.naca_p, parameters.naca_t]);

  // Generate 2D airfoil geometry deterministically (client-side)
  const geometry = useMemo(() => {
    return generateNacaAirfoilGeometry(
      {
        m: parameters.naca_m,
        p: parameters.naca_p,
        t: parameters.naca_t,
      },
      pointCount,
      spacing
    );
  }, [parameters.naca_m, parameters.naca_p, parameters.naca_t, pointCount, spacing]);

  // Calculate current configuration signature for synchronization check
  const currentConfigSig = useMemo(() => {
    return getWingConfigSignature(parameters, selectedModelVersion);
  }, [parameters, selectedModelVersion]);

  const isSweepSynced = Boolean(polarData && polarData.configSignature === currentConfigSig);

  // Reusable sweep trigger
  const runPolarSweep = useCallback(async (paramsToUse, options = {}) => {
    if (!paramsToUse) return;
    setIsSweepLoading(true);
    const sig = getWingConfigSignature(paramsToUse, selectedModelVersion);
    try {
      const sweepRes = await predictPolarSweep(
        paramsToUse,
        { alpha_min: -4.0, alpha_max: 16.0, alpha_step: 1.0 },
        { apiBase: apiEndpoint, version: selectedModelVersion }
      );
      const designation = `${Math.round(paramsToUse.naca_m * 100)}${Math.round(paramsToUse.naca_p * 10)}${Math.round(paramsToUse.naca_t * 100).toString().padStart(2, '0')}`;
      setPolarData({
        ...sweepRes,
        configSignature: sig,
        wingLabel: `NACA ${designation} (AR ${paramsToUse.aspect_ratio})`,
      });
      if (options.switchView) {
        setActiveView('polar');
      }
    } catch (err) {
      console.error('Polar sweep execution failed:', err);
    } finally {
      setIsSweepLoading(false);
    }
  }, [selectedModelVersion, apiEndpoint]);

  // Debounced auto-sync when wing configuration parameters change
  // Note: angle_of_attack is deliberately excluded so changing operating AoA is instantaneous!
  const polarSig = polarData?.configSignature;
  useEffect(() => {
    const targetSig = getWingConfigSignature(parameters, selectedModelVersion);
    if (polarSig === targetSig) {
      return;
    }

    const timer = setTimeout(() => {
      runPolarSweep(parameters, { switchView: false });
    }, 350);

    return () => clearTimeout(timer);
  }, [
    parameters.naca_m,
    parameters.naca_p,
    parameters.naca_t,
    parameters.aspect_ratio,
    parameters.taper_ratio,
    parameters.twist_tip_deg,
    selectedModelVersion,
    polarSig,
    runPolarSweep,
  ]);

  return (
    <div className="aeroforge-app">
      {/* Top Application Header */}
      <header className="app-header">
        <div className="header-branding">
          <div className="logo-icon-box">
            <svg
              className="logo-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242" />
              <path d="M12 12v9" />
              <path d="m8 17 4 4 4-4" />
            </svg>
          </div>
          <div className="header-titles">
            <div className="title-row">
              <h1 className="brand-title">AeroForge</h1>
              <span className="brand-badge">Aerodynamic Studio</span>
            </div>
            <p className="brand-subtitle">
              End-to-End Parametric Aerodynamic Modeling, 3D Wing Planform &amp; ML Performance Prediction (C<sub>L</sub> and C<sub>D</sub> values only for 20m/s wind speed)
            </p>
          </div>
        </div>

        <div className="header-controls">
          {/* Theme Switcher Segmented Control */}
          <div className="theme-switcher" role="radiogroup" aria-label="Visual Theme">
            <div>
              <span>Theme:</span>
            </div>
            <button
              type="button"
              className={`theme-pill-btn ${theme === 'slate' ? 'active' : ''}`}
              onClick={() => setTheme('slate')}
              title="Calm Slate — Low-contrast aerospace dark mode"
            >
              Dark
            </button>
            <button
              type="button"
              className={`theme-pill-btn ${theme === 'paper' ? 'active' : ''}`}
              onClick={() => setTheme('paper')}
              title="Paper Technical — Clean eggshell blueprint light mode"
            >
              Light
            </button>
            <button
              type="button"
              className={`theme-pill-btn ${theme === 'warm' ? 'active' : ''}`}
              onClick={() => setTheme('warm')}
              title="Warm Charcoal — Low-strain amber night shift mode"
            >
              Warm
            </button>
          </div>

          <div className="header-status">
            <div className="status-indicator">
              <span className={`status-dot ${isApiConnected ? 'online' : 'offline'}`}></span>
              <span className="status-label">
                {isApiConnected ? 'ML Backend Online' : 'Local Fallback'}
              </span>
            </div>
            <div className="status-profile-tag">{geometry.designation}</div>
          </div>
        </div>
      </header>

      {/* Main Studio Content Layout */}
      <main className="studio-layout">
        {/* Left Column: Input Controls & Prediction Pipeline */}
        <section className="controls-column">
          <ParameterPanel
            parameters={parameters}
            onChange={handleParamChange}
            onReset={handleReset}
            pointCount={pointCount}
            onPointCountChange={setPointCount}
            spacing={spacing}
            onSpacingChange={setSpacing}
            validation={validation}
          />

          <PredictionPanel
            parameters={parameters}
            apiEndpoint={apiEndpoint}
            onEndpointChange={(ep) => {
              setApiEndpoint(ep);
              refreshBackendState(ep);
            }}
            selectedModelVersion={selectedModelVersion}
            onModelVersionChange={setSelectedModelVersion}
            availableModels={availableModels}
            onPolarSweepComplete={(res) => {
              setPolarData(res);
              setActiveView('polar');
            }}
            isApiConnected={isApiConnected}
            isSweepLoading={isSweepLoading}
            isSweepSynced={isSweepSynced}
            onRunSweep={() => runPolarSweep(parameters, { switchView: true })}
          />
        </section>

        {/* Right Column: Visualization Viewport & Engineering Summary */}
        <section className="viewport-column">
          {/* View Mode Tab Switcher */}
          <div className="viewport-tab-bar">
            <button
              type="button"
              className={`viewport-tab-btn ${activeView === 'airfoil' ? 'active' : ''}`}
              onClick={() => setActiveView('airfoil')}
            >
              📐 2D Airfoil Profile ({geometry.designation})
            </button>
            <button
              type="button"
              className={`viewport-tab-btn ${activeView === 'planform' ? 'active' : ''}`}
              onClick={() => setActiveView('planform')}
            >
              ✈ 3D Wing Planform (AR {parameters.aspect_ratio} | λ {parameters.taper_ratio})
            </button>
            <button
              type="button"
              className={`viewport-tab-btn ${activeView === 'polar' ? 'active' : ''}`}
              onClick={() => setActiveView('polar')}
            >
              📈 Aerodynamic Polars &amp; Sweep {polarData ? `(${polarData.polar?.length} pts)` : ''}
            </button>
          </div>

          {/* Active Viewport Render */}
          {activeView === 'airfoil' && (
            <AirfoilPlot
              geometry={geometry}
              angleOfAttack={parameters.angle_of_attack}
              validation={validation}
            />
          )}

          {activeView === 'planform' && (
            <WingPlanformPlot
              parameters={parameters}
              nacaGeometry={geometry}
            />
          )}

          {activeView === 'polar' && (
            <PolarPlot
              polarData={polarData}
              currentAoA={parameters.angle_of_attack}
              onAoASelect={(aoa) => handleParamChange('angle_of_attack', aoa)}
              parameters={parameters}
              isSweepUpdating={isSweepLoading}
              onRecomputeSweep={() => runPolarSweep(parameters, { switchView: false })}
            />
          )}

          <GeometrySummary
            geometry={geometry}
            parameters={parameters}
          />
        </section>
      </main>

      {/* Footer & Architectural Principles */}
      <footer className="app-footer">
        <div className="footer-principles">
          <span className="principle-pill">
            <strong>Architecture:</strong> Dual Independent Pipelines (Geometry Engine + ML Inference)
          </span>
          <span className="principle-pill">
            <strong>ML Surrogate:</strong> MLPro + MultiOutput SVR (R² CL 0.972, CD 0.982)
          </span>
          <span className="principle-pill">
            <strong>Registry:</strong> MLflow Automated Champion/Previous Promotion
          </span>
          <span className="principle-pill">
            <strong>Specifications:</strong> WING_RENDERER.md &amp; SHARE.md
          </span>
        </div>
      </footer>
    </div>
  );
}

export default App;
