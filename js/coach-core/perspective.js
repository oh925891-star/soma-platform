// perspective.js — 휴대폰이 앞뒤(pitch)·좌우(roll)로 기운 만큼 화면과 관절 좌표(lm·wl)를 바로잡는 순수 함수 모음(DOM 없음).
// 카메라가 제자리에서 돌기만 했다면 깊이와 상관없이 회전 호모그래피 하나로 되돌릴 수 있다: H = K · Rᵀ · K⁻¹.
//   좌표: 그림 가운데가 (0,0), x 오른쪽, y 아래, 단위 px. K = diag(f, f, 1) (주점은 가운데).
//   카메라 좌표: X 오른쪽, Y 아래, Z 앞. 수평으로 세운 카메라에서 본 점 P 를 기운 카메라가 보면 P_c = R·P.
//   약속(phone-protocol.js): pitch + = 카메라가 위를 봄, roll + = 휴대폰이 시계 반대 방향으로 기욺(그림은 시계 방향으로 돌아 보임).
//   R = Rz(roll) · Rx(pitch).  Rx: 위를 봄(+) 일 때 Y 쪽 성분이 Z 로 섞인다. Rz: 그림 평면 회전.
//   보정 = 먼저 그림 평면 회전을 되돌리고(Rzᵀ) 그다음 위아래 기울임을 되돌린다(Rxᵀ).
//   2D 랜드마크(lm)는 H = K·Rᵀ·K⁻¹, 3D 월드 랜드마크(wl)는 직교 회전 Rᵀ 를 적용한다.
const RAD = Math.PI / 180;

export const PITCH_CLAMP = 35;   // 도. 이보다 많이 기울어도 이만큼만 보정한다
export const ROLL_CLAMP = 45;
export const DEAD_BAND = 2;      // 도. 이 안은 보정하지 않는다(연속이 되게 이만큼 뺀다)
export const SMOOTH_MS = 500;    // 센서 값을 이 시간 상수로 부드럽게

export const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const mul = (a, b) => {
  const r = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) r[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
  return r;
};
const transpose = m => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];

/** 수평 카메라 좌표 → 기운 카메라 좌표 회전 행렬(3x3, 행 우선) */
export function tiltRotation(pitchDeg, rollDeg) {
  const p = pitchDeg * RAD, r = rollDeg * RAD, cp = Math.cos(p), sp = Math.sin(p), cr = Math.cos(r), sr = Math.sin(r);
  const rx = [1, 0, 0, 0, cp, sp, 0, -sp, cp];
  const rz = [cr, -sr, 0, sr, cr, 0, 0, 0, 1];
  return mul(rz, rx);
}

/** 기운 카메라가 찍은 그림(가운데 원점 px) → 수평 카메라가 찍었을 그림. 3x3 행 우선 9개 */
export function homography({ f, pitchDeg = 0, rollDeg = 0 }) {
  const Rt = transpose(tiltRotation(pitchDeg, rollDeg));
  const K = [f, 0, 0, 0, f, 0, 0, 0, 1], Ki = [1 / f, 0, 0, 0, 1 / f, 0, 0, 0, 1];
  return mul(K, mul(Rt, Ki));
}

export function applyH(H, x, y) {
  const w = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
}

const inside = (poly, [x, y]) => {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
    const c = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    if (Math.abs(c) < 1e-9) continue;
    if (!sign) sign = Math.sign(c); else if (Math.sign(c) !== sign) return false;
  }
  return true;
};

export const MAX_SHIFT = 0.2;
export const MAX_ZOOM = 1.6; // 모서리를 다 채우려 이보다 더 확대하지는 않는다(모자라면 모서리가 조금 비어 보인다)

/**
 * 보정한 그림 안에 원래 크기의 상자(width x height)를 s 배로 줄여 빈틈없이 넣을 수 있는 가장 큰 s 와 그 위치(가운데 cx, cy)를 찾는다.
 * 위로 기울인 사진은 사다리꼴이 되어 가운데가 한쪽으로 쏠리므로 위치도 같이 옮긴다. 반환 k = 1/s (>=1, MAX_ZOOM 까지), 화면에는 (이동 -c 뒤 k 배)를 쓴다.
 */
export function coverFit(H, width, height) {
  const hw = width / 2, hh = height / 2, corners = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
  const quad = corners.map(([x, y]) => applyH(H, x, y));
  const xs = quad.map(q => q[0]), ys = quad.map(q => q[1]);
  // 상자 가운데를 너무 멀리 옮기면 사람이 있는 곳이 아닌 가장자리를 보여 주게 된다. 가운데에서 상자 크기의 MAX_SHIFT 배까지만 옮긴다.
  const x0 = Math.max(Math.min(...xs), -MAX_SHIFT * width), x1 = Math.min(Math.max(...xs), MAX_SHIFT * width);
  const y0 = Math.max(Math.min(...ys), -MAX_SHIFT * height), y1 = Math.min(Math.max(...ys), MAX_SHIFT * height);
  const N = 24;
  const place = s => { // s 배 상자가 들어가는 가운데 중 원점에 가장 가까운 것
    let best = null, bd = Infinity;
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
      const cx = x0 + (x1 - x0) * i / N, cy = y0 + (y1 - y0) * j / N, d = cx * cx + cy * cy;
      if (d < bd && corners.every(([x, y]) => inside(quad, [cx + x * s, cy + y * s]))) { best = [cx, cy]; bd = d; }
    }
    return best;
  };
  if (inside(quad, [0, 0]) && corners.every(([x, y]) => inside(quad, [x, y]))) return { k: 1, cx: 0, cy: 0 };
  let lo = 0.25, hi = 1, at = place(lo);
  if (!at) return { k: MAX_ZOOM, cx: 0, cy: 0 };
  for (let i = 0; i < 20; i++) { const mid = (lo + hi) / 2, p = place(mid); if (p) { lo = mid; at = p; } else hi = mid; }
  return { k: Math.min(1 / lo, MAX_ZOOM), cx: at[0], cy: at[1] };
}

/** M = 확대(k)·이동(-c)·H 를 CSS matrix3d(...) 문자열로. transform-origin 은 가운데(50% 50%) 여야 한다. */
export function toMatrix3d(H, fit = { k: 1, cx: 0, cy: 0 }) {
  const { k, cx, cy } = fit;
  const r0 = [0, 1, 2].map(j => k * (H[j] - cx * H[6 + j])), r1 = [0, 1, 2].map(j => k * (H[3 + j] - cy * H[6 + j]));
  const [a, b, c] = r0, [d, e, f] = r1, [g, h, i] = [H[6], H[7], H[8]];
  const n = v => +v.toFixed(7);
  return `matrix3d(${[a, d, 0, g, b, e, 0, h, 0, 0, 1, 0, c, f, 0, i].map(n).join(',')})`;
}

/** 한 번에: 상자 크기·초점거리·각도 → { css, k, H }. 각도가 둘 다 0 이면 css 는 ''(변환 없음). */
export function perspectiveCss({ width, height, f, pitchDeg, rollDeg }) {
  if (!pitchDeg && !rollDeg) return { css: '', k: 1, H: IDENTITY };
  const H = homography({ f, pitchDeg, rollDeg });
  const fit = coverFit(H, width, height);
  return { css: toMatrix3d(H, fit), k: fit.k, fit, H };
}

const clamp = (v, lim) => Math.max(-lim, Math.min(lim, v));
const dead = v => (Math.abs(v) <= DEAD_BAND ? 0 : v - Math.sign(v) * DEAD_BAND);

/** 센서 값을 부드럽게 만들고 데드밴드·한계를 적용한다. update(tMs, pitch, roll) → { pitch, roll } */
export class AngleFilter {
  constructor(tauMs = SMOOTH_MS) { this.tau = tauMs; this.t = null; this.pitch = 0; this.roll = 0; }
  update(tMs, pitch, roll) {
    const p = clamp(dead(Number.isFinite(pitch) ? pitch : 0), PITCH_CLAMP), r = clamp(dead(Number.isFinite(roll) ? roll : 0), ROLL_CLAMP);
    if (this.t === null) { this.pitch = p; this.roll = r; }
    else {
      const a = 1 - Math.exp(-Math.max(0, tMs - this.t) / this.tau);
      this.pitch += (p - this.pitch) * a; this.roll += (r - this.roll) * a;
    }
    this.t = tMs;
    return { pitch: this.pitch, roll: this.roll };
  }
  reset() { this.t = null; this.pitch = 0; this.roll = 0; }
}

/** 화면 표시용 드라이버: 매 프레임 update() 를 부르면 센서 값을 부드럽게 해서 CSS transform 문자열('' = 변환 없음)을 돌려준다. */
export class PerspectiveDriver {
  constructor() { this.filter = new AngleFilter(); this.key = ''; this.css = ''; }
  reset() { this.filter.reset(); this.key = ''; this.css = ''; }
  update({ now, pitch, roll, width, height, f }) {
    const a = this.filter.update(now, pitch, roll);
    const key = [Math.round(a.pitch * 20), Math.round(a.roll * 20), Math.round(width), Math.round(height), Math.round(f)].join('|');
    if (key !== this.key) {
      this.key = key;
      this.css = perspectiveCss({ width, height, f, pitchDeg: Math.round(a.pitch * 20) / 20, rollDeg: Math.round(a.roll * 20) / 20 }).css;
    }
    return this.css;
  }
}

/**
 * 관절 좌표(frame.lm, frame.wl)에 회전 보정을 적용해 수평 카메라 기준으로 되돌린다.
 * pitchDeg/rollDeg 는 이미 필터링된 값 또는 원시 센서값(범위 PITCH_CLAMP/ROLL_CLAMP 로 제한).
 * 2D lm 은 H = K·Rᵀ·K⁻¹, 3D wl 은 Rᵀ(직교 회전, 뼈 길이 보존·초점거리 오차 무관)를 적용한다.
 */
export function rectifyFrame(frame, { pitchDeg = 0, rollDeg = 0, f, width, height }) {
  if (!frame || !frame.lm || !Number.isFinite(f) || f <= 0 || !width || !height) return frame;
  const p = clamp(Number.isFinite(pitchDeg) ? pitchDeg : 0, PITCH_CLAMP);
  const r = clamp(Number.isFinite(rollDeg) ? rollDeg : 0, ROLL_CLAMP);
  if (Math.abs(p) < 1e-4 && Math.abs(r) < 1e-4) return frame;
  const Rt = transpose(tiltRotation(p, r));
  const H = homography({ f, pitchDeg: p, rollDeg: r });
  const lm = frame.lm.map(pt => {
    if (!pt) return pt;
    const px = (pt.x - 0.5) * width, py = (pt.y - 0.5) * height;
    const w = H[6] * px + H[7] * py + H[8];
    if (!Number.isFinite(w) || w <= 1e-4) return pt;
    const ux = (H[0] * px + H[1] * py + H[2]) / w;
    const uy = (H[3] * px + H[4] * py + H[5]) / w;
    if (!Number.isFinite(ux) || !Number.isFinite(uy)) return pt;
    return { ...pt, x: ux / width + 0.5, y: uy / height + 0.5 };
  });
  const wl = frame.wl ? frame.wl.map(pt => {
    if (!pt) return pt;
    return {
      ...pt,
      x: Rt[0] * pt.x + Rt[1] * pt.y + Rt[2] * pt.z,
      y: Rt[3] * pt.x + Rt[4] * pt.y + Rt[5] * pt.z,
      z: Rt[6] * pt.x + Rt[7] * pt.y + Rt[8] * pt.z,
    };
  }) : frame.wl;
  return { ...frame, lm, wl };
}
