import React, { useState, useMemo, useCallback } from 'react';
import { calculateWingPlanformGeometry, exportWingOpenScad } from '../geometry/wing.js';

export function WingPlanformPlot({ parameters, nacaGeometry }) {
  const [viewMode, setViewMode] = useState('full'); // 'full' or 'half'
  const [showMac, setShowMac] = useState(true);
  const [showQuarterChord, setShowQuarterChord] = useState(true);
  const [showDimensions, setShowDimensions] = useState(true);

  const planform = useMemo(() => {
    return calculateWingPlanformGeometry(parameters, 1.0);
  }, [parameters]);

  const { metrics, referencePoints, semiWingOutline, fullWingOutline, params } = planform;

  // SVG canvas setup
  const viewWidth = 920;
  const viewHeight = 440;
  const plotLeft = 70;
  const plotRight = 850;
  const plotTop = 50;
  const plotBottom = 390;
  const plotAreaWidth = plotRight - plotLeft;
  const plotAreaHeight = plotBottom - plotTop;

  // Geometry bounds
  // Spanwise axis corresponds to horizontal SVG axis, chordwise axis corresponds to vertical SVG axis (pointing down)
  const isFull = viewMode === 'full';
  const spanToFit = isFull ? metrics.wingspan : metrics.semispan;
  const chordToFit = Math.max(metrics.rootChord, metrics.tipChord) * 1.5;

  // Compute uniform scale so wing fits within plot area with margins
  const scaleX = (plotAreaWidth * 0.88) / spanToFit;
  const scaleY = (plotAreaHeight * 0.70) / chordToFit;
  const scale = Math.min(scaleX, scaleY);

  // Center the planform
  // Origin (x=0 root LE, y=0 centerline)
  const centerX = isFull ? plotLeft + plotAreaWidth / 2 : plotLeft + 120;
  const centerY = plotTop + 110;

  // Transform coordinates: spanwise y -> SVG X, chordwise x -> SVG Y
  const toScreen = useCallback((chordX, spanY) => {
    const screenX = centerX + spanY * scale;
    const screenY = centerY + chordX * scale;
    return [screenX, screenY];
  }, [centerX, centerY, scale]);

  // Generate SVG path for the wing outline
  const outlinePath = useMemo(() => {
    const points = (isFull ? fullWingOutline : semiWingOutline) || [];
    if (!points || points.length === 0) return '';
    return points
      .map((p, i) => {
        const [sx, sy] = toScreen(p.x, p.y);
        return `${i === 0 ? 'M' : 'L'} ${sx.toFixed(1)} ${sy.toFixed(1)}`;
      })
      .join(' ') + ' Z';
  }, [isFull, fullWingOutline, semiWingOutline, toScreen]);

  // Quarter-chord line coordinates
  const qcPath = useMemo(() => {
    if (!referencePoints?.tipQC || !referencePoints?.rootQC) return '';
    if (isFull) {
      const [x1, y1] = toScreen(referencePoints.tipQC.x, -(metrics.semispan ?? 4));
      const [x2, y2] = toScreen(referencePoints.rootQC.x, 0);
      const [x3, y3] = toScreen(referencePoints.tipQC.x, metrics.semispan ?? 4);
      return `M ${x1} ${y1} L ${x2} ${y2} L ${x3} ${y3}`;
    } else {
      const [x1, y1] = toScreen(referencePoints.rootQC.x, 0);
      const [x2, y2] = toScreen(referencePoints.tipQC.x, metrics.semispan ?? 4);
      return `M ${x1} ${y1} L ${x2} ${y2}`;
    }
  }, [isFull, referencePoints, metrics.semispan, toScreen]);

  // Mean Aerodynamic Chord (MAC) lines
  const macRight = useMemo(() => {
    if (!referencePoints?.macLE || !referencePoints?.macTE) return null;
    const [xLe, yLe] = toScreen(referencePoints.macLE.x, referencePoints.macLE.y);
    const [xTe, yTe] = toScreen(referencePoints.macTE.x, referencePoints.macTE.y);
    return { xLe, yLe, xTe, yTe };
  }, [referencePoints, toScreen]);

  const macLeft = useMemo(() => {
    if (!isFull || !referencePoints?.macLE || !referencePoints?.macTE) return null;
    const [xLe, yLe] = toScreen(referencePoints.macLE.x, -referencePoints.macLE.y);
    const [xTe, yTe] = toScreen(referencePoints.macTE.x, -referencePoints.macTE.y);
    return { xLe, yLe, xTe, yTe };
  }, [isFull, referencePoints, toScreen]);

  // Export CAD Script handler
  const handleExportCad = () => {
    if (!nacaGeometry) return;
    const script = exportWingOpenScad(planform, nacaGeometry);
    const blob = new Blob([script], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aeroforge_wing_AR${params.aspectRatio}_TR${params.taperRatio}.scad`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="airfoil-plot-card">
      {/* Top Toolbar */}
      <div className="plot-toolbar">
        <div className="toolbar-left">
          <span className="profile-chip">
            Wing Planform — AR {metrics.aspectRatio ?? params.aspectRatio} | λ {params.taperRatio}
          </span>
          <span className="sample-badge">
            Span: {metrics.wingspan.toFixed(2)} c<sub>r</sub> | Area: {metrics.planformArea.toFixed(2)} c<sub>r</sub>²
          </span>
        </div>

        <div className="toolbar-right">
          <div className="polar-mode-selector">
            <button
              type="button"
              className={`polar-mode-btn ${viewMode === 'full' ? 'active' : ''}`}
              onClick={() => setViewMode('full')}
              title="Full Symmetrical Wingspan"
            >
              Full Span
            </button>
            <button
              type="button"
              className={`polar-mode-btn ${viewMode === 'half' ? 'active' : ''}`}
              onClick={() => setViewMode('half')}
              title="Half-Wing Semispan"
            >
              Semi-Span
            </button>
          </div>

          <div className="plot-toggles">
            <label className="toggle-label" title="Show Mean Aerodynamic Chord">
              <input
                type="checkbox"
                checked={showMac}
                onChange={(e) => setShowMac(e.target.checked)}
              />
              <span>MAC (c̄)</span>
            </label>
            <label className="toggle-label" title="Show Quarter-Chord Line">
              <input
                type="checkbox"
                checked={showQuarterChord}
                onChange={(e) => setShowQuarterChord(e.target.checked)}
              />
              <span>c/4 Axis</span>
            </label>
            <label className="toggle-label" title="Show Dimensional Callouts">
              <input
                type="checkbox"
                checked={showDimensions}
                onChange={(e) => setShowDimensions(e.target.checked)}
              />
              <span>Dimensions</span>
            </label>
          </div>

          <button
            type="button"
            className="export-btn"
            onClick={handleExportCad}
            title="Download OpenSCAD / CAD 3D Wing Model script"
          >
            💾 Export CAD
          </button>
        </div>
      </div>

      {/* Main SVG Viewport */}
      <div className="plot-svg-container">
        <svg
          className="airfoil-svg"
          viewBox={`0 0 ${viewWidth} ${viewHeight}`}
          preserveAspectRatio="xMidYMid meet"
        >
          <defs>
            <pattern id="planform-grid" width="30" height="30" patternUnits="userSpaceOnUse">
              <path d="M 30 0 L 0 0 0 30" fill="none" stroke="var(--plot-grid)" strokeWidth="0.8" />
            </pattern>
            <linearGradient id="wing-gradient" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.32" />
              <stop offset="100%" stopColor="var(--card-subtle)" stopOpacity="0.75" />
            </linearGradient>
            <marker id="arrow-dim" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto">
              <path d="M 0 0 L 6 3 L 0 6 Z" fill="var(--dim-stroke)" />
            </marker>
          </defs>

          {/* Grid Background */}
          <rect width={viewWidth} height={viewHeight} fill="var(--plot-bg)" />
          <rect
            x={plotLeft}
            y={plotTop}
            width={plotAreaWidth}
            height={plotAreaHeight}
            fill="url(#planform-grid)"
            stroke="var(--plot-axis)"
            strokeWidth="1"
          />

          {/* Centerline (Fuselage / Symmetry Axis) */}
          <line
            x1={centerX}
            y1={plotTop}
            x2={centerX}
            y2={plotBottom}
            stroke="var(--text-muted)"
            strokeWidth="1.2"
            strokeDasharray="8 4 2 4"
            opacity="0.6"
          />
          <text
            x={centerX}
            y={plotTop + 14}
            textAnchor="middle"
            fill="var(--text-muted)"
            fontSize="10"
            fontFamily="var(--mono)"
          >
            CL Plane of Symmetry
          </text>

          {/* Wing Planform Solid Outline */}
          <path
            d={outlinePath}
            fill="url(#wing-gradient)"
            stroke="var(--airfoil-stroke)"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />

          {/* Quarter-Chord Aerodynamic Center Line */}
          {showQuarterChord && (
            <path
              d={qcPath}
              fill="none"
              stroke="var(--quarter-chord)"
              strokeWidth="1.6"
              strokeDasharray="5 3"
            />
          )}

          {/* Mean Aerodynamic Chord (MAC) */}
          {showMac && (
            <>
              {/* Right Wing MAC */}
              <line
                x1={macRight.xLe}
                y1={macRight.yLe}
                x2={macRight.xTe}
                y2={macRight.yTe}
                stroke="var(--camber-stroke)"
                strokeWidth="3.2"
                strokeLinecap="round"
              />
              <circle cx={macRight.xLe} cy={macRight.yLe} r="3" fill="var(--camber-stroke)" />
              <circle cx={macRight.xTe} cy={macRight.yTe} r="3" fill="var(--camber-stroke)" />
              <text
                x={macRight.xLe + 8}
                y={(macRight.yLe + macRight.yTe) / 2}
                fill="var(--camber-stroke)"
                fontSize="11"
                fontWeight="600"
                fontFamily="var(--mono)"
              >
                MAC (c̄ = {metrics.mac.toFixed(3)})
              </text>

              {/* Left Wing MAC (if full span) */}
              {macLeft && (
                <>
                  <line
                    x1={macLeft.xLe}
                    y1={macLeft.yLe}
                    x2={macLeft.xTe}
                    y2={macLeft.yTe}
                    stroke="var(--camber-stroke)"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                  />
                  <circle cx={macLeft.xLe} cy={macLeft.yLe} r="3" fill="var(--camber-stroke)" />
                  <circle cx={macLeft.xTe} cy={macLeft.yTe} r="3" fill="var(--camber-stroke)" />
                </>
              )}
            </>
          )}

          {/* Dimensional Annotations */}
          {showDimensions && (
            <g className="planform-annotations">
              {/* Root Chord Dimension Line */}
              {referencePoints?.rootLE && referencePoints?.rootTE && (() => {
                const [, rLeY] = toScreen(referencePoints.rootLE.x, 0);
                const [, rTeY] = toScreen(referencePoints.rootTE.x, 0);
                const dimOffset = centerX - 18;
                return (
                  <g>
                    <line
                      x1={dimOffset}
                      y1={rLeY}
                      x2={dimOffset}
                      y2={rTeY}
                      stroke="var(--dim-stroke)"
                      strokeWidth="1.2"
                    />
                    <line x1={dimOffset - 4} y1={rLeY} x2={dimOffset + 4} y2={rLeY} stroke="var(--dim-stroke)" />
                    <line x1={dimOffset - 4} y1={rTeY} x2={dimOffset + 4} y2={rTeY} stroke="var(--dim-stroke)" />
                    <text
                      x={dimOffset - 6}
                      y={(rLeY + rTeY) / 2}
                      textAnchor="end"
                      dominantBaseline="middle"
                      fill="var(--dim-stroke)"
                      fontSize="10"
                      fontFamily="var(--mono)"
                    >
                      c<sub>r</sub> = {(metrics?.rootChord ?? 1).toFixed(2)}
                    </text>
                  </g>
                );
              })()}

              {/* Tip Chord Dimension Line */}
              {referencePoints?.tipLE && referencePoints?.tipTE && (() => {
                const [tLeX, tLeY] = toScreen(referencePoints.tipLE.x, metrics.semispan ?? 4);
                const [, tTeY] = toScreen(referencePoints.tipTE.x, metrics.semispan ?? 4);
                const dimOffset = tLeX + 16;
                return (
                  <g>
                    <line
                      x1={dimOffset}
                      y1={tLeY}
                      x2={dimOffset}
                      y2={tTeY}
                      stroke="var(--dim-stroke)"
                      strokeWidth="1.2"
                    />
                    <line x1={dimOffset - 4} y1={tLeY} x2={dimOffset + 4} y2={tLeY} stroke="var(--dim-stroke)" />
                    <line x1={dimOffset - 4} y1={tTeY} x2={dimOffset + 4} y2={tTeY} stroke="var(--dim-stroke)" />
                    <text
                      x={dimOffset + 6}
                      y={(tLeY + tTeY) / 2}
                      dominantBaseline="middle"
                      fill="var(--dim-stroke)"
                      fontSize="10"
                      fontFamily="var(--mono)"
                    >
                      c<sub>t</sub> = {(metrics?.tipChord ?? 0.6).toFixed(2)}
                    </text>
                  </g>
                );
              })()}

              {/* Wingspan Dimension Line */}
              {(() => {
                const ySpanDim = plotBottom - 18;
                const [tipLeftX] = toScreen(0, isFull ? -metrics.semispan : 0);
                const [tipRightX] = toScreen(0, metrics.semispan);
                return (
                  <g>
                    <line
                      x1={tipLeftX}
                      y1={ySpanDim}
                      x2={tipRightX}
                      y2={ySpanDim}
                      stroke="var(--dim-stroke)"
                      strokeWidth="1.2"
                    />
                    <line x1={tipLeftX} y1={ySpanDim - 4} x2={tipLeftX} y2={ySpanDim + 4} stroke="var(--dim-stroke)" />
                    <line x1={tipRightX} y1={ySpanDim - 4} x2={tipRightX} y2={ySpanDim + 4} stroke="var(--dim-stroke)" />
                    <text
                      x={(tipLeftX + tipRightX) / 2}
                      y={ySpanDim - 6}
                      textAnchor="middle"
                      fill="var(--dim-stroke)"
                      fontSize="11"
                      fontWeight="600"
                      fontFamily="var(--mono)"
                    >
                      {isFull ? `Wingspan (b) = ${metrics.wingspan.toFixed(2)}` : `Semispan (b/2) = ${metrics.semispan.toFixed(2)}`}
                    </text>
                  </g>
                );
              })()}
            </g>
          )}

          {/* Tip Washout Twist Callout */}
          {(() => {
            const [tipX, tipY] = toScreen(referencePoints.tipLE.x, metrics.semispan);
            return (
              <g transform={`translate(${tipX}, ${tipY - 14})`}>
                <rect
                  x="-35"
                  y="-18"
                  width="70"
                  height="16"
                  rx="3"
                  fill="var(--card-bg)"
                  stroke="var(--card-border)"
                />
                <text
                  x="0"
                  y="-7"
                  textAnchor="middle"
                  fill="var(--accent)"
                  fontSize="9.5"
                  fontWeight="600"
                  fontFamily="var(--mono)"
                >
                  θ<sub>t</sub> = {params.twistTipDeg}°
                </text>
              </g>
            );
          })()}
        </svg>
      </div>

      {/* Planform Legend & Metrics Bar */}
      <div className="plot-legend-footer">
        <div className="legend-item">
          <span className="legend-line line-surface"></span>
          <span>Trapezoidal Planform (λ = {params.taperRatio})</span>
        </div>
        <div className="legend-item">
          <span className="legend-line" style={{ background: 'var(--camber-stroke)', height: '3px' }}></span>
          <span>Mean Aerodynamic Chord (MAC = {metrics.mac.toFixed(3)})</span>
        </div>
        <div className="legend-item">
          <span className="legend-line line-chord"></span>
          <span>Quarter-Chord Axis (c/4)</span>
        </div>
        <div className="legend-item">
          <span className="legend-line" style={{ background: 'var(--dim-stroke)' }}></span>
          <span>Oswald Efficiency e = {(metrics.oswaldE ?? metrics.oswaldEfficiency ?? 0.85).toFixed(3)}</span>
        </div>
      </div>
    </div>
  );
}
