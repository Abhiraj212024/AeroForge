/**
 * 3D Wing Planform Geometry Engine
 * Implements the mathematical formulations from WING_RENDERER.md Section 14.
 * 
 * Free of DOM or React dependencies.
 */

/**
 * Calculates complete 3D wing planform geometry specifications
 * 
 * @param {Object} params - { aspect_ratio, taper_ratio, twist_tip_deg, angle_of_attack }
 * @param {number} rootChord - Reference root chord length (default 1.0)
 */
export function calculateWingPlanformGeometry(params, rootChord = 1.0) {
  const ar = Math.max(1.0, Number(params?.aspect_ratio ?? 8.0));
  const tr = Math.max(0.05, Math.min(1.5, Number(params?.taper_ratio ?? 0.6)));
  const twistTipDeg = Number(params?.twist_tip_deg ?? -2.0);
  const aoaDeg = Number(params?.angle_of_attack ?? 4.0);
  const cr = Math.max(0.1, Number(rootChord));

  // Tip chord
  const ct = cr * tr;
  // Mean geometric chord
  const cGeom = (cr + ct) / 2;
  // Total wingspan b and semispan s
  const span = ar * cGeom;
  const semispan = span / 2;
  // Planform area S
  const area = span * cGeom;

  // Mean Aerodynamic Chord (MAC)
  // c_bar = (2/3) * cr * (1 + tr + tr^2) / (1 + tr)
  const mac = (2 / 3) * cr * (1 + tr + tr * tr) / (1 + tr);
  // Spanwise location of MAC from centerline
  // y_mac = (b / 6) * (1 + 2*tr) / (1 + tr)
  const yMac = (span / 6) * (1 + 2 * tr) / (1 + tr);

  // Oswald efficiency factor approximation
  const deltaTr = Math.abs(tr - 0.4);
  const oswaldE = Math.max(0.70, Math.min(0.98, 0.95 - 0.05 * deltaTr));
  const inducedDragFactor = 1 / (Math.PI * ar * oswaldE);

  // Reference unswept quarter-chord line alignment:
  // Root quarter-chord is at x = 0.25 * cr
  // Tip quarter-chord is at x = 0.25 * cr
  const rootLeX = 0;
  const rootTeX = cr;
  const tipLeX = 0.25 * cr - 0.25 * ct;
  const tipTeX = tipLeX + ct;

  // Leading edge sweep angle
  const leSweepRad = Math.atan2(tipLeX - rootLeX, semispan);
  const leSweepDeg = (leSweepRad * 180) / Math.PI;

  // Trailing edge sweep angle
  const teSweepRad = Math.atan2(tipTeX - rootTeX, semispan);
  const teSweepDeg = (teSweepRad * 180) / Math.PI;

  // Quarter-chord sweep angle (0 by default alignment)
  const qcSweepDeg = 0;

  // MAC position along x
  const xMacLe = rootLeX + (yMac / semispan) * (tipLeX - rootLeX);
  const xMacTe = xMacLe + mac;

  // Structured reference points as { x, y } objects for SVG rendering
  const referencePoints = {
    rootLE: { x: rootLeX, y: 0 },
    rootTE: { x: rootTeX, y: 0 },
    tipLE: { x: tipLeX, y: semispan },
    tipTE: { x: tipTeX, y: semispan },
    portTipLE: { x: tipLeX, y: -semispan },
    portTipTE: { x: tipTeX, y: -semispan },
    rootQC: { x: rootLeX + 0.25 * cr, y: 0 },
    tipQC: { x: tipLeX + 0.25 * ct, y: semispan },
    portTipQC: { x: tipLeX + 0.25 * ct, y: -semispan },
    macLE: { x: xMacLe, y: yMac },
    macTE: { x: xMacTe, y: yMac },
    macQC: { x: xMacLe + 0.25 * mac, y: yMac },
  };

  // Semi-wing polygon outline (Starboard / right wing)
  const semiWingOutline = [
    { x: rootLeX, y: 0 },
    { x: tipLeX, y: semispan },
    { x: tipTeX, y: semispan },
    { x: rootTeX, y: 0 },
  ];

  // Full symmetrical wing polygon outline
  const fullWingOutline = [
    { x: tipLeX, y: -semispan },
    { x: rootLeX, y: 0 },
    { x: tipLeX, y: semispan },
    { x: tipTeX, y: semispan },
    { x: rootTeX, y: 0 },
    { x: tipTeX, y: -semispan },
  ];

  return {
    params: {
      aspectRatio: ar,
      taperRatio: tr,
      twistTipDeg,
      angleOfAttackDeg: aoaDeg,
    },
    metrics: {
      aspectRatio: ar,
      taperRatio: tr,
      rootChord: cr,
      tipChord: ct,
      meanGeometricChord: cGeom,
      wingspan: span,
      semispan,
      planformArea: area,
      mac,
      yMac,
      xMacLe,
      xMacTe,
      oswaldE,
      oswaldEfficiency: oswaldE,
      inducedDragFactor,
      leSweepDeg,
      teSweepDeg,
      qcSweepDeg,
    },
    referencePoints,
    semiWingOutline,
    fullWingOutline,
    coordinates: {
      // Half wing (starboard / right wing, y >= 0)
      rootLe: [rootLeX, 0],
      rootTe: [rootTeX, 0],
      tipLe: [tipLeX, semispan],
      tipTe: [tipTeX, semispan],
      // Port / left wing (y <= 0)
      portTipLe: [tipLeX, -semispan],
      portTipTe: [tipTeX, -semispan],
      // MAC leading and trailing edge points (starboard)
      macLe: [xMacLe, yMac],
      macTe: [xMacTe, yMac],
      macQuarterChord: [xMacLe + 0.25 * mac, yMac],
      // Centerline quarter chord
      rootQuarterChord: [rootLeX + 0.25 * cr, 0],
      tipQuarterChord: [tipLeX + 0.25 * ct, semispan],
      portTipQuarterChord: [tipLeX + 0.25 * ct, -semispan],
    },
  };
}

/**
 * Generates an OpenSCAD / CAD script for 3D lofting of the wing
 */
export function exportWingOpenScad(planform, naca) {
  const { metrics = {}, params = {} } = planform || {};
  const designation = naca?.designation || 'NACA 2412';
  const nacaPoints = naca?.points || naca?.allPoints || [];
  const pointsStr =
    nacaPoints.length > 0
      ? nacaPoints.map((p) => `[${p.x.toFixed(4)},${p.y.toFixed(4)}]`).join(',')
      : '[0,0],[1,0]';

  return `// AeroForge 3D Wing Planform Model
// Airfoil: ${designation}
// AR: ${params.aspectRatio ?? 8}, Taper: ${params.taperRatio ?? 0.6}, Span: ${(metrics.wingspan ?? 8).toFixed(2)}
// Root Chord: ${(metrics.rootChord ?? 1).toFixed(2)}, Tip Chord: ${(metrics.tipChord ?? 0.6).toFixed(2)}, Tip Twist: ${params.twistTipDeg ?? 0}°

module wing_half() {
    hull() {
        // Root Section
        translate([0, 0, 0])
            scale([${(metrics.rootChord ?? 1).toFixed(3)}, ${(metrics.rootChord ?? 1).toFixed(3)}, 1])
            linear_extrude(height = 0.01)
            polygon(points = [${pointsStr}]);

        // Tip Section with Washout Twist
        translate([${(0.25 * ((metrics.rootChord ?? 1) - (metrics.tipChord ?? 0.6))).toFixed(3)}, ${(metrics.semispan ?? 4).toFixed(3)}, 0])
            rotate([0, ${params.twistTipDeg ?? 0}, 0])
            scale([${(metrics.tipChord ?? 0.6).toFixed(3)}, ${(metrics.tipChord ?? 0.6).toFixed(3)}, 1])
            linear_extrude(height = 0.01)
            polygon(points = [${pointsStr}]);
    }
}

// Full Symmetrical Wing
union() {
    wing_half();
    mirror([0, 1, 0]) wing_half();
}
`;
}

/**
 * Computes a standardized wing configuration signature string
 * Note: Angle of attack is NOT included because AoA does not alter the polar curve itself.
 */
export function getWingConfigSignature(params, version = 'champion') {
  if (!params) return '';
  return `m${Number(params.naca_m).toFixed(3)}-p${Number(params.naca_p).toFixed(2)}-t${Number(params.naca_t).toFixed(2)}-AR${Number(params.aspect_ratio).toFixed(1)}-TR${Number(params.taper_ratio).toFixed(2)}-TW${Number(params.twist_tip_deg).toFixed(1)}-V${version}`;
}
