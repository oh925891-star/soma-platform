// These are playback helpers; judgements and metric thresholds stay in the supplied data.
export const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));

export function frameIndexAt(data, time) {
  return clamp(Math.round(time * data.meta.fps), 0, data.frames.length - 1);
}

export function repAt(reps, time) {
  return reps.findLast(rep => time >= rep.startT) || reps[0];
}

export function phaseAt(rep, time) {
  if (time < rep.startT || time >= rep.endT) return null;
  if (time < rep.bottomT - .15) return 'descending';
  return time <= rep.bottomT + .15 ? 'bottom' : 'ascending';
}

export function completedReps(reps, time) {
  return reps.filter(rep => time >= rep.endT).length;
}

export function depthPosition(data, frame) {
  const standingHip = data.frames[0].m.hipY;
  const span = Math.max(1, frame.m.kneeY - standingHip);
  return clamp((frame.m.hipY - standingHip) / span) * .85;
}
