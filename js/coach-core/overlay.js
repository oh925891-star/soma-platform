import { clamp, frameIndexAt, repAt, phaseAt } from './session.mjs';
import { getExercise } from '../../engine/exercises/index.js';

const WHITE = 0xfbf7f8, BLUE = 0x8eb5ff, RED = 0xe5484d;

const MP_BODY = {
  nose: 0, lEar: 7, rEar: 8,
  lSh: 11, rSh: 12, lElb: 13, rElb: 14, lWri: 15, rWri: 16,
  lHip: 23, rHip: 24, lKne: 25, rKne: 26, lAnk: 27, rAnk: 28, lToe: 31, rToe: 32,
};
const COCO_BODY = {
  nose: 0, lEar: 3, rEar: 4,
  lSh: 5, rSh: 6, lElb: 7, rElb: 8, lWri: 9, rWri: 10,
  lHip: 11, rHip: 12, lKne: 13, rKne: 14, lAnk: 15, rAnk: 16, lToe: 17, rToe: 20,
};

function circlePoly(cx, cy, r, steps = 16) {
  const pts = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

// 마스크가 없을 때 랜드마크 체인을 둥근 끝·부드러운 관절의 닫힌 캡슐 다각형으로 만든다.
function chainPoly(rawPts, rawRadii) {
  const pts = [], rads = [];
  for (let i = 0; i < rawPts.length; i++) {
    const p = rawPts[i];
    if (!pts.length || Math.hypot(p[0] - pts[pts.length - 1][0], p[1] - pts[pts.length - 1][1]) > 1e-2) {
      pts.push(p); rads.push(rawRadii[i]);
    }
  }
  if (!pts.length) return null;
  if (pts.length === 1) return circlePoly(pts[0][0], pts[0][1], rads[0]);
  const dirs = [], norms = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const d = unit([pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]]);
    dirs.push(d); norms.push([-d[1], d[0]]);
  }
  const left = [[pts[0][0] + norms[0][0] * rads[0], pts[0][1] + norms[0][1] * rads[0]]];
  const right = [[pts[0][0] - norms[0][0] * rads[0], pts[0][1] - norms[0][1] * rads[0]]];
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i], r = rads[i], n0 = norms[i - 1], n1 = norms[i], d0 = dirs[i - 1], d1 = dirs[i];
    const cross = d0[0] * d1[1] - d0[1] * d1[0];
    const bisLen = Math.hypot(n0[0] + n1[0], n0[1] + n1[1]);
    const bis = bisLen > 1e-3 ? [(n0[0] + n1[0]) / bisLen, (n0[1] + n1[1]) / bisLen] : n0;
    const dot = Math.max(.65, n0[0] * bis[0] + n0[1] * bis[1]);
    const miter = Math.min(r * 1.4, r / dot);
    if (cross < -0.05) left.push([p[0] + n0[0] * r, p[1] + n0[1] * r], [p[0] + bis[0] * r, p[1] + bis[1] * r], [p[0] + n1[0] * r, p[1] + n1[1] * r]);
    else left.push([p[0] + bis[0] * miter, p[1] + bis[1] * miter]);
    if (cross > 0.05) right.push([p[0] - n0[0] * r, p[1] - n0[1] * r], [p[0] - bis[0] * r, p[1] - bis[1] * r], [p[0] - n1[0] * r, p[1] - n1[1] * r]);
    else right.push([p[0] - bis[0] * miter, p[1] - bis[1] * miter]);
  }
  const last = pts.length - 1, nEnd = norms[last - 1], dEnd = dirs[last - 1];
  left.push([pts[last][0] + nEnd[0] * rads[last], pts[last][1] + nEnd[1] * rads[last]]);
  right.push([pts[last][0] - nEnd[0] * rads[last], pts[last][1] - nEnd[1] * rads[last]]);
  const out = [...left], capSteps = 5;
  for (let s = 1; s < capSteps; s++) {
    const a = (s / capSteps) * Math.PI, c = Math.cos(a), sn = Math.sin(a);
    out.push([pts[last][0] + (nEnd[0] * c + dEnd[0] * sn) * rads[last], pts[last][1] + (nEnd[1] * c + dEnd[1] * sn) * rads[last]]);
  }
  for (let i = right.length - 1; i >= 0; i--) out.push(right[i]);
  for (let s = 1; s < capSteps; s++) {
    const a = (s / capSteps) * Math.PI, c = Math.cos(a), sn = Math.sin(a);
    out.push([pts[0][0] + (-norms[0][0] * c - dirs[0][0] * sn) * rads[0], pts[0][1] + (-norms[0][1] * c - dirs[0][1] * sn) * rads[0]]);
  }
  return out;
}

function roundedQuad(corners, pad) {
  const v = [...corners];
  let area = 0;
  for (let i = 0; i < v.length; i++) {
    const a = v[i], b = v[(i + 1) % v.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  if (area < 0) v.reverse();
  const normals = v.map((a, i) => {
    const b = v[(i + 1) % v.length], d = unit([b[0] - a[0], b[1] - a[1]]);
    return [d[1], -d[0]];
  });
  const out = [];
  for (let i = 0; i < v.length; i++) {
    const n0 = normals[(i + v.length - 1) % v.length], n1 = normals[i], p = v[i];
    const bis = unit([n0[0] + n1[0], n0[1] + n1[1]]);
    out.push([p[0] + n0[0] * pad, p[1] + n0[1] * pad], [p[0] + bis[0] * pad, p[1] + bis[1] * pad], [p[0] + n1[0] * pad, p[1] + n1[1] * pad]);
  }
  return out;
}

function landmarkPolygons(frame) {
  const k = frame?.kpts;
  if (!k?.length) return [];
  const B = frame.bones ? MP_BODY : COCO_BODY;
  const ok = i => { const p = k[i]; return p && Number.isFinite(p[0]) && Number.isFinite(p[1]) && p[2] > .3; };
  const pt = i => [k[i][0], k[i][1]];
  const avg = ids => {
    const vis = ids.filter(ok).map(pt);
    if (!vis.length) return null;
    return [vis.reduce((s, p) => s + p[0], 0) / vis.length, vis.reduce((s, p) => s + p[1], 0) / vis.length];
  };
  const shMid = avg([B.lSh, B.rSh]), hipMid = avg([B.lHip, B.rHip]);
  let u = shMid && hipMid ? Math.hypot(shMid[0] - hipMid[0], shMid[1] - hipMid[1]) : 0;
  if (!(u > 4)) {
    const leg = ok(B.lHip) && ok(B.lKne) ? Math.hypot(k[B.lHip][0] - k[B.lKne][0], k[B.lHip][1] - k[B.lKne][1])
      : ok(B.rHip) && ok(B.rKne) ? Math.hypot(k[B.rHip][0] - k[B.rKne][0], k[B.rHip][1] - k[B.rKne][1]) : 0;
    u = leg * 1.15;
  }
  if (!(u > 4)) return [];
  const polys = [];
  const addChain = (ids, radii) => {
    const pts = [], rs = [];
    for (let i = 0; i < ids.length; i++) if (ok(ids[i])) { pts.push(pt(ids[i])); rs.push(radii[i] * u); }
    if (pts.length >= 2) { const p = chainPoly(pts, rs); if (p) polys.push(p); }
  };
  // 몸통: 정면/45도는 4점 둥근 사각형, 옆모습은 어깨-골반 캡슐
  if ([B.lSh, B.rSh, B.lHip, B.rHip].every(ok) && Math.hypot(k[B.lSh][0] - k[B.rSh][0], k[B.lSh][1] - k[B.rSh][1]) > u * .28) {
    polys.push(roundedQuad([pt(B.lSh), pt(B.rSh), pt(B.rHip), pt(B.lHip)], u * .14));
  } else if (shMid && hipMid) {
    const p = chainPoly([shMid, hipMid], [u * .19, u * .21]);
    if (p) polys.push(p);
  }
  // 머리·목
  const headCenter = avg([B.lEar, B.rEar]) || (ok(B.nose) ? pt(B.nose) : null);
  if (headCenter) {
    let cx = headCenter[0], cy = headCenter[1];
    if (shMid) {
      const up = unit([cx - shMid[0], cy - shMid[1]]);
      cx += up[0] * u * .05; cy += up[1] * u * .05;
      const neck = chainPoly([shMid, [cx, cy]], [u * .105, u * .09]);
      if (neck) polys.push(neck);
    }
    polys.push(circlePoly(cx, cy, u * .185));
  }
  // 다리·팔
  addChain([B.lHip, B.lKne, B.lAnk, B.lToe], [.165, .125, .08, .065]);
  addChain([B.rHip, B.rKne, B.rAnk, B.rToe], [.165, .125, .08, .065]);
  addChain([B.lSh, B.lElb, B.lWri], [.105, .085, .06]);
  addChain([B.rSh, B.rElb, B.rWri], [.105, .085, .06]);
  return polys;
}

function hasMaskContour(frame) {
  return Boolean(frame?.contour?.some(p => p.length >= 2));
}

function bodyBounds(frame, top, bottom) {
  const polys = hasMaskContour(frame) ? frame.contour : landmarkPolygons(frame);
  let left = Infinity, right = -Infinity;
  for (const polygon of polys) {
    for (const [x, y] of polygon) {
      if (y >= top && y <= bottom) {
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
    }
  }
  return right > left ? [left, right] : [frame.m.hipX - 100, frame.m.hipX + 100];
}

/* 스쿼트 밖 동작의 안내선(엔진 기준값과 같다): 굿모닝 = 어깨-엉덩이가 고관절각 125° 에 오는 자리 + 무릎 150°, 사이드 런지 = 굽힌 무릎에서 정강이가 110° 에 오는 자리,
   점핑잭 = 어깨에서 팔이 150° 에 오는 자리 + 발 간격(어깨너비 1.4배). 점 번호는 영상 좌표 파일(COCO)과 실시간(MediaPipe)이 다르다. */
const COCO_IDX = { L: { sh: 5, wr: 9, hip: 11, knee: 13, ank: 15 }, R: { sh: 6, wr: 10, hip: 12, knee: 14, ank: 16 } };
const MP_IDX = { L: { sh: 11, wr: 15, hip: 23, knee: 25, ank: 27 }, R: { sh: 12, wr: 16, hip: 24, knee: 26, ank: 28 } };
const unit = v => { const n = Math.hypot(v[0], v[1]) || 1; return [v[0] / n, v[1] / n]; };
const rotate = (v, deg) => { const t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t); return [v[0] * c - v[1] * s, v[0] * s + v[1] * c]; };
const angleAt = (b, a, c) => { const u = [a[0] - b[0], a[1] - b[1]], w = [c[0] - b[0], c[1] - b[1]]; return Math.acos(clamp((u[0] * w[0] + u[1] * w[1]) / ((Math.hypot(...u) * Math.hypot(...w)) || 1), -1, 1)) * 180 / Math.PI; };
// 꼭짓점 b 에서 a 쪽과 theta° 를 이루고 c 가 있는 쪽으로 도는 점(길이는 |bc|). prefer 가 있으면 그 방향(x 부호)으로 향하는 쪽.
function targetPoint(b, a, c, theta, prefer = 0) {
  const ba = unit([a[0] - b[0], a[1] - b[1]]), len = Math.hypot(c[0] - b[0], c[1] - b[1]);
  let s = Math.sign(ba[0] * (c[1] - b[1]) - ba[1] * (c[0] - b[0])) || 1;
  if (prefer) s = rotate(ba, theta)[0] * prefer >= rotate(ba, -theta)[0] * prefer ? 1 : -1;
  const d = rotate(ba, s * theta);
  return [b[0] + d[0] * len, b[1] + d[1] * len];
}
const GUIDE_TEXT = { 'good-morning': ['상체 목표 125°', '무릎 150° 이상'], 'side-lunge': ['굽힌 무릎 110° 목표', '골반 가운데'], 'jumping-jack': ['팔 150° 호', '발 간격 1.4배'] };

// guides: 골반 위치·목표 높이 안내선은 스쿼트(깊이)용. 다른 동작은 exercise 별 각도 안내선(위)을 그린다. guides:false 면 끈다.
// demoFault: 시연 영상의 틀린 회차에 보일 { label, cue, segments(영상 좌표 번호 쌍) } (스쿼트는 기본 문구).
export async function createOverlay({ data, host, gsap, reducedMotion = false, guides: showGuides = true, exercise = 'squat', demoFault = null }) {
  const [PIXI, { GlowFilter }] = await Promise.all([import('pixi.js'), import('pixi-filters')]);
  const app = new PIXI.Application();
  await app.init({
    width: Math.max(1, host.clientWidth), height: Math.max(1, host.clientHeight),
    resolution: Math.min(2, window.devicePixelRatio || 1),
    antialias: true, autoDensity: true, backgroundAlpha: 0,
  });
  app.stop();
  app.canvas.setAttribute('aria-hidden', 'true');
  app.canvas.hidden = true;
  host.append(app.canvas);

  const live = new PIXI.Graphics();
  const guides = new PIXI.Graphics();
  const ghost = new PIXI.Container();
  const silhouette = new PIXI.Graphics();
  const band = new PIXI.Graphics();
  silhouette.filters = [new PIXI.BlurFilter({ strength: 2.5, quality: 3 })];
  band.filters = [new GlowFilter({
    distance: 12, outerStrength: .9, innerStrength: .1, color: RED, quality: .25,
  })];
  ghost.addChild(silhouette, band);
  app.stage.addChild(live, guides, ghost);

  const labels = document.createElement('div');
  labels.hidden = true;
  labels.style.cssText = 'position:absolute;inset:0;pointer-events:none;';
  labels.innerHTML = `
    <div class="pose-label target">목표 높이</div>
    <div class="pose-label">골반 위치</div>
    <div class="pose-label">최저점</div>
    <div class="pose-label wrong">목표 깊이</div>
    <div class="feedback-card">
      <div class="feedback-meta"><span>1회</span><strong>깊이 부족</strong></div>
      <h2>엉덩이를 무릎 높이까지<br>조금 더 낮춰 주세요</h2>
      <p>목표 기준선까지 간격이 남아있어요</p>
    </div>`;
  host.append(labels);
  const [targetLabel, hipLabel, bottomLabel, depthLabel, card] = labels.children;
  let demo = data.reps.find(rep => rep.demo);
  let bottom = demo && data.frames[demo.bottomFrame];
  const animation = { ghostAlpha: 0, feedbackAlpha: 0 };
  const timeline = gsap.timeline({ paused: true });
  if (demo) {
    timeline.to(animation, { ghostAlpha: 1, duration: .25, ease: 'power2.out' }, demo.bottomT)
      .to(animation, { ghostAlpha: 0, duration: 1.5, ease: 'power1.inOut' }, demo.endT + .12)
      .to(animation, { feedbackAlpha: 1, duration: .22, ease: 'power2.out' }, demo.endT)
      .to(animation, { feedbackAlpha: 0, duration: .4, ease: 'power1.inOut' }, demo.endT + 1.22);
  }
  let size = { width: host.clientWidth, height: host.clientHeight, scale: 1, offsetX: 0, offsetY: 0 };
  let lastTime = 0, lastVisible = false, destroyed = false;
  let showDepth = exercise === 'squat';
  let faultLines = demoFault?.segments || [];
  if (demoFault) { card.querySelector('h2').textContent = demoFault.cue; card.querySelector('strong').textContent = demoFault.label; card.querySelector('p').textContent = '빨갛게 표시한 곳을 확인해 보세요'; }
  const TH = exercise === 'squat' ? null : getExercise(exercise).thresholds;
  if (GUIDE_TEXT[exercise]) { targetLabel.textContent = GUIDE_TEXT[exercise][0]; hipLabel.textContent = GUIDE_TEXT[exercise][1]; }
  const point = (x, y) => [x * size.scale + size.offsetX, y * size.scale + size.offsetY];

  function path(graphics, points, close = false) {
    if (points.length < 2) return false;
    graphics.moveTo(...points[0]);
    for (let i = 1; i < points.length; i++) graphics.lineTo(...points[i]);
    if (close) graphics.closePath();
    return true;
  }

  function line(graphics, x1, y1, x2, y2, color, alpha = 1, width = 1.4) {
    graphics.moveTo(x1, y1).lineTo(x2, y2).stroke({ color, alpha, width });
  }

  function place(element, x, y, alpha, bottomMargin = 20) {
    element.style.opacity = String(alpha);
    element.style.left = `${Math.round(clamp(x, 20, Math.max(20, size.width - element.offsetWidth - 20)))}px`;
    element.style.top = `${Math.round(clamp(y, 20, Math.max(20, size.height - element.offsetHeight - bottomMargin)))}px`;
  }

  function drawLive(frame, correction) {
    for (const [a, b] of frame.bones || [[5,7],[7,9],[6,8],[8,10],[5,6],[5,11],[6,12],[11,12],[11,13],[13,15],[12,14],[14,16]]) {
      const p = frame.kpts[a], q = frame.kpts[b];
      if (p?.[2] > .3 && q?.[2] > .3) line(live, ...point(p[0], p[1]), ...point(q[0], q[1]), WHITE, .55 * (1 - correction * .8), 2);
    }
    const outlinePolys = hasMaskContour(frame) ? frame.contour : landmarkPolygons(frame);
    for (const polygon of outlinePolys) {
      if (path(live, polygon.map(([x, y]) => point(x, y)), true)) {
        live.stroke({ color: WHITE, width: 1, alpha: .19 * (1 - correction * .9) });
      }
    }
    frame.kpts.forEach(([x, y, confidence], index) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      const main = frame.bones ? index >= 11 : index < 23;
      if (confidence < .3) return;
      live.circle(...point(x, y), main ? Math.max(3, size.scale * 3) : Math.max(1, size.scale))
        .fill({ color: main ? 0xa7dbff : WHITE,
          alpha: (main ? .85 : .48) * clamp(confidence, .2, 1) * (1 - correction * .8) });
    });
  }

  function drawGuides(frame, phase) {
    const [min, max] = bodyBounds(frame, frame.m.hipY - 20, frame.m.kneeY + 20);
    const [left, hipY] = point(min - 16, frame.m.hipY);
    const [right, kneeY] = point(max + 22, frame.m.kneeY);
    const alpha = phase === 'bottom' ? .95 : .68;
    for (let x = left; x < right; x += 13) {
      line(guides, x, kneeY, Math.min(x + 8, right), kneeY, BLUE, alpha, 1.4);
    }
    line(guides, left, hipY, right + 4, hipY, WHITE, alpha, 1.5);
    guides.circle(right + 4, hipY, 2.4).fill({ color: WHITE, alpha });
    guides.circle(right + 4, kneeY, 2.4).fill({ color: BLUE, alpha });
    let hipLabelY = hipY - 10, targetLabelY = kneeY - 10;
    if (Math.abs(hipLabelY - targetLabelY) < 26) {
      hipLabelY = Math.min(hipLabelY, targetLabelY) - 12;
      targetLabelY = hipLabelY + 28;
    }
    place(hipLabel, right + 12, hipLabelY, alpha);
    place(targetLabel, right + 12, targetLabelY, alpha);
  }

  // 굿모닝·사이드 런지·점핑잭: 기준 각도 안내선. 못 미치면 안내선이 붉어진다(현재 각도와 비교).
  function drawAngleGuides(frame, phase) {
    const idx = frame.bones ? MP_IDX : COCO_IDX, k = frame.kpts;
    const ok = i => k[i] && k[i][2] > .3, P = i => [k[i][0], k[i][1]];
    const alpha = phase === 'bottom' ? .95 : .7;
    const ray = (b, t, color, a = alpha) => {
      const [x1, y1] = point(...b), [x2, y2] = point(...t), dx = x2 - x1, dy = y2 - y1, n = Math.hypot(dx, dy) || 1;
      for (let d = 0; d < n; d += 13) line(guides, x1 + dx * d / n, y1 + dy * d / n, x1 + dx * Math.min(d + 8, n) / n, y1 + dy * Math.min(d + 8, n) / n, color, a, 1.6);
      guides.circle(x2, y2, 3).fill({ color, alpha: a });
    };
    let tip = null, mark = null;
    if (exercise === 'good-morning') {
      const side = (k[idx.L.hip]?.[2] || 0) + (k[idx.L.knee]?.[2] || 0) >= (k[idx.R.hip]?.[2] || 0) + (k[idx.R.knee]?.[2] || 0) ? 'L' : 'R', I = idx[side];
      if (![I.sh, I.hip, I.knee].every(ok)) return;
      const hip = P(I.hip), T = targetPoint(hip, P(I.knee), P(I.sh), TH.hipAngleMax), bent = angleAt(hip, P(I.sh), P(I.knee)) > TH.hipAngleMax;
      ray(hip, T, bent ? BLUE : WHITE); tip = T; mark = P(I.knee);
      if (ok(I.ank) && angleAt(P(I.knee), hip, P(I.ank)) < TH.kneeMin) guides.circle(...point(...mark), 9).stroke({ color: RED, width: 2, alpha: .95 });
    } else if (exercise === 'side-lunge') {
      const ang = side => ok(idx[side].hip) && ok(idx[side].knee) && ok(idx[side].ank) ? angleAt(P(idx[side].knee), P(idx[side].hip), P(idx[side].ank)) : 999;
      const side = ang('L') <= ang('R') ? 'L' : 'R', I = idx[side];
      if (ang(side) === 999) return;
      const kn = P(I.knee), T = targetPoint(kn, P(I.hip), P(I.ank), TH.kneeDepth);
      ray(kn, T, ang(side) > TH.kneeDepth ? BLUE : WHITE); tip = T;
      if (ok(idx.L.hip) && ok(idx.R.hip)) mark = [(k[idx.L.hip][0] + k[idx.R.hip][0]) / 2, (k[idx.L.hip][1] + k[idx.R.hip][1]) / 2];
    } else if (exercise === 'jumping-jack') {
      const mid = ok(idx.L.sh) && ok(idx.R.sh) ? (k[idx.L.sh][0] + k[idx.R.sh][0]) / 2 : null;
      if (mid === null) return;
      for (const side of ['L', 'R']) {
        const I = idx[side];
        if (![I.sh, I.hip, I.wr].every(ok)) continue;
        const sh = P(I.sh), T = targetPoint(sh, P(I.hip), P(I.wr), TH.armsMin, Math.sign(sh[0] - mid) || 1);
        ray(sh, T, angleAt(sh, P(I.hip), P(I.wr)) < TH.armsMin ? BLUE : WHITE, alpha * .85);
        if (!tip || T[1] < tip[1]) tip = T;
      }
      if (ok(idx.L.ank) && ok(idx.R.ank) && ok(idx.L.hip) && ok(idx.R.hip)) {
        const sw = Math.abs(k[idx.L.sh][0] - k[idx.R.sh][0]), tor = Math.hypot(mid - (k[idx.L.hip][0] + k[idx.R.hip][0]) / 2, (k[idx.L.sh][1] + k[idx.R.sh][1]) / 2 - (k[idx.L.hip][1] + k[idx.R.hip][1]) / 2);
        const den = Math.max(sw, tor * .5), y = Math.max(k[idx.L.ank][1], k[idx.R.ank][1]) + 8, cx = (k[idx.L.ank][0] + k[idx.R.ank][0]) / 2, half = TH.feetMin * den / 2;
        const [lx, ly] = point(cx - half, y), [rx, ry] = point(cx + half, y), short = Math.abs(k[idx.L.ank][0] - k[idx.R.ank][0]) < TH.feetMin * den;
        line(guides, lx, ly - 7, lx, ly + 7, short ? BLUE : WHITE, alpha, 1.8); line(guides, rx, ry - 7, rx, ry + 7, short ? BLUE : WHITE, alpha, 1.8);
        line(guides, lx, ly, rx, ry, short ? BLUE : WHITE, alpha * .7, 1.2);
        mark = [cx + half, y];
      }
    }
    if (tip) place(targetLabel, point(...tip)[0] + 10, point(...tip)[1] - 14, alpha);
    if (mark) place(hipLabel, point(...mark)[0] + 10, point(...mark)[1] + 4, alpha);
  }

  function drawGhost(time) {
    if (!bottom || animation.ghostAlpha <= 0) return;
    ghost.alpha = animation.ghostAlpha;
    if (hasMaskContour(bottom)) {
      silhouette.alpha = 1;
      for (const polygon of bottom.contour) {
        if (path(silhouette, polygon.map(([x, y]) => point(x, y)), true)) {
          silhouette.fill({ color: WHITE, alpha: .24 });
          silhouette.stroke({ color: WHITE, alpha: .35, width: 1.5 });
        }
      }
    } else {
      // 랜드마크 캡슐이 겹치는 관절에서 알파가 두 배로 진해지지 않도록 alpha=1로 그린 뒤 레이어 알파로 통일한다.
      silhouette.alpha = .3;
      for (const polygon of landmarkPolygons(bottom)) {
        if (path(silhouette, polygon.map(([x, y]) => point(x, y)), true)) {
          silhouette.fill({ color: WHITE, alpha: 1 });
        }
      }
    }
    const [min, max] = bodyBounds(bottom, demo.bottomHipY - 16, demo.targetDepthY + 16);
    const [left, top] = point(min - 14, demo.bottomHipY);
    const [right, target] = point(max + 16, demo.targetDepthY);
    const alpha = animation.feedbackAlpha;
    band.alpha = alpha;
    if (alpha <= 0) return;
    for (const [a,b] of faultLines) {
      const p = bottom.kpts[a], q = bottom.kpts[b];
      if (p?.[2] >= .3 && q?.[2] >= .3) line(band, ...point(p[0],p[1]), ...point(q[0],q[1]), RED, .95, 4);
    }
    const height = Math.max(0, target - top);
    if (showDepth && height > 0) band.roundRect(left, top, right - left, height, Math.min(7, height / 2))
      .fill({ color: RED, alpha: .16 });
    if (showDepth) {
      line(band, left - 3, top, right + 6, top, 0xffe5e7, .95, 1.8);
      line(band, left - 3, target, right + 6, target, RED, 1, 2.2);
    }
    const [hipX, hipY] = point(bottom.m.hipX, demo.bottomHipY);
    if (showDepth) {
      band.circle(hipX, hipY, 4).stroke({ color: RED, width: 2, alpha: .95 });
      band.circle(hipX, hipY, 1.6).fill({ color: WHITE });
    }
    if (showDepth && height > 16) {
      const progress = reducedMotion ? .5 : ((time - demo.endT) * 1.4) % 1;
      const arrowY = top + 7 + progress * (height - 14);
      const arrowX = (left + right) / 2;
      path(band, [[arrowX - 8, arrowY - 4], [arrowX, arrowY], [arrowX + 8, arrowY - 4]]);
      band.stroke({ color: WHITE, width: 1.8, alpha: .8 });
    }
    place(bottomLabel, left - bottomLabel.offsetWidth - 14, top - 18, showDepth ? alpha : 0);
    place(depthLabel, left - depthLabel.offsetWidth - 14, Math.max(target - (size.width <= 560 ? 20 : 7), top + 10), showDepth ? alpha : 0);
    const mobile = size.width <= 560;
    card.style.maxWidth = `${Math.max(0, size.width - 40)}px`;
    const cardX = mobile ? (size.width - card.offsetWidth) / 2 : right + 40;
    const cardY = mobile ? size.height - 80 - card.offsetHeight : top - 44;
    place(card, cardX, cardY, alpha, mobile ? 80 : 110);
  }

  function render(time, visible = true, input = null) {
    if (destroyed) return { ghostAlpha: 0, feedbackAlpha: 0 };
    lastTime = time;
    lastVisible = visible;
    labels.hidden = !visible;
    app.canvas.hidden = !visible;
    if (!visible) return { ghostAlpha: 0, feedbackAlpha: 0 };
    if (input) {
      showDepth = input.showDepth !== false;
      faultLines = input.segments || [];
      bottom = input.bottom;
      demo = input.correction;
      animation.ghostAlpha = bottom ? input.alpha : 0;
      animation.feedbackAlpha = animation.ghostAlpha;
      if (input.cue) card.querySelector('h2').textContent = input.cue;
      if (input.label) card.querySelector('strong').textContent = input.label;
      card.querySelector('.feedback-meta span').textContent = `${input.count}회`;
    } else timeline.time(clamp(time, 0, timeline.duration()), true);
    live.clear();
    guides.clear();
    silhouette.clear();
    band.clear();
    for (const label of labels.children) label.style.opacity = '0';
    ghost.alpha = animation.ghostAlpha;
    const frame = input ? input.frame : data.frames[frameIndexAt(data, time)];
    if (!frame) { app.render(); return { ...animation }; }
    const rep = repAt(data.reps, time);
    const phase = rep && phaseAt(rep, time);
    drawLive(frame, animation.ghostAlpha);
    if (showGuides && (input || phase) && animation.feedbackAlpha < .05) exercise === 'squat' ? drawGuides(frame, phase) : drawAngleGuides(frame, phase);
    drawGhost(time);
    app.render();
    return { ...animation };
  }

  return {
    resize(nextSize) {
      if (destroyed) return;
      size = nextSize;
      app.renderer.resize(Math.max(1, size.width), Math.max(1, size.height));
      app.canvas.style.width = `${size.width}px`;
      app.canvas.style.height = `${size.height}px`;
      render(lastTime, lastVisible);
    },
    render,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      timeline.kill();
      labels.remove();
      app.destroy(true, { children: true, texture: true, textureSource: true });
    },
  };
}
