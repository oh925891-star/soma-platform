// Baseline structure reference: https://github.com/SebAustin/pose-reps/blob/main/src/exercises/squat-depth.ts
import { median } from '../geometry.js';

// Keep the first verified short baseline in reserve if movement interrupts the full standing window.
export function createStandingCalibration({ durationMs = 1000, minFrames = 4, maxRange = 8 } = {}) {
  let samples = [], fallback = null, value = null;
  function clear() { samples = []; fallback = null; }
  function snapshot() {
    const result = { ...samples.at(-1) };
    for (const key of Object.keys(result)) {
      if (key !== 't' && typeof result[key] === 'number') result[key] = median(samples.map(s => s[key]));
    }
    return result;
  }
  return {
    update(sample, t) {
      if (value) return value;
      if (!sample || sample.visible === false || !Number.isFinite(sample.restSignal)) { clear(); return null; }
      const moving = !sample.standing || samples.some(s => Math.abs(s.restSignal - sample.restSignal) > maxRange);
      if (moving) {
        value = fallback;
        clear();
        if (value || !sample.standing) return value;
      }
      samples.push({ ...sample, t });
      if (samples.length < minFrames) return null;
      const elapsed = t - samples[0].t;
      if (elapsed >= durationMs) value = snapshot();
      else if (!fallback && elapsed >= 200) fallback = snapshot();
      return value;
    },
    get: () => value,
    reset() { clear(); value = null; },
  };
}

/**
 * Slowly re-learns a few baseline numbers (e.g. hip height) while the person stands still between reps, so a small
 * step or camera shift does not leave the signal permanently above its rest threshold. The original calibration object
 * is never modified; update() returns a copy with the drifted keys. `idle` must be false during a rep.
 */
export function createDriftingBaseline({ keys, tauMs = 2000, when = () => true, maxDtMs = 250 }) {
  let source = null, value = null, lastT = null;
  return {
    update(cal, sample, t, idle) {
      if (!cal) { source = null; value = null; lastT = null; return cal; }
      if (cal !== source) { source = cal; value = Object.fromEntries(keys.map(key => [key, cal[key]])); lastT = t; }
      const dt = Math.min(maxDtMs, Math.max(0, t - lastT));
      lastT = t;
      if (idle && sample && dt > 0 && when(sample, cal)) {
        const alpha = 1 - Math.exp(-dt / tauMs);
        for (const key of keys) {
          if (Number.isFinite(sample[key]) && Number.isFinite(value[key])) value[key] += alpha * (sample[key] - value[key]);
        }
      }
      return { ...cal, ...value };
    },
    reset() { source = null; value = null; lastT = null; },
  };
}
