export const bones = [[11,12],[11,23],[12,24],[23,24],[11,13],[13,15],[12,14],[14,16],[23,25],[25,27],[27,29],[29,31],[24,26],[26,28],[28,30],[30,32]];

// Display coordinates only; the engine always receives the original frame.
// mirror: 웹캠·영상은 거울처럼(좌우 반전) 보여 주고, 휴대폰은 반전하지 않는다.
export function displayFrame(frame, width, height, side = 'L', mirror = true) {
  if (!frame) return null;
  const X = x => (mirror ? 1 - x : x) * width;
  const kpts = frame.lm.map(p => [X(p.x), p.y * height, p.v]);
  const hip = kpts[side === 'R' ? 24 : 23], knee = kpts[side === 'R' ? 26 : 25];
  return { kpts, bones,
    contour: (frame.contour || []).map(polygon => polygon.map(([x,y]) => [X(x), y * height])),
    m: { hipX: hip[0], hipY: hip[1], kneeY: knee[1], depth: knee[1] - hip[1] } };
}

export function bottomSample(current, frame, angle) {
  return Number.isFinite(angle) && (!current || angle < current.angle) ? { frame, angle } : current;
}
