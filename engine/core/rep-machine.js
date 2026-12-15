// Structure reference: https://github.com/SebAustin/pose-reps/blob/main/src/hysteresis.ts (independent implementation).
/** One increasing effort signal; timestamps are media milliseconds, never wall time. */
export function createRepMachine({ enter = 1, exit = 0, minAmplitude = 1, minRepMs = 600,
  lostAbortMs = 1000, maxRepMs = 15000, rise = .2, dwellMs = 120, onset = exit } = {}) {
  if (!(enter > exit) || !(minAmplitude > 0) || minRepMs < 0 || lostAbortMs <= 0 || maxRepMs <= minRepMs) {
    throw new RangeError('Invalid repetition thresholds');
  }
  let phase = 'STANDING', rep = null, pre = [], armed = false, lastT = null, lastValidT = null;
  const abortRep = () => { phase = 'STANDING'; rep = null; pre = []; armed = false; };
  const reset = () => { abortRep(); lastT = null; lastValidT = null; };
  function update(sample, t) {
    if (!Number.isFinite(t)) throw new TypeError('timestampMs must be finite');
    const out = { phase, completed: null, discarded: null, held: !!rep?.held };
    if (lastT != null && t <= lastT) return out;
    lastT = t;
    if (rep && (t - lastValidT >= lostAbortMs || t - rep.tStart > maxRepMs)) {
      out.discarded = { reason: t - lastValidT >= lostAbortMs ? 'signal_lost' : 'too_long' };
      abortRep();
    }
    const valid = sample && Number.isFinite(sample.signal);
    if (!valid) {
      if (rep) rep.held = true;
      else { pre = []; armed = false; }
      return { ...out, phase, held: !!rep?.held };
    }
    lastValidT = t;
    const s = { ...sample, t };
    if (!rep) {
      if (s.signal <= exit) { armed = true; pre = [s]; }
      else if (armed) {
        pre.push(s);
        if (pre.length > 120) pre.shift();
        if (s.signal >= enter) {
          let start = pre.length - 1;
          while (start > 0 && pre[start].signal > onset) start--;
          const samples = pre.slice(start);
          rep = { samples, tStart: samples[0].t, peak: s.signal, peakT: t,
            held: samples.some(p => p.visible === false), lastImprove: t };
          phase = 'DESCENDING';
        }
      }
    } else {
      rep.samples.push(s);
      rep.held ||= s.visible === false;
      if (s.signal > rep.peak) {
        if (s.signal - rep.peak > .01) rep.lastImprove = t;
        rep.peak = s.signal; rep.peakT = t;
      }
      phase = rep.peak - s.signal > rise ? 'ASCENDING' : t - rep.lastImprove >= dwellMs ? 'BOTTOM' : 'DESCENDING';
      if (s.signal <= exit) {
        const durationMs = t - rep.tStart;
        if (durationMs < minRepMs) out.discarded = { reason: 'too_short', durationMs };
        else if (rep.peak - exit < minAmplitude) out.discarded = { reason: 'too_small' };
        else out.completed = { ...rep, tEnd: t, durationMs };
        abortRep(); armed = true; pre = [s];
      }
    }
    return { ...out, phase, held: !!(out.completed?.held || rep?.held) };
  }
  return { update, abortRep, reset, getPhase: () => phase, getActive: () => rep };
}
