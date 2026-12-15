/**
 * Unified 4-Exercise AR Pose & Angle Overlay Renderer
 * - Visual grammar: Kemtai ROM (3 key joints + radial fan angle arc) + Hinge Health (dotted reference axis)
 *   + Kaia Health (selective coral segment highlight + clean dashed ghost + directional arrow on fault only).
 * - Removes full-body debug stickman, capsule contours, and noisy telemetry text.
 * - Supports both COCO-WholeBody 133 (site/assets/*.json) and MediaPipe 33 (live run.html) keypoints.
 */

const PALETTE = {
  guide: {
    main: '#2E6BF0',
    glow: 'rgba(46, 107, 240, 0.42)',
    fanInner: 'rgba(46, 107, 240, 0.34)',
    fanOuter: 'rgba(46, 107, 240, 0.08)',
    axis: 'rgba(255, 255, 255, 0.86)',
    ghost: 'rgba(255, 255, 255, 0.88)',
  },
  good: {
    main: '#10B981',
    glow: 'rgba(16, 185, 129, 0.48)',
    fanInner: 'rgba(16, 185, 129, 0.38)',
    fanOuter: 'rgba(16, 185, 129, 0.09)',
    axis: 'rgba(16, 185, 129, 0.92)',
    ghost: 'rgba(16, 185, 129, 0.85)',
  },
  fault: {
    main: '#F04452',
    glow: 'rgba(240, 68, 82, 0.5)',
    fanInner: 'rgba(240, 68, 82, 0.36)',
    fanOuter: 'rgba(240, 68, 82, 0.08)',
    axis: 'rgba(255, 255, 255, 0.86)',
    ghost: 'rgba(16, 185, 129, 0.95)',
  },
};

const COCO_IDX = {
  lSh: 5, rSh: 6, lElb: 7, rElb: 8, lWri: 9, rWri: 10,
  lHip: 11, rHip: 12, lKne: 13, rKne: 14, lAnk: 15, rAnk: 16,
};

const MP_IDX = {
  lSh: 11, rSh: 12, lElb: 13, rElb: 14, lWri: 15, rWri: 16,
  lHip: 23, rHip: 24, lKne: 25, rKne: 26, lAnk: 27, rAnk: 28,
};

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function dist(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function angleDeg(a, pivot, b) {
  const ux = a.x - pivot.x;
  const uy = a.y - pivot.y;
  const vx = b.x - pivot.x;
  const vy = b.y - pivot.y;
  const den = Math.hypot(ux, uy) * Math.hypot(vx, vy);
  if (den < 1e-4) return null;
  const c = clamp((ux * vx + uy * vy) / den, -1, 1);
  return Math.round((Math.acos(c) * 180) / Math.PI);
}

function normalizeAngleDiff(start, end) {
  let diff = end - start;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

/**
 * Compute mapping from source video pixel coordinates into canvas CSS pixel space
 * matching object-fit: cover (with object-position) or contain.
 */
function computeProjection(srcW, srcH, viewW, viewH, fit = 'cover', posX = 0.5, posY = 0.42) {
  if (!srcW || !srcH || !viewW || !viewH) {
    return { scale: 1, offX: 0, offY: 0 };
  }
  const scale = fit === 'contain'
    ? Math.min(viewW / srcW, viewH / srcH)
    : Math.max(viewW / srcW, viewH / srcH);
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  return {
    scale,
    offX: (viewW - drawW) * posX,
    offY: (viewH - drawH) * posY,
  };
}

export function createAROverlay(canvasEl, options = {}) {
  if (!canvasEl) throw new Error('createAROverlay requires a canvas element');
  const ctx = canvasEl.getContext('2d');
  const fit = options.fit || 'cover';
  const posX = options.posX ?? 0.5;
  const posY = options.posY ?? 0.42;

  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let width = 0;
  let height = 0;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(1, canvasEl.clientWidth);
    height = Math.max(1, canvasEl.clientHeight);
    if (canvasEl.width !== Math.round(width * dpr) || canvasEl.height !== Math.round(height * dpr)) {
      canvasEl.width = Math.round(width * dpr);
      canvasEl.height = Math.round(height * dpr);
    }
  }

  function mapKeypoint(kpts, idx, normalized, srcW, srcH, proj) {
    const p = kpts?.[idx];
    if (!p) return null;
    let x, y, score;
    if (Array.isArray(p)) {
      [x, y, score = 1] = p;
    } else {
      x = p.x;
      y = p.y;
      score = p.visibility ?? p.v ?? p.score ?? 1;
    }
    if (!Number.isFinite(x) || !Number.isFinite(y) || score < 0.25) return null;
    const px = normalized ? x * srcW : x;
    const py = normalized ? y * srcH : y;
    return {
      x: px * proj.scale + proj.offX,
      y: py * proj.scale + proj.offY,
      score,
    };
  }

  function extractJoints(frame, meta, proj) {
    const kpts = frame?.kpts || frame?.lm;
    if (!kpts?.length) return null;
    const isMP = kpts.length <= 35;
    const map = isMP ? MP_IDX : COCO_IDX;
    const srcW = meta?.width || 1080;
    const srcH = meta?.height || 1920;

    const out = {};
    for (const [name, idx] of Object.entries(map)) {
      out[name] = mapKeypoint(kpts, idx, isMP && !frame.kpts, srcW, srcH, proj);
    }
    return out;
  }

  function drawDottedAxis(x1, y1, x2, y2, color, dash = [6, 6], lineWidth = 2) {
    ctx.save();
    ctx.beginPath();
    ctx.setLineDash(dash);
    ctx.strokeStyle = 'rgba(25, 31, 40, 0.24)';
    ctx.lineWidth = lineWidth + 2;
    ctx.lineCap = 'round';
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.beginPath();
    ctx.setLineDash(dash);
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  }

  function drawSegment(a, b, color, widthPx = 4.5, alpha = 0.92, glowColor = null) {
    if (!a || !b) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Subtle dark halo for contrast on bright walls
    ctx.beginPath();
    ctx.strokeStyle = 'rgba(18, 25, 36, 0.22)';
    ctx.lineWidth = widthPx + 3;
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();

    if (glowColor) {
      ctx.shadowColor = glowColor;
      ctx.shadowBlur = 14;
    }
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = widthPx;
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.restore();
  }

  function drawJointDot(pt, color, radius = 7.5, isPivot = false) {
    if (!pt) return;
    ctx.save();
    const r = isPivot ? radius + 2 : radius;

    ctx.shadowColor = 'rgba(18, 25, 36, 0.28)';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r + 2.5, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r - 0.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();

    if (isPivot) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
    }
    ctx.restore();
  }

  /**
   * Kemtai ROM style radial fan angle arc with fine interior rays and clean outer edge.
   */
  function drawAngleFan(a, pivot, b, palette, radiusScale = 0.42) {
    if (!a || !pivot || !b) return null;
    const lenA = dist(pivot, a);
    const lenB = dist(pivot, b);
    const r = clamp(Math.min(lenA, lenB) * radiusScale, 28, 84);
    const angA = Math.atan2(a.y - pivot.y, a.x - pivot.x);
    const angB = Math.atan2(b.y - pivot.y, b.x - pivot.x);
    const diff = normalizeAngleDiff(angA, angB);
    const anticlockwise = diff < 0;

    ctx.save();
    const grad = ctx.createRadialGradient(pivot.x, pivot.y, 6, pivot.x, pivot.y, r);
    grad.addColorStop(0, palette.fanOuter);
    grad.addColorStop(0.65, palette.fanInner);
    grad.addColorStop(1, palette.fanInner);

    ctx.beginPath();
    ctx.moveTo(pivot.x, pivot.y);
    ctx.arc(pivot.x, pivot.y, r, angA, angA + diff, anticlockwise);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Fine radial gauge rays inside wedge (Kemtai aesthetic)
    const rayCount = Math.max(4, Math.min(10, Math.round(Math.abs(diff) * 5)));
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.lineWidth = 1;
    for (let i = 1; i < rayCount; i++) {
      const theta = angA + (diff * i) / rayCount;
      ctx.beginPath();
      ctx.moveTo(pivot.x + Math.cos(theta) * (r * 0.25), pivot.y + Math.sin(theta) * (r * 0.25));
      ctx.lineTo(pivot.x + Math.cos(theta) * r, pivot.y + Math.sin(theta) * r);
      ctx.stroke();
    }

    // Crisp luminous outer arc
    ctx.beginPath();
    ctx.arc(pivot.x, pivot.y, r, angA, angA + diff, anticlockwise);
    ctx.strokeStyle = palette.main;
    ctx.lineWidth = 3.2;
    ctx.shadowColor = palette.glow;
    ctx.shadowBlur = 12;
    ctx.stroke();

    // Kemtai-style crisp floating angle pill positioned along the fan bisector
    const deg = angleDeg(a, pivot, b);
    if (deg != null && r >= 32) {
      const midTheta = angA + diff * 0.5;
      const bx = clamp(pivot.x + Math.cos(midTheta) * (r + 24), 34, width - 34);
      const by = clamp(pivot.y + Math.sin(midTheta) * (r + 24), 56, height - 110);
      const label = `${deg}°`;
      ctx.shadowBlur = 0;
      ctx.font = '800 13px Pretendard, -apple-system, sans-serif';
      const tw = ctx.measureText(label).width;
      const pw = tw + 16;
      const ph = 24;
      const px = bx - pw * 0.5;
      const py = by - ph * 0.5;

      ctx.save();
      ctx.shadowColor = 'rgba(18, 25, 36, 0.18)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 2;
      ctx.beginPath();
      ctx.roundRect(px, py, pw, ph, 999);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = palette.main;
      ctx.stroke();

      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.fillStyle = '#191F28';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, bx, by + 0.5);
      ctx.restore();
    }
    ctx.restore();

    return deg;
  }

  /**
   * Refined ghost target line + animated directional correction arrow (fault state only).
   */
  function drawGhostAndArrow(anchor, targetEnd, currentPt, arrowTargetPt, color, nowMs) {
    ctx.save();
    // Clean dashed ideal target line
    ctx.beginPath();
    ctx.setLineDash([7, 6]);
    ctx.strokeStyle = 'rgba(25, 31, 40, 0.28)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.moveTo(anchor.x, anchor.y);
    ctx.lineTo(targetEnd.x, targetEnd.y);
    ctx.stroke();

    ctx.beginPath();
    ctx.setLineDash([7, 6]);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.lineWidth = 3;
    ctx.moveTo(anchor.x, anchor.y);
    ctx.lineTo(targetEnd.x, targetEnd.y);
    ctx.stroke();

    // Small target ring at ghost tip
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(targetEnd.x, targetEnd.y, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = '#10B981';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();

    // Smooth directional arrow from current toward target
    const pulse = reducedMotionQuery.matches ? 0 : Math.sin(nowMs * 0.0055) * 4.5;
    const dx = arrowTargetPt.x - currentPt.x;
    const dy = arrowTargetPt.y - currentPt.y;
    const len = Math.hypot(dx, dy);
    if (len > 14) {
      const ux = dx / len;
      const uy = dy / len;
      const startX = currentPt.x + ux * (14 + pulse * 0.5);
      const startY = currentPt.y + uy * (14 + pulse * 0.5);
      const endX = currentPt.x + ux * (Math.min(len - 10, 62) + pulse);
      const endY = currentPt.y + uy * (Math.min(len - 10, 62) + pulse);
      drawArrow(startX, startY, endX, endY, color);
    }
    ctx.restore();
  }

  function drawArrow(x1, y1, x2, y2, color) {
    const ang = Math.atan2(y2 - y1, x2 - x1);
    const head = 12;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Halo
    ctx.strokeStyle = 'rgba(25, 31, 40, 0.28)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.shadowColor = 'rgba(240, 68, 82, 0.45)';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x2 - head * Math.cos(ang - Math.PI / 6), y2 - head * Math.sin(ang - Math.PI / 6));
    ctx.lineTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(ang + Math.PI / 6), y2 - head * Math.sin(ang + Math.PI / 6));
    ctx.stroke();
    ctx.restore();
  }

  function drawGoodCheckHalo(pt) {
    if (!pt) return;
    ctx.save();
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 18, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.55)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();
  }

  function render({
    exercise = 'squat',
    frame = null,
    meta = null,
    state = 'guide',
    faultId = null,
    fit: renderFit = fit,
    nowMs = performance.now(),
  } = {}) {
    resize();
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    if (!frame) {
      ctx.restore();
      return { primaryAngle: null };
    }

    const srcW = meta?.width || 1080;
    const srcH = meta?.height || 1920;
    const effPosY = renderFit === 'contain' ? 0.5 : posY;
    const proj = computeProjection(srcW, srcH, width, height, renderFit, posX, effPosY);
    const j = extractJoints(frame, meta, proj);
    if (!j) {
      ctx.restore();
      return { primaryAngle: null };
    }

    const safeState = state === 'good' || state === 'fault' ? state : 'guide';
    const pal = PALETTE[safeState];
    const side = meta?.side === 'right' ? 'r' : 'l';
    const sh = j[`${side}Sh`] || j.lSh || j.rSh;
    const hip = j[`${side}Hip`] || j.lHip || j.rHip;
    const kne = j[`${side}Kne`] || j.lKne || j.rKne;
    const ank = j[`${side}Ank`] || j.lAnk || j.rAnk;

    let primaryAngle = null;

    if (exercise === 'squat') {
      if (hip && kne && ank) {
        const thighLen = dist(hip, kne);
        // Dotted horizontal target parallel line at knee height
        const axisSpan = clamp(thighLen * 0.95, 58, 120);
        drawDottedAxis(kne.x - axisSpan, kne.y, kne.x + axisSpan * 0.55, kne.y, pal.axis);

        if (safeState === 'fault' && faultId === 'torso' && sh) {
          // Focus on torso lean vs vertical axis
          const torsoLen = dist(sh, hip);
          drawDottedAxis(hip.x, hip.y - torsoLen * 1.15, hip.x, hip.y + 18, pal.axis);
          primaryAngle = drawAngleFan(sh, hip, kne, pal, 0.44);
          drawSegment(hip, kne, PALETTE.guide.main, 3.5, 0.55);
          drawSegment(sh, hip, pal.main, 5.2, 0.96, pal.glow);
          const dirX = sh.x >= hip.x ? 1 : -1;
          const idealSh = {
            x: hip.x + dirX * torsoLen * Math.sin(0.32),
            y: hip.y - torsoLen * Math.cos(0.32),
          };
          drawGhostAndArrow(hip, idealSh, sh, idealSh, pal.main, nowMs);
          drawJointDot(sh, pal.main, 7.5);
          drawJointDot(hip, pal.main, 8.5, true);
          drawJointDot(kne, PALETTE.guide.main, 6.5);
        } else {
          // Standard 3-joint Squat Knee/Depth visual
          primaryAngle = drawAngleFan(hip, kne, ank, pal, 0.46);
          drawSegment(hip, kne, pal.main, safeState === 'fault' ? 5.2 : 4.2, 0.95, pal.glow);
          drawSegment(kne, ank, pal.main, 4.2, 0.92, pal.glow);

          if (safeState === 'fault') {
            if (faultId === 'valgus') {
              const idealKnee = { x: ank.x, y: kne.y };
              drawGhostAndArrow(ank, idealKnee, kne, idealKnee, pal.main, nowMs);
            } else if (faultId === 'asymmetry' && j.lHip && j.rHip) {
              const otherHip = side === 'l' ? j.rHip : j.lHip;
              const idealHip = { x: hip.x, y: otherHip.y };
              drawSegment(hip, otherHip, pal.main, 5, .95, pal.glow);
              drawGhostAndArrow(otherHip, idealHip, hip, idealHip, pal.main, nowMs);
            } else if (faultId === 'heel') {
              const grounded = { x: ank.x, y: ank.y + 18 };
              drawGhostAndArrow(kne, grounded, ank, grounded, pal.main, nowMs);
            } else if (faultId === 'tempo') {
              drawDottedAxis(hip.x, hip.y, hip.x, hip.y + 30, pal.ghost);
              drawArrow(hip.x, hip.y, hip.x, hip.y + 30, pal.main);
            } else {
              const dir = hip.x < kne.x ? -1 : 1;
              const idealHip = { x: kne.x + dir * thighLen * 0.98, y: kne.y + 4 };
              drawGhostAndArrow(kne, idealHip, hip, { x: hip.x, y: kne.y + 8 }, pal.main, nowMs);
            }
          } else if (safeState === 'good') {
            drawGoodCheckHalo(kne);
          }

          drawJointDot(hip, pal.main, 7.5);
          drawJointDot(kne, pal.main, 8.5, true);
          drawJointDot(ank, pal.main, 7);
        }
      }
    } else if (exercise === 'good-morning') {
      if (sh && hip && kne) {
        const torsoLen = dist(sh, hip);
        // Dotted vertical plumb axis through hip
        drawDottedAxis(hip.x, hip.y - torsoLen * 1.15, hip.x, hip.y + torsoLen * 0.72, pal.axis);

        if (safeState === 'fault' && faultId === 'knee_bend' && ank) {
          primaryAngle = drawAngleFan(hip, kne, ank, pal, 0.44);
          drawSegment(sh, hip, PALETTE.guide.main, 3.5, 0.55);
          drawSegment(hip, kne, pal.main, 5.2, 0.96, pal.glow);
          drawSegment(kne, ank, pal.main, 5.2, 0.96, pal.glow);
          const legLen = dist(hip, kne);
          const idealKnee = { x: (hip.x + ank.x) * 0.5, y: hip.y + legLen * 0.98 };
          drawGhostAndArrow(ank, idealKnee, kne, idealKnee, pal.main, nowMs);
          drawJointDot(hip, pal.main, 7.5);
          drawJointDot(kne, pal.main, 8.5, true);
          drawJointDot(ank, pal.main, 7);
        } else {
          primaryAngle = drawAngleFan(sh, hip, kne, pal, 0.46);
          drawSegment(sh, hip, pal.main, safeState === 'fault' ? 5.2 : 4.2, 0.95, pal.glow);
          drawSegment(hip, kne, pal.main, 4.2, 0.92, pal.glow);

          if (safeState === 'fault') {
            // Ideal deeper hinge ghost + backward hip push arrow
            const dir = sh.x >= hip.x ? 1 : -1;
            const idealHip = { x: hip.x - dir * clamp(torsoLen * 0.34, 34, 62), y: hip.y + 8 };
            const idealSh = { x: idealHip.x + dir * torsoLen * 0.86, y: idealHip.y - torsoLen * 0.48 };
            drawGhostAndArrow(idealHip, idealSh, hip, idealHip, pal.main, nowMs);
          } else if (safeState === 'good') {
            drawGoodCheckHalo(hip);
          }

          drawJointDot(sh, pal.main, 7.5);
          drawJointDot(hip, pal.main, 8.5, true);
          drawJointDot(kne, pal.main, 7);
        }
      }
    } else if (exercise === 'side-lunge') {
      // Choose bent leg dynamically from metrics or directly from 2D knee angles (MediaPipe live fallback)
      let bentSide = 'r';
      if (frame?.m?.bent === 'L' || frame?.m?.bent === 'R') {
        bentSide = frame.m.bent === 'L' ? 'l' : 'r';
      } else if (Number.isFinite(frame?.m?.kneeL) && Number.isFinite(frame?.m?.kneeR)) {
        bentSide = frame.m.kneeL < frame.m.kneeR ? 'l' : 'r';
      } else {
        const angL = j.lHip && j.lKne && j.lAnk ? angleDeg(j.lHip, j.lKne, j.lAnk) : null;
        const angR = j.rHip && j.rKne && j.rAnk ? angleDeg(j.rHip, j.rKne, j.rAnk) : null;
        if (angL != null && angR != null) bentSide = angL < angR ? 'l' : 'r';
        else if (angL != null) bentSide = 'l';
      }
      const bHip = j[`${bentSide}Hip`] || hip;
      const bKne = j[`${bentSide}Kne`] || kne;
      const bAnk = j[`${bentSide}Ank`] || ank;
      if (bHip && bKne && bAnk) {
        const thighLen = dist(bHip, bKne);
        // Horizontal knee target line + subtle vertical ankle alignment axis
        drawDottedAxis(bKne.x - 68, bKne.y, bKne.x + 68, bKne.y, pal.axis);
        drawDottedAxis(bAnk.x, bAnk.y + 12, bAnk.x, bHip.y - 26, 'rgba(255, 255, 255, 0.55)', [4, 6], 1.6);

        primaryAngle = drawAngleFan(bHip, bKne, bAnk, pal, 0.46);
        drawSegment(bHip, bKne, pal.main, safeState === 'fault' ? 5.2 : 4.2, 0.95, pal.glow);
        drawSegment(bKne, bAnk, pal.main, 4.2, 0.92, pal.glow);

        if (safeState === 'fault') {
          if (faultId === 'valgus') {
            const oppositeAnkle = bentSide === 'l' ? j.rAnk : j.lAnk;
            const outwardDir = oppositeAnkle ? Math.sign(bAnk.x - oppositeAnkle.x) : (bentSide === 'l' ? 1 : -1);
            const idealKnee = { x: bAnk.x + outwardDir * 24, y: bKne.y };
            drawGhostAndArrow(bAnk, idealKnee, bKne, idealKnee, pal.main, nowMs);
          } else if (faultId === 'torso' && j.lSh && j.rSh && j.lHip && j.rHip) {
            const shMid = { x: (j.lSh.x + j.rSh.x) * 0.5, y: (j.lSh.y + j.rSh.y) * 0.5 };
            const hipMid = { x: (j.lHip.x + j.rHip.x) * 0.5, y: (j.lHip.y + j.rHip.y) * 0.5 };
            const tLen = dist(shMid, hipMid);
            drawSegment(shMid, hipMid, pal.main, 5, 0.95, pal.glow);
            drawGhostAndArrow(hipMid, { x: hipMid.x, y: hipMid.y - tLen }, shMid, { x: hipMid.x, y: hipMid.y - tLen }, pal.main, nowMs);
          } else {
            const idealHip = { x: bHip.x, y: bKne.y + 4 };
            drawGhostAndArrow(bKne, idealHip, bHip, { x: bHip.x, y: bKne.y + 14 }, pal.main, nowMs);
          }
        } else if (safeState === 'good') {
          drawGoodCheckHalo(bKne);
        }

        drawJointDot(bHip, pal.main, 7.5);
        drawJointDot(bKne, pal.main, 8.5, true);
        drawJointDot(bAnk, pal.main, 7);
      }
    } else if (exercise === 'jumping-jack') {
      const { lSh, rSh, lWri, rWri, lHip, rHip, lAnk, rAnk } = j;
      if (lSh && rSh && lWri && rWri && lHip && rHip) {
        const shMidX = (lSh.x + rSh.x) * 0.5;
        const shMidY = (lSh.y + rSh.y) * 0.5;
        const armLen = clamp((dist(lSh, lWri) + dist(rSh, rWri)) * 0.5, 48, 160);

        if (safeState === 'fault' && faultId === 'feet' && lAnk && rAnk) {
          // Emphasize ankle spread baseline
          const midY = (lAnk.y + rAnk.y) * 0.5;
          const midX = (lAnk.x + rAnk.x) * 0.5;
          const targetHalf = Math.max(Math.abs(lSh.x - rSh.x) * 0.9, 64);
          drawDottedAxis(midX - targetHalf, midY, midX + targetHalf, midY, pal.axis);
          drawSegment(lAnk, rAnk, pal.main, 5.2, 0.96, pal.glow);
          drawArrow(lAnk.x, lAnk.y - 10, midX + (lAnk.x >= midX ? targetHalf : -targetHalf), lAnk.y - 10, pal.main);
          drawArrow(rAnk.x, rAnk.y - 10, midX + (rAnk.x >= midX ? targetHalf : -targetHalf), rAnk.y - 10, pal.main);
          drawJointDot(lAnk, pal.main, 8, true);
          drawJointDot(rAnk, pal.main, 8, true);
          primaryAngle = angleDeg(lHip, lSh, lWri);
        } else {
          // Overhead dotted target guide line
          const targetY = Math.max(28, shMidY - armLen * 0.84);
          drawDottedAxis(shMidX - armLen * 0.85, targetY, shMidX + armLen * 0.85, targetY, pal.axis);

          const angL = drawAngleFan(lHip, lSh, lWri, pal, 0.4);
          const angR = drawAngleFan(rHip, rSh, rWri, pal, 0.4);
          primaryAngle = angL != null && angR != null ? Math.round((angL + angR) * 0.5) : (angL ?? angR);

          drawSegment(lSh, lWri, pal.main, safeState === 'fault' ? 5 : 4, 0.95, pal.glow);
          drawSegment(rSh, rWri, pal.main, safeState === 'fault' ? 5 : 4, 0.95, pal.glow);

          if (safeState === 'fault') {
            const idealL = { x: lSh.x + (lSh.x >= shMidX ? 1 : -1) * armLen * 0.34, y: targetY };
            const idealR = { x: rSh.x + (rSh.x >= shMidX ? 1 : -1) * armLen * 0.34, y: targetY };
            drawGhostAndArrow(lSh, idealL, lWri, idealL, pal.main, nowMs);
            drawGhostAndArrow(rSh, idealR, rWri, idealR, pal.main, nowMs);
          } else if (safeState === 'good') {
            drawGoodCheckHalo(lSh);
            drawGoodCheckHalo(rSh);
          }

          drawJointDot(lSh, pal.main, 8, true);
          drawJointDot(rSh, pal.main, 8, true);
          drawJointDot(lWri, pal.main, 7);
          drawJointDot(rWri, pal.main, 7);
        }
      }
    }

    ctx.restore();
    return { primaryAngle };
  }

  function clear() {
    resize();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
  }

  return { render, clear, resize };
}
