/**
 * AeroForge Aerodynamic API Client
 * Interfaces with the FastAPI ML backend for surrogate model inference,
 * version queries, and polar sweep predictions.
 * Includes physics-based analytical fallbacks if the server is offline.
 */

export const DEFAULT_API_BASE = 'http://127.0.0.1:8000';

/**
 * Calculates a physics-based analytical baseline estimation
 * used as a reliable fallback when the FastAPI ML server is offline.
 * Based on thin airfoil theory + Prandtl lifting-line finite wing theory.
 */
export function calculateAnalyticalBaseline(params) {
  const {
    aspect_ratio = 8.0,
    taper_ratio = 0.6,
    twist_tip_deg = -2.0,
    angle_of_attack = 4.0,
    naca_m = 0.02,
    naca_t = 0.12,
  } = params;

  // Normalize m and t if given as integer digits/percent
  const m = naca_m > 0.15 ? naca_m / 100 : naca_m;
  const t = naca_t > 1.0 ? naca_t / 100 : naca_t;

  // Zero-lift angle of attack estimate: alpha_0l ≈ -115 * m (in degrees)
  const alpha0L_deg = -115 * m;
  // Effective angle of attack accounting for tip twist washout
  const alphaEff_deg = angle_of_attack + 0.5 * twist_tip_deg;
  const alphaEff_rad = ((alphaEff_deg - alpha0L_deg) * Math.PI) / 180;

  // 2D lift curve slope: a0 ≈ 2 * pi * (1 + 0.77 * t)
  const a0 = 2 * Math.PI * (1 + 0.77 * t);

  // Oswald efficiency factor e approximation for tapered wing
  const lambdaDelta = Math.abs(taper_ratio - 0.4);
  const e = Math.max(0.7, Math.min(0.98, 0.95 - 0.05 * lambdaDelta));

  // 3D wing lift curve slope: a = a0 / (1 + a0 / (pi * AR * e))
  const liftSlope3D = a0 / (1 + a0 / (Math.PI * aspect_ratio * e));

  // Lift coefficient CL
  const cl = liftSlope3D * alphaEff_rad;

  // Profile drag coefficient: CD0 ≈ 2 * Cf * (1 + 2t + 60t^4)
  const cf = 0.004; // Turbulent flat plate friction at Re ≈ 3e6
  const cd0 = 2 * cf * (1 + 2 * t + 60 * Math.pow(t, 4));

  // Induced drag coefficient: CDi = CL^2 / (pi * AR * e)
  const cdi = (cl * cl) / (Math.PI * aspect_ratio * e);

  // Total drag coefficient
  const cd = Math.max(0.005, cd0 + cdi);
  const ld = cd > 0 ? Number((cl / cd).toFixed(2)) : 0.0;

  return {
    cl: Number(cl.toFixed(5)),
    cd: Number(cd.toFixed(5)),
    l_over_d: ld,
    model_version: 'v1-analytical (offline fallback)',
    isFallback: true,
  };
}

/**
 * Calculates analytical polar sweep when ML server is offline.
 */
export function calculateAnalyticalSweep(params, sweepConfig = {}) {
  const alphaMin = sweepConfig.alpha_min ?? -4.0;
  const alphaMax = sweepConfig.alpha_max ?? 16.0;
  const alphaStep = sweepConfig.alpha_step ?? 1.0;

  const polar = [];
  let maxLd = -Infinity;
  let optAlpha = alphaMin;
  let maxCl = -Infinity;
  let clMaxAlpha = alphaMin;
  let minCd = Infinity;
  let cdMinAlpha = alphaMin;

  for (let a = alphaMin; a <= alphaMax + 0.001; a += alphaStep) {
    const pt = calculateAnalyticalBaseline({ ...params, angle_of_attack: a });
    const roundedAlpha = Number(a.toFixed(1));
    const ld = pt.l_over_d;

    if (ld > maxLd) {
      maxLd = ld;
      optAlpha = roundedAlpha;
    }
    if (pt.cl > maxCl) {
      maxCl = pt.cl;
      clMaxAlpha = roundedAlpha;
    }
    if (pt.cd < minCd) {
      minCd = pt.cd;
      cdMinAlpha = roundedAlpha;
    }

    polar.push({
      alpha: roundedAlpha,
      cl: pt.cl,
      cd: pt.cd,
      l_over_d: ld,
    });
  }

  return {
    version: 'analytical-fallback',
    polar,
    isFallback: true,
    metrics: {
      max_l_over_d: maxLd,
      optimum_alpha_deg: optAlpha,
      cl_max: maxCl,
      cl_max_alpha_deg: clMaxAlpha,
      cd_min: minCd,
      cd_min_alpha_deg: cdMinAlpha,
      lift_curve_slope_per_deg: 0.082,
      lift_curve_slope_per_rad: 4.7,
      zero_lift_alpha_deg: -2.3,
    },
  };
}

/**
 * Checks server health status
 */
export async function checkApiHealth(apiBase = DEFAULT_API_BASE) {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 1800);

    const res = await fetch(`${apiBase}/health`, {
      method: 'GET',
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!res.ok) return { online: false, error: `HTTP ${res.status}` };
    const data = await res.json();
    return {
      online: true,
      champion_version: data.champion_version,
      versions_count: data.versions_count,
    };
  } catch (err) {
    return { online: false, error: err.message };
  }
}

/**
 * Fetches all registered models and test metrics from the registry
 */
export async function fetchModels(apiBase = DEFAULT_API_BASE) {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2500);

    const res = await fetch(`${apiBase}/models`, {
      method: 'GET',
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    console.warn('Could not fetch models registry:', err.message);
    return [];
  }
}

/**
 * Predicts aerodynamic lift and drag coefficients (CL, CD)
 */
export async function predictAerodynamics(params, options = {}) {
  const apiBase = options.apiBase || DEFAULT_API_BASE;
  const version = options.version || 'champion';

  const payload = {
    aspect_ratio: Number(params.aspect_ratio),
    taper_ratio: Number(params.taper_ratio),
    twist_tip_deg: Number(params.twist_tip_deg),
    angle_of_attack: Number(params.angle_of_attack),
    naca_m: Number(params.naca_m),
    naca_p: Number(params.naca_p),
    naca_t: Number(params.naca_t),
  };

  const startTime = performance.now();

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);

    const response = await fetch(`${apiBase}/predict?version=${encodeURIComponent(version)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      throw new Error(`API returned HTTP ${response.status}: ${response.statusText}`);
    }

    const data = await response.json();
    const latency = Math.round(performance.now() - startTime);

    return {
      cl: Number(data.cl ?? data.C_L),
      cd: Number(data.cd ?? data.C_D),
      l_over_d: data.l_over_d ?? (data.cd > 0 ? Number((data.cl / data.cd).toFixed(2)) : null),
      model_version: data.version || version,
      latencyMs: latency,
      isFallback: false,
    };
  } catch (err) {
    const fallback = calculateAnalyticalBaseline(payload);
    return {
      ...fallback,
      latencyMs: Math.round(performance.now() - startTime),
      offlineNotice: `FastAPI server (${apiBase}) offline or unreachable (${err.message}). Displaying theoretical aerodynamic baseline.`,
    };
  }
}

/**
 * Executes a full aerodynamic polar sweep across an angle of attack range
 */
export async function predictPolarSweep(params, sweepConfig = {}, options = {}) {
  const apiBase = options.apiBase || DEFAULT_API_BASE;
  const version = options.version || 'champion';

  const payload = {
    aspect_ratio: Number(params.aspect_ratio),
    taper_ratio: Number(params.taper_ratio),
    twist_tip_deg: Number(params.twist_tip_deg),
    naca_m: Number(params.naca_m),
    naca_p: Number(params.naca_p),
    naca_t: Number(params.naca_t),
    alpha_min: sweepConfig.alpha_min ?? -4.0,
    alpha_max: sweepConfig.alpha_max ?? 16.0,
    alpha_step: sweepConfig.alpha_step ?? 1.0,
  };

  const startTime = performance.now();

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);

    const response = await fetch(`${apiBase}/predict/sweep?version=${encodeURIComponent(version)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    const data = await response.json();
    const latency = Math.round(performance.now() - startTime);

    return {
      ...data,
      latencyMs: latency,
      isFallback: false,
    };
  } catch (err) {
    const fallback = calculateAnalyticalSweep(payload, sweepConfig);
    return {
      ...fallback,
      latencyMs: Math.round(performance.now() - startTime),
      offlineNotice: `Polar sweep computed via analytical aerodynamic theory (${err.message}).`,
    };
  }
}
