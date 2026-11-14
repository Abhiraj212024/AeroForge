import React, { useMemo } from 'react';
import { calculateWingPlanformGeometry } from '../geometry/wing.js';

export function GeometrySummary({ geometry, parameters }) {
  const planform = useMemo(() => {
    return calculateWingPlanformGeometry(parameters, 1.0);
  }, [parameters]);

  if (!geometry) return null;

  const { metrics = {}, params = {}, designation = 'NACA' } = geometry;
  const { aspect_ratio = 8.0, taper_ratio = 0.6, twist_tip_deg = -2.0, angle_of_attack = 4.0 } = parameters || {};
  const pMetrics = planform?.metrics || {};

  return (
    <div className="geometry-summary-card">
      <h3 className="summary-title">Aerodynamic &amp; Geometric Specifications</h3>

      <div className="specs-columns">
        {/* Airfoil Cross-Section Specs */}
        <div className="specs-block">
          <div className="specs-block-title">2D Airfoil Characteristics ({designation})</div>
          <div className="spec-table">
            <div className="spec-row">
              <span className="spec-name">Maximum Camber (m):</span>
              <span className="spec-val">
                {((params?.m ?? 0.02) * 100).toFixed(2)}% chord ({(params?.m ?? 0.02).toFixed(4)} c)
              </span>
            </div>
            <div className="spec-row">
              <span className="spec-name">Camber Location (p):</span>
              <span className="spec-val">
                {((params?.p ?? 0.4) * 100).toFixed(1)}% chord ({(params?.p ?? 0.4).toFixed(2)} c)
              </span>
            </div>
            <div className="spec-row">
              <span className="spec-name">Maximum Thickness (t):</span>
              <span className="spec-val">
                {((params?.t ?? 0.12) * 100).toFixed(2)}% chord ({(params?.t ?? 0.12).toFixed(4)} c)
              </span>
            </div>
            <div className="spec-row">
              <span className="spec-name">Leading Edge Radius (r_le):</span>
              <span className="spec-val">
                {((metrics?.leadingEdgeRadius ?? 0.015) * 100).toFixed(3)}% chord
              </span>
            </div>
            <div className="spec-row">
              <span className="spec-name">Cross-Section Area (A / c²):</span>
              <span className="spec-val">{(metrics?.crossSectionArea ?? 0.08).toFixed(5)}</span>
            </div>
            <div className="spec-row">
              <span className="spec-name">Trailing Edge Gap:</span>
              <span className="spec-val">{((metrics?.trailingEdgeGap ?? 0.002) * 100).toFixed(3)}% c</span>
            </div>
          </div>
        </div>

        {/* Complete 3D Wing Planform Specs */}
        <div className="specs-block">
          <div className="specs-block-title">3D Wing Planform &amp; Flow State (Section 1 &amp; 14)</div>
          <div className="spec-table">
            <div className="spec-row">
              <span className="spec-name">Wing Aspect Ratio (AR = b²/S):</span>
              <span className="spec-val">{(aspect_ratio ?? 8.0).toFixed(2)}</span>
            </div>
            <div className="spec-row">
              <span className="spec-name">Taper Ratio (λ = ct/cr):</span>
              <span className="spec-val">{(taper_ratio ?? 0.6).toFixed(2)} (ct = {(pMetrics.tipChord ?? 0.6).toFixed(2)} cr)</span>
            </div>
            <div className="spec-row">
              <span className="spec-name">Wingspan (b / cr):</span>
              <span className="spec-val">{(pMetrics.wingspan ?? 8.0).toFixed(2)} cr (b/2 = {(pMetrics.semispan ?? 4.0).toFixed(2)})</span>
            </div>
            <div className="spec-row">
              <span className="spec-name">Planform Area (S / cr²):</span>
              <span className="spec-val">{(pMetrics.planformArea ?? 8.0).toFixed(2)} cr²</span>
            </div>
            <div className="spec-row">
              <span className="spec-name">Mean Aero Chord (MAC c̄):</span>
              <span className="spec-val">{(pMetrics.mac ?? 1.0).toFixed(3)} cr (at y = {(pMetrics.yMac ?? 1.5).toFixed(2)} cr)</span>
            </div>
            <div className="spec-row">
              <span className="spec-name">Tip Geometric Twist (θt):</span>
              <span className="spec-val">{twist_tip_deg > 0 ? `+${twist_tip_deg}°` : `${twist_tip_deg}°`} (Washout)</span>
            </div>
            <div className="spec-row">
              <span className="spec-name">Freestream Angle of Attack (α):</span>
              <span className="spec-val">{angle_of_attack > 0 ? `+${angle_of_attack}°` : `${angle_of_attack}°`}</span>
            </div>
            <div className="spec-row">
              <span className="spec-name">Oswald Efficiency / Induced k:</span>
              <span className="spec-val">e = {(pMetrics.oswaldE ?? pMetrics.oswaldEfficiency ?? 0.85).toFixed(3)} | k = {(pMetrics.inducedDragFactor ?? 0.05).toFixed(4)}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
