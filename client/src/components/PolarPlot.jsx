import React, { useState, useMemo, useRef } from 'react';
import { getWingConfigSignature } from '../geometry/wing.js';

export function PolarPlot({
  polarData,
  currentAoA,
  onAoASelect,
  parameters,
  isSweepUpdating = false,
  onRecomputeSweep,
}) {
  const [activeTab, setActiveTab] = useState('cl'); // 'cl' (CL vs alpha), 'cd' (Drag Polar CL vs CD), 'ld' (L/D vs alpha)
  const [hoverPt, setHoverPt] = useState(null);
  const svgRef = useRef(null);

  const { polar = [], metrics = {}, isFallback, version } = polarData || {};

  // Check if current sweep matches active wing parameters
  const isSynced = useMemo(() => {
    if (!polarData || !parameters) return false;
    const currentSig = getWingConfigSignature(parameters, version || 'champion');
    return polarData.configSignature === currentSig;
  }, [polarData, parameters, version]);

  // Canvas bounds
  const viewWidth = 920;
  const viewHeight = 440;
  const plotLeft = 85;
  const plotRight = 855;
  const plotTop = 45;
  const plotBottom = 385;
  const plotAreaWidth = plotRight - plotLeft;
  const plotAreaHeight = plotBottom - plotTop;

  // Determine domain and ranges depending on active tab
  const chartConfig = useMemo(() => {
    if (!polar || polar.length === 0) return null;

    let xMin, xMax, yMin, yMax, xKey, yKey, xLabel, yLabel, formatX, formatY;

    if (activeTab === 'cl') {
      xKey = 'alpha';
      yKey = 'cl';
      xLabel = 'Angle of Attack α (deg)';
      yLabel = 'Lift Coefficient CL';
      xMin = Math.min(...polar.map((p) => p.alpha));
      xMax = Math.max(...polar.map((p) => p.alpha));
      yMin = Math.min(0, ...polar.map((p) => p.cl)) - 0.05;
      yMax = Math.max(...polar.map((p) => p.cl)) + 0.1;
      formatX = (v) => `${v.toFixed(0)}°`;
      formatY = (v) => v.toFixed(2);
    } else if (activeTab === 'cd') {
      xKey = 'cd';
      yKey = 'cl';
      xLabel = 'Drag Coefficient CD';
      yLabel = 'Lift Coefficient CL';
      xMin = 0;
      xMax = Math.max(...polar.map((p) => p.cd)) * 1.15;
      yMin = Math.min(0, ...polar.map((p) => p.cl)) - 0.05;
      yMax = Math.max(...polar.map((p) => p.cl)) + 0.1;
      formatX = (v) => v.toFixed(3);
      formatY = (v) => v.toFixed(2);
    } else {
      // 'ld'
      xKey = 'alpha';
      yKey = 'l_over_d';
      xLabel = 'Angle of Attack α (deg)';
      yLabel = 'Aerodynamic Efficiency L / D';
      xMin = Math.min(...polar.map((p) => p.alpha));
      xMax = Math.max(...polar.map((p) => p.alpha));
      yMin = 0;
      yMax = Math.max(10, ...polar.map((p) => p.l_over_d)) * 1.15;
      formatX = (v) => `${v.toFixed(0)}°`;
      formatY = (v) => v.toFixed(1);
    }

    return { xMin, xMax, yMin, yMax, xKey, yKey, xLabel, yLabel, formatX, formatY };
  }, [polar, activeTab]);

  // Coordinate transforms
  const toScreen = React.useCallback(
    (xVal, yVal) => {
      if (!chartConfig) return [0, 0];
      const { xMin, xMax, yMin, yMax } = chartConfig;
      const sx = plotLeft + ((xVal - xMin) / (xMax - xMin)) * plotAreaWidth;
      const sy = plotBottom - ((yVal - yMin) / (yMax - yMin)) * plotAreaHeight;
      return [sx, sy];
    },
    [chartConfig, plotLeft, plotBottom, plotAreaWidth, plotAreaHeight]
  );

  // SVG Path generation
  const pathD = useMemo(() => {
    if (!chartConfig || !polar || polar.length === 0) return '';
    const { xKey, yKey } = chartConfig;
    return polar
      .map((p, i) => {
        const [sx, sy] = toScreen(p[xKey], p[yKey]);
        return `${i === 0 ? 'M' : 'L'} ${sx.toFixed(1)} ${sy.toFixed(1)}`;
      })
      .join(' ');
  }, [chartConfig, polar, toScreen]);

  // Current operating point on the curve
  const currentPoint = useMemo(() => {
    if (!polar || polar.length === 0 || currentAoA == null) return null;
    let closest = polar[0];
    let minDiff = 999;
    for (const p of polar) {
      const diff = Math.abs(p.alpha - currentAoA);
      if (diff < minDiff) {
        minDiff = diff;
        closest = p;
      }
    }
    return closest;
  }, [polar, currentAoA]);

  // Grid tick generation
  const ticks = useMemo(() => {
    if (!chartConfig) return { xTicks: [], yTicks: [] };
    const { xMin, xMax, yMin, yMax } = chartConfig;
    const xStep = (xMax - xMin) / 8;
    const yStep = (yMax - yMin) / 6;

    const xTicks = [];
    for (let x = xMin; x <= xMax + 0.001; x += xStep) {
      xTicks.push(x);
    }
    const yTicks = [];
    for (let y = yMin; y <= yMax + 0.001; y += yStep) {
      yTicks.push(y);
    }
    return { xTicks, yTicks };
  }, [chartConfig]);

  // Mouse move handler for crosshair inspection using 2D screen distance
  const handleMouseMove = (e) => {
    if (!svgRef.current || !polar || polar.length === 0 || !chartConfig) return;
    const rect = svgRef.current.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;
    const scaleFactorX = viewWidth / rect.width;
    const scaleFactorY = viewHeight / rect.height;
    const svgX = mouseX * scaleFactorX;
    const svgY = mouseY * scaleFactorY;

    let closest = null;
    let minDistance = Infinity;
    const { xKey, yKey } = chartConfig;

    for (const p of polar) {
      const [sx, sy] = toScreen(p[xKey], p[yKey]);
      const dist = Math.hypot(sx - svgX, sy - svgY);
      if (dist < minDistance) {
        minDistance = dist;
        closest = p;
      }
    }

    if (minDistance < 65) {
      setHoverPt(closest);
    } else {
      setHoverPt(null);
    }
  };

  // Export polar data as CSV
  const handleExportCsv = () => {
    if (!polar || polar.length === 0) return;
    let csv = 'alpha_deg,CL,CD,L_over_D\n';
    polar.forEach((p) => {
      csv += `${p.alpha.toFixed(2)},${p.cl.toFixed(5)},${p.cd.toFixed(5)},${p.l_over_d.toFixed(2)}\n`;
    });
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aeroforge_polar_sweep.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (!polar || polar.length === 0) {
    return (
      <div className="airfoil-plot-card">
        <div className="polar-placeholder-box">
          <div className="placeholder-icon">{isSweepUpdating ? '⏳' : '📈'}</div>
          <h4 className="placeholder-title">
            {isSweepUpdating ? 'Computing Aerodynamic Polar Sweep...' : 'No Aerodynamic Polar Computed'}
          </h4>
          <p className="placeholder-desc">
            {isSweepUpdating
              ? 'Evaluating 21 angle of attack operating points through FastAPI ML surrogate backend...'
              : 'Click "Compute Polar Sweep" or adjust wing parameters to evaluate 3D wing performance curves.'}
          </p>
          {onRecomputeSweep && !isSweepUpdating && (
            <button
              type="button"
              className="export-btn"
              onClick={onRecomputeSweep}
              style={{ marginTop: '12px' }}
            >
              ⚡ Compute Polar Sweep Now
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="airfoil-plot-card">
      {/* Polar Header / Sub-tabs & Sync Status */}
      <div className="plot-toolbar">
        <div className="toolbar-left">
          <div className="polar-mode-selector">
            <button
              type="button"
              className={`polar-mode-btn ${activeTab === 'cl' ? 'active' : ''}`}
              onClick={() => setActiveTab('cl')}
            >
              Lift Curve (CL vs α)
            </button>
            <button
              type="button"
              className={`polar-mode-btn ${activeTab === 'cd' ? 'active' : ''}`}
              onClick={() => setActiveTab('cd')}
            >
              Drag Polar (CL vs CD)
            </button>
            <button
              type="button"
              className={`polar-mode-btn ${activeTab === 'ld' ? 'active' : ''}`}
              onClick={() => setActiveTab('ld')}
            >
              Efficiency (L/D vs α)
            </button>
          </div>
        </div>

        <div className="toolbar-right">
          {/* Configuration Sync Indicator */}
          {isSweepUpdating ? (
            <div className="config-sync-badge">
              <span className="sync-updating">⏳ Updating Polar...</span>
            </div>
          ) : isSynced ? (
            <div
              className="config-sync-badge"
              title={`Polar sweep is synchronized with current wing: ${polarData.wingLabel || ''}`}
            >
              <span className="sync-active">● {polarData.wingLabel || 'In Sync'}</span>
            </div>
          ) : (
            <div className="config-sync-badge">
              <span className="sync-stale">⚠️ Config Changed</span>
              {onRecomputeSweep && (
                <button
                  type="button"
                  className="sync-btn"
                  onClick={onRecomputeSweep}
                  title="Click to recalculate polar for modified wing configuration"
                >
                  Update Polar
                </button>
              )}
            </div>
          )}

          <span className="profile-chip">
            Model: {version || 'champion'} {isFallback ? '(Analytical)' : '(ML Surrogate)'}
          </span>
          <button
            type="button"
            className="export-btn"
            onClick={handleExportCsv}
            title="Export Polar Curves to CSV"
          >
            📊 Export CSV
          </button>
        </div>
      </div>

      {/* Main Graph SVG Canvas */}
      <div
        className="svg-container"
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverPt(null)}
        onClick={() => {
          if (onAoASelect && hoverPt) {
            onAoASelect(hoverPt.alpha);
          }
        }}
        style={{ cursor: hoverPt ? 'pointer' : 'default' }}
        title={hoverPt ? `Click to set Angle of Attack to ${hoverPt.alpha}°` : undefined}
      >
        <svg
          ref={svgRef}
          className="airfoil-svg"
          viewBox={`0 0 ${viewWidth} ${viewHeight}`}
          preserveAspectRatio="xMidYMid meet"
        >
          {/* Background */}
          <rect width={viewWidth} height={viewHeight} fill="var(--plot-bg)" />

          {/* Grid lines */}
          <g className="grid-lines">
            {ticks.xTicks.map((xVal, i) => {
              const [sx] = toScreen(xVal, chartConfig.yMin);
              return (
                <line
                  key={`gx-${i}`}
                  x1={sx}
                  y1={plotTop}
                  x2={sx}
                  y2={plotBottom}
                  stroke="var(--plot-grid)"
                  strokeWidth="0.8"
                />
              );
            })}
            {ticks.yTicks.map((yVal, i) => {
              const [, sy] = toScreen(chartConfig.xMin, yVal);
              return (
                <line
                  key={`gy-${i}`}
                  x1={plotLeft}
                  y1={sy}
                  x2={plotRight}
                  y2={sy}
                  stroke="var(--plot-grid)"
                  strokeWidth="0.8"
                />
              );
            })}
          </g>

          {/* Axes */}
          <line
            x1={plotLeft}
            y1={plotBottom}
            x2={plotRight}
            y2={plotBottom}
            stroke="var(--plot-axis)"
            strokeWidth="1.2"
          />
          <line
            x1={plotLeft}
            y1={plotTop}
            x2={plotLeft}
            y2={plotBottom}
            stroke="var(--plot-axis)"
            strokeWidth="1.2"
          />

          {/* Zero lines if in range */}
          {chartConfig.yMin < 0 && chartConfig.yMax > 0 && (
            <line
              x1={plotLeft}
              y1={toScreen(chartConfig.xMin, 0)[1]}
              x2={plotRight}
              y2={toScreen(chartConfig.xMin, 0)[1]}
              stroke="var(--plot-axis)"
              strokeWidth="1.0"
              strokeDasharray="4 4"
            />
          )}

          {/* Tick Labels */}
          {ticks.xTicks.map((xVal, i) => {
            const [sx] = toScreen(xVal, chartConfig.yMin);
            return (
              <text
                key={`lx-${i}`}
                x={sx}
                y={plotBottom + 16}
                textAnchor="middle"
                fill="var(--plot-axis-text)"
                fontSize="10"
                fontFamily="var(--mono)"
              >
                {chartConfig.formatX(xVal)}
              </text>
            );
          })}

          {ticks.yTicks.map((yVal, i) => {
            const [, sy] = toScreen(chartConfig.xMin, yVal);
            return (
              <text
                key={`ly-${i}`}
                x={plotLeft - 10}
                y={sy + 3}
                textAnchor="end"
                fill="var(--plot-axis-text)"
                fontSize="10"
                fontFamily="var(--mono)"
              >
                {chartConfig.formatY(yVal)}
              </text>
            );
          })}

          {/* Axis Titles */}
          <text
            x={plotLeft + plotAreaWidth / 2}
            y={plotBottom + 34}
            textAnchor="middle"
            fill="var(--plot-axis-text)"
            fontSize="11"
            fontWeight="600"
          >
            {chartConfig.xLabel}
          </text>

          <text
            x={22}
            y={plotTop + plotAreaHeight / 2}
            textAnchor="middle"
            transform={`rotate(-90, 22, ${plotTop + plotAreaHeight / 2})`}
            fill="var(--plot-axis-text)"
            fontSize="11"
            fontWeight="600"
          >
            {chartConfig.yLabel}
          </text>

          {/* Polar Curve Line */}
          <path
            d={pathD}
            fill="none"
            stroke={activeTab === 'ld' ? 'var(--ld-color)' : activeTab === 'cd' ? 'var(--cd-color)' : 'var(--cl-color)'}
            strokeWidth="3.0"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Data Points */}
          {polar.map((p, i) => {
            const [sx, sy] = toScreen(p[chartConfig.xKey], p[chartConfig.yKey]);
            const isOptimum =
              activeTab === 'ld'
                ? Math.abs(p.l_over_d - metrics.max_l_over_d) < 0.05
                : activeTab === 'cl'
                ? Math.abs(p.cl - metrics.cl_max) < 0.005
                : false;

            return (
              <circle
                key={i}
                cx={sx}
                cy={sy}
                r={isOptimum ? 5 : 3}
                fill={isOptimum ? 'var(--camber-stroke)' : 'var(--airfoil-stroke)'}
                stroke="var(--plot-bg)"
                strokeWidth="1.5"
              />
            );
          })}

          {/* Current Operating Angle of Attack Indicator */}
          {currentPoint && (
            (() => {
              const [curSx, curSy] = toScreen(currentPoint[chartConfig.xKey], currentPoint[chartConfig.yKey]);
              return (
                <g className="operating-point-indicator">
                  <circle cx={curSx} cy={curSy} r="9" fill="none" stroke="var(--accent)" strokeWidth="2" opacity="0.6" />
                  <circle cx={curSx} cy={curSy} r="4.5" fill="var(--accent)" />
                  <text
                    x={curSx}
                    y={curSy - 13}
                    textAnchor="middle"
                    fill="var(--accent)"
                    fontSize="10"
                    fontWeight="700"
                    fontFamily="var(--mono)"
                  >
                    Current AoA ({currentPoint.alpha}°)
                  </text>
                </g>
              );
            })()
          )}

          {/* In-SVG Interactive Hover Crosshair & Tooltip Box */}
          {hoverPt && (
            (() => {
              const [hSx, hSy] = toScreen(hoverPt[chartConfig.xKey], hoverPt[chartConfig.yKey]);
              const boxW = 142;
              const boxH = 80;

              // Tooltip boundary clamping in SVG coordinate space
              const tooltipX = hSx + 14 + boxW > plotRight ? hSx - boxW - 14 : hSx + 14;
              const tooltipY = Math.max(plotTop + 6, Math.min(plotBottom - boxH - 6, hSy - 38));

              return (
                <g className="svg-polar-hover" pointerEvents="none">
                  {/* Subtle crosshairs */}
                  <line
                    x1={hSx}
                    y1={plotTop}
                    x2={hSx}
                    y2={plotBottom}
                    stroke="var(--accent)"
                    strokeDasharray="3 3"
                    opacity="0.65"
                    strokeWidth="1.2"
                  />
                  <line
                    x1={plotLeft}
                    y1={hSy}
                    x2={plotRight}
                    y2={hSy}
                    stroke="var(--accent)"
                    strokeDasharray="3 3"
                    opacity="0.65"
                    strokeWidth="1.2"
                  />

                  {/* Active hover node highlight */}
                  <circle cx={hSx} cy={hSy} r="6" fill="var(--camber-stroke)" stroke="#ffffff" strokeWidth="2" />

                  {/* Integrated In-SVG Tooltip Box */}
                  <g transform={`translate(${tooltipX}, ${tooltipY})`}>
                    <rect
                      width={boxW}
                      height={boxH}
                      rx="6"
                      fill="#121722"
                      stroke="var(--card-border)"
                      strokeWidth="1.2"
                      opacity="0.96"
                    />
                    <text
                      x="10"
                      y="17"
                      fill="var(--text-h)"
                      fontSize="11"
                      fontFamily="var(--mono)"
                      fontWeight="700"
                    >
                      AoA: {hoverPt.alpha != null ? hoverPt.alpha.toFixed(1) : '—'}°
                    </text>
                    <line x1="8" y1="23" x2={boxW - 8} y2="23" stroke="var(--card-border)" strokeWidth="0.8" />
                    <text
                      x="10"
                      y="37"
                      fill="var(--cl-color)"
                      fontSize="10.5"
                      fontFamily="var(--mono)"
                      fontWeight="600"
                    >
                      CL: {hoverPt.cl != null ? hoverPt.cl.toFixed(4) : '—'}
                    </text>
                    <text
                      x="10"
                      y="52"
                      fill="var(--cd-color)"
                      fontSize="10.5"
                      fontFamily="var(--mono)"
                      fontWeight="600"
                    >
                      CD: {hoverPt.cd != null ? hoverPt.cd.toFixed(4) : '—'}
                    </text>
                    <text
                      x="10"
                      y="67"
                      fill="var(--ld-color)"
                      fontSize="10.5"
                      fontFamily="var(--mono)"
                      fontWeight="600"
                    >
                      L / D: {hoverPt.l_over_d != null ? hoverPt.l_over_d.toFixed(1) : '—'}
                    </text>
                  </g>
                </g>
              );
            })()
          )}
        </svg>
      </div>

      {/* Legend & Action Instruction Bar */}
      <div className="plot-legend-footer">
        <span className="legend-item">
          <span
            className="legend-line"
            style={{
              background:
                activeTab === 'ld'
                  ? 'var(--ld-color)'
                  : activeTab === 'cd'
                  ? 'var(--cd-color)'
                  : 'var(--cl-color)',
            }}
          ></span>
          {activeTab === 'cl'
            ? '3D Lift Coefficient (CL vs α)'
            : activeTab === 'cd'
            ? 'Drag Polar (CL vs CD)'
            : 'Aerodynamic Efficiency (L/D vs α)'}
        </span>
        <span className="legend-item">
          <span className="legend-dot" style={{ background: 'var(--accent)' }}></span>
          Current Operating AoA ({currentAoA != null ? `${currentAoA}°` : '—'})
        </span>
        <span className="legend-item" style={{ marginLeft: 'auto', color: 'var(--text-muted)', fontSize: '11px' }}>
          💡 Click any point on the curve to set Angle of Attack
        </span>
      </div>

      {/* KPI Performance Summary Bar */}
      <div className="polar-kpi-bar">
        <div className="kpi-item">
          <span className="kpi-label">Peak Efficiency (L/D)<sub>max</sub></span>
          <span className="kpi-value ld-value">{metrics.max_l_over_d ?? '—'}</span>
          <span className="kpi-sub">at α = {metrics.optimum_alpha_deg ?? '—'}°</span>
        </div>
        <div className="kpi-item">
          <span className="kpi-label">Max Lift C<sub>L,max</sub></span>
          <span className="kpi-value cl-value">{metrics.cl_max ?? '—'}</span>
          <span className="kpi-sub">at α = {metrics.cl_max_alpha_deg ?? '—'}°</span>
        </div>
        <div className="kpi-item">
          <span className="kpi-label">Minimum Drag C<sub>D,min</sub></span>
          <span className="kpi-value cd-value">{metrics.cd_min ?? '—'}</span>
          <span className="kpi-sub">at α = {metrics.cd_min_alpha_deg ?? '—'}°</span>
        </div>
        <div className="kpi-item">
          <span className="kpi-label">Lift Curve Slope C<sub>Lα</sub></span>
          <span className="kpi-value">{metrics.lift_curve_slope_per_deg ? `${metrics.lift_curve_slope_per_deg} /deg` : '—'}</span>
          <span className="kpi-sub">{metrics.lift_curve_slope_per_rad ? `${metrics.lift_curve_slope_per_rad} /rad` : ''}</span>
        </div>
        <div className="kpi-item">
          <span className="kpi-label">Zero-Lift Angle α<sub>0L</sub></span>
          <span className="kpi-value">{metrics.zero_lift_alpha_deg != null ? `${metrics.zero_lift_alpha_deg}°` : '—'}</span>
          <span className="kpi-sub">Camber offset</span>
        </div>
      </div>
    </div>
  );
}
