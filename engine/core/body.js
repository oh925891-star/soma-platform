import { angle3D, angle2D, angleFromVertical3D, toImagePlane, dist2D } from '../geometry.js';
import { jointsVisible } from './confidence.js';

export const SIDES = { L: [11, 23, 25, 27], R: [12, 24, 26, 28] };
export function nearSide(frame) {
  const visibility = ids => ids.reduce((sum, i) => sum + (frame?.lm?.[i]?.v || 0), 0);
  return visibility(SIDES.L) >= visibility(SIDES.R) ? 'L' : 'R';
}
export function body(frame, threshold = .5) {
  const visible = ids => jointsVisible(frame, ids, threshold);
  const world = ids => visible(ids) && ids.every(i => {
    const p = frame?.wl?.[i];
    return p && [p.x, p.y, p.z].every(Number.isFinite);
  });
  const image = i => toImagePlane(frame.lm[i], frame.aspect);
  const midpoint = (a, b) => ({ x: (image(a).x + image(b).x) / 2, y: (image(a).y + image(b).y) / 2 });
  return {
    visible, image, midpoint,
    angle: (a, b, c) => world([a, b, c]) ? angle3D(frame.wl[a], frame.wl[b], frame.wl[c]) : null,
    imageAngle: (a, b, c) => visible([a, b, c]) ? angle2D(image(a), image(b), image(c)) : null,
    lean: (a, b) => world([a, b]) ? angleFromVertical3D(frame.wl[a], frame.wl[b]) : null,
    width: (a, b) => visible([a, b]) ? Math.abs(image(a).x - image(b).x) : null,
    distance: (a, b) => visible([a, b]) ? dist2D(image(a), image(b)) : null,
  };
}
