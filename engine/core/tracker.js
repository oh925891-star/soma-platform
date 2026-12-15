// Config-driven structure reference: https://github.com/leonardo-carnevalli/pose-rep-counter/blob/main/src/lib/exercises/catalog.ts
import { createRepMachine } from './rep-machine.js';
import { createStandingCalibration, createDriftingBaseline } from './calibration.js';
import { createViewEstimator, holdEvaluation, allowChecks, VIEW_UNAVAILABLE } from './confidence.js';

/**
 * Short-loss rule. While the person cannot be measured (no pose, or the joints the exercise needs are hidden) the standing
 * baseline, locked view and drift are kept. Only the rep in progress is cancelled (the rep machine drops it after lostAbortMs).
 * When the gap exceeds this, the person has probably left or the camera moved: the baseline, view and drift are dropped and
 * re-taken from the next standing pose. Reps already counted are never removed. exercise.lossKeepMs overrides it.
 * 30 s, measured: on the RepCount-A replay (squat 76 + jumping jack 54 videos) a 3 s limit lowered squat within-1 counts 54 -> 52
 * (mean error 1.67 -> 1.92) because legs stay hidden for 8-15 s in some clips while the person keeps exercising; 15 s still lost one
 * jumping-jack rep and one yaw-45 squat video, 30 s reproduces the no-reset results on every set tried
 * (test-videos/results/repcount-train/loss-keep-sweep.json). Shorten it only with new evidence.
 */
export const LOSS_KEEP_MS = 30000;

/**
 * Multi-angle tracker. Reps are counted from every camera angle; the camera view only decides which mistakes may be judged.
 *   - The view (front/side/diagonal) is estimated from a 1-second majority of per-frame views and locked when the standing
 *     baseline is taken. It can still be refined until the first rep starts; after that it stays fixed for the set.
 *   - exercise.resolve(sampleOrCal, view) (optional) maps view-specific measurements onto the canonical keys the signal uses.
 *   - exercise.evaluate(samples, cal, cycle) sees cal.view and must only raise faults the view allows (see allowChecks).
 *   - A frame is held only when the joints the exercise needs are not visible; a wrong view never holds a frame.
 */
export function createTracker(exercise) {
  const machine = (exercise.createMachine ?? createRepMachine)(exercise.phase);
  const baseline = exercise.createCalibration?.() ?? createStandingCalibration(exercise.calibration);
  const estimator = createViewEstimator({ windowMs: exercise.viewWindowMs ?? 1000 });
  const drift = exercise.drift ? createDriftingBaseline(exercise.drift) : null;
  const resolve = (value, view) => ({ ...(exercise.resolve ? exercise.resolve(value, view) : value) });
  const lossKeepMs = exercise.lossKeepMs ?? LOSS_KEEP_MS;
  let reps = [], side = null, lastT = null, lastSeenT = null, locked = null, resolved = null, resolvedFrom = null, started = false;
  const clearView = () => { locked = null; resolved = null; resolvedFrom = null; started = false; };
  // Drops everything learned about the person (not the reps already counted).
  const forget = () => { baseline.reset(); machine.reset(); estimator.reset(); drift?.reset(); clearView(); side = null; };
  function updateSample(sample, t) {
    if (!Number.isFinite(t)) throw new TypeError('timestampMs must be finite');
    const previous = { phase: machine.getPhase(), completedRep: null, discarded: null,
      liveMetrics: sample, calibration: resolved || baseline.get(), held: false, reason: '', view: locked };
    if (lastT != null && t <= lastT) return previous;
    lastT = t;
    const usable = !!sample && sample.visible !== false;
    if (baseline.get() && lastSeenT != null && t - lastSeenT > lossKeepMs) forget();
    if (usable) lastSeenT = t;
    const raw = baseline.update(sample, t);
    if (!raw) { drift?.reset(); clearView(); return { ...previous, calibration: null, phase: 'CALIBRATING', view: null, reason: sample?.reason || '잠깐 똑바로 서 주세요', held: sample?.visible === false }; }
    // View lock: taken when the baseline is, refined while idle until the first completed rep, then fixed for the set.
    if (!started && !machine.getActive()) {
      const view = estimator.stable() || locked || exercise.view;
      if (view !== locked || raw !== resolvedFrom) { locked = view; resolvedFrom = raw; resolved = { ...resolve(raw, view), view }; }
    }
    // Arm from the observed standing window when its baseline is committed on the first moving frame.
    if (!previous.calibration && raw.t < t) {
      machine.update({ ...resolved, signal: exercise.signal(resolved, resolved) }, raw.t, resolved);
    }
    let cal = resolved;
    const current = sample ? resolve(sample, locked) : null;
    if (drift) cal = drift.update(cal, current, t, !machine.getActive());
    const measured = current ? { ...current, signal: exercise.signal(current, cal) } : null;
    const state = machine.update(measured, t, cal);
    let completedRep = null;
    if (state.completed) {
      const cycle = state.completed;
      const rejection = exercise.accept?.(cycle, cal);
      if (rejection) state.discarded = { reason: rejection };
      else {
        let evaluation = exercise.evaluate(cycle.samples, cal, cycle);
        if (cycle.held && !evaluation.held) evaluation = holdEvaluation(evaluation);
        completedRep = { index: reps.length + 1, exercise: exercise.id, view: locked.toUpperCase(),
          side: cal.side, tStart: cycle.tStart, tEnd: cycle.tEnd, durationMs: cycle.durationMs,
          held: false, ...evaluation.metrics, ...evaluation };
        reps.push(completedRep);
        started = true;
      }
    }
    return { phase: state.phase, completedRep, discarded: state.discarded, liveMetrics: measured,
      calibration: cal, held: state.held, reason: state.held ? '잘 안 보여요' : sample?.reason || '', view: locked };
  }
  return {
    update(frame, t) {
      if (!frame) return updateSample({ signal: null, restSignal: null, visible: false, reason: '잘 안 보여요' }, t);
      estimator.update(frame, t);
      const sample = exercise.measure(frame, side, locked || estimator.stable() || exercise.view);
      if (sample) {
        if (sample.visible !== false && side == null) side = sample.side;
        else if (!baseline.get() && sample.visible === false) side = null;
      }
      return updateSample(sample, t);
    },
    updateSample,
    getReps: () => reps.slice(), getPhase: machine.getPhase, getView: () => locked,
    abortRep: machine.abortRep,
    /** Drops the baseline/view/drift so the next standing pose is taken as the new reference. Reps already counted stay. */
    recalibrate() { forget(); lastSeenT = null; },
    resetSet() { reps = []; side = null; lastT = null; lastSeenT = null; baseline.reset(); machine.reset(); estimator.reset(); drift?.reset(); clearView(); },
    config: exercise,
  };
}

export function evaluationFromChecks(checks) {
  const faults = Object.keys(checks).filter(id => checks[id].state === 'fault');
  return { checks, faults, score: Math.max(0, 100 - faults.length * 20) };
}

/**
 * Final evaluation for the locked view: checks the view does not allow become 'off'; a view that allows none holds the rep
 * (counted, but neither praised nor accused). exercise.checksByView = { side: [ids], front: [ids], diagonal: [ids] }.
 */
export function evaluateForView(exercise, view, checks, metrics) {
  const allowed = exercise.checksByView?.[view] ?? null;
  const evaluation = { ...evaluationFromChecks(allowChecks(checks, allowed)), metrics };
  return allowed && !allowed.length ? holdEvaluation(evaluation, VIEW_UNAVAILABLE) : evaluation;
}

export const verdict = (value, fault) => Number.isFinite(value)
  ? { state: fault(value) ? 'fault' : 'ok', value }
  : { state: 'skipped', reason: '잘 안 보여요' };
