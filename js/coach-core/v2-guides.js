/* v2 판정선: 운동 고르기 화면에서 동작마다 "추적선 1개 + 판정선 1개"를 실제 시연 영상 위에 그린다(window.V2.guides, V2.drawGuide).
   추적선 = 지금 자세에서 판정에 쓰는 선(흰색). 판정선 = 목표 위치(파랑). 추적선이 목표에 닿으면 판정선이 초록으로 바뀐다.
   기준값은 엔진(engine/exercises/*.js)과 같다: 스쿼트 골반이 무릎선 이하, 굿모닝 고관절각 125° 이하·무릎 150° 이상,
   사이드 런지 굽힌 무릎 110° 이하, 점핑잭 팔 150° 이상·발 간격 어깨너비의 1.4배 이상.
   각 가이드: { marks, phase, line(rep, data), prep(data, rep), scene(frame, rep, data) }.
   scene 이 돌려주는 값(좌표는 모두 영상 좌표): { cur: [[x,y],[x,y]], tgt: [[x,y],[x,y]], reached, vertex?, arcTo?, dots: [{p, bad}], ex?: { a, b, reached }, more?: [같은 꼴의 선 한 쌍(cur·tgt·reached·vertex·arcTo·tgtEnd)], labels: { cur, tgt, ex? } }
   labels 항목은 { text, at: [x,y], dir: [dx,dy], bad?, done? }: 글자표를 선 끝(at)에서 dir 방향 바깥에 붙인다. */
(() => {
  'use strict';
  const COCO = { L: { sh: 5, wr: 9, hip: 11, knee: 13, ank: 15 }, R: { sh: 6, wr: 10, hip: 12, knee: 14, ank: 16 } };
  const THRESH = { hip: 125, knee: 150, lunge: 110, arms: 150, feet: 1.4 };       // 엔진 기준값과 같다
  const C = { track: '255,255,255', goal: '96,165,255', done: '52,211,153', bad: '255,107,107', under: '12,24,38' };
  const unit = v => { const n = Math.hypot(v[0], v[1]) || 1; return [v[0] / n, v[1] / n]; };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const rot = (v, deg) => { const t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t); return [v[0] * c - v[1] * s, v[0] * s + v[1] * c]; };
  const ok = (k, i) => k[i] && k[i][2] > .3;
  const pt = (k, i) => [k[i][0], k[i][1]];
  const deg = v => `${Math.round(v)}°`;

  // 꼭짓점 B 에서 A 쪽 변과 theta° 를 이루는 점. C(지금의 세 번째 점)가 있는 쪽으로 돌리고, 길이는 |BC|.
  const target = (B, A, Cp, theta, sign) => {
    const ba = unit(sub(A, B));
    const s = sign || Math.sign(ba[0] * (Cp[1] - B[1]) - ba[1] * (Cp[0] - B[0])) || 1;
    const d = rot(ba, s * theta), len = Math.hypot(Cp[0] - B[0], Cp[1] - B[1]);
    return [B[0] + d[0] * len, B[1] + d[1] * len, s];
  };

  const sideOf = data => data.meta.side === 'left' ? 'L' : 'R';
  const bottomOf = (data, rep) => data.frames[rep.bottomFrame];

  const guides = V2.guides = {};

  /* 스쿼트(옆·정면): 추적선 = 지금 골반 높이, 판정선 = 무릎선 높이(골반이 이 선 아래로 내려가야 깊이 통과). */
  guides.squat = {
    marks: { bottom: '바닥 · 깊이 판정', start: '시작', end: '끝' },
    line: rep => rep.bottomDepthN <= 0
      ? '견본 회차 · 골반이 무릎 높이까지 <b>충분히 내려왔어요</b>.'
      : '견본 회차 · 가장 낮은 자세에서도 골반이 <b>무릎보다 높아요</b>. 무릎 높이까지 조금 더 내려가 보세요.',
    prep(data, rep) { this.BG = V2.bandGeom(data, rep); this.goal = rep.targetDepthY; },
    scene(f) {
      const { l, r } = this.BG, y = f.m.hipY, reached = y >= this.goal;
      return {
        cur: [[l, y], [r, y]], tgt: [[l, this.goal], [r, this.goal]], reached,
        dots: [{ p: [f.m.hipX, y] }],
        labels: {
          cur: { text: '골반 높이', at: [r, y], dir: [1, 0] },
          tgt: { text: `무릎선 높이${reached ? ' ✓' : ''}`, at: [l, this.goal], dir: [-1, 0] },
        },
      };
    },
  };

  /* 굿모닝(옆): 추적선 = 지금 상체(엉덩이-어깨), 판정선 = 고관절각 125° 에 오는 상체 자리. 무릎 150° 이상은 무릎 점과 글자표로. */
  guides['good-morning'] = {
    marks: { bottom: '숙인 지점 · 힌지 판정', start: '선 자세', end: '다시 선 자세' },
    phase: { down: '엉덩이를 뒤로 빼는 중', bottom: '가장 숙인 지점 · 힌지 확인', up: '올라오는 중' },
    line: rep => `견본 회차 · 가장 깊이 숙였을 때 몸통과 허벅지 사이가 <b>${Math.round(rep.bottomSignal)}°</b>예요. 목표는 125° 이하예요.`,
    prep(data, rep) {
      const k = bottomOf(data, rep).kpts, I = COCO[sideOf(data)]; this.I = I;
      this.sign = target(pt(k, I.hip), pt(k, I.knee), pt(k, I.sh), THRESH.hip)[2];
      this.face = Math.sign(k[I.knee][0] - k[I.hip][0]) || Math.sign(k[I.sh][0] - k[I.hip][0]) || 1;
    },
    scene(f) {
      const k = f.kpts, I = this.I;
      if (![I.sh, I.hip, I.knee].every(i => ok(k, i))) return null;
      const hip = pt(k, I.hip), sh = pt(k, I.sh), kn = pt(k, I.knee), T = target(hip, kn, sh, THRESH.hip, this.sign).slice(0, 2);
      const reached = f.m.hipAngle <= THRESH.hip, kneeBad = f.m.kneeAngle < THRESH.knee;
      return {
        cur: [hip, sh], tgt: [hip, T], reached, vertex: hip, arcTo: [sh, T], tgtEnd: T,
        dots: [{ p: hip }, { p: sh }, { p: kn, bad: kneeBad }],
        labels: {
          cur: { text: `지금 ${deg(f.m.hipAngle)}`, at: sh, dir: unit(sub(sh, hip)) },
          tgt: { text: `목표 ${deg(THRESH.hip)}${reached ? ' ✓' : ''}`, at: T, dir: unit(sub(T, hip)) },
          ex: { text: `무릎 ${deg(f.m.kneeAngle)}`, at: kn, dir: [this.face, .25], bad: kneeBad, done: !kneeBad },
        },
      };
    },
  };

  /* 사이드 런지(정면): 추적선 = 굽힌 쪽 정강이(무릎-발목), 판정선 = 무릎각 110° 에 오는 정강이 자리. */
  guides['side-lunge'] = {
    // 시연 영상은 발을 넓게 벌린 채 시작한다(발을 모은 프레임이 없다). 그래서 시작·끝은 "넓게 선 자세"라고 쓴다.
    marks: { bottom: '굽힌 지점 · 깊이 판정', start: '넓게 선 자세', end: '돌아온 자세' },
    phase: { start: '발을 넓게 벌리고 선 자세', down: '한쪽 무릎을 굽혀 앉는 중', bottom: '가장 굽힌 지점 · 깊이 확인', up: '가운데로 돌아오는 중', end: '다시 넓게 선 자세' },
    line: rep => `견본 회차 · 가장 낮은 자세에서 무릎이 <b>${Math.round(rep.bottomSignal)}°</b>까지 굽혀졌어요. 목표는 110° 이하예요.`,
    prep(data, rep) {
      const f = bottomOf(data, rep), I = COCO[f.m.bent]; this.I = I; this.side = f.m.bent;
      const k = f.kpts; this.sign = target(pt(k, I.knee), pt(k, I.hip), pt(k, I.ank), THRESH.lunge)[2];
    },
    scene(f) {
      const k = f.kpts, I = this.I;
      if (![I.hip, I.knee, I.ank].every(i => ok(k, i))) return null;
      const hip = pt(k, I.hip), kn = pt(k, I.knee), an = pt(k, I.ank), T = target(kn, hip, an, THRESH.lunge, this.sign).slice(0, 2);
      const ang = this.side === 'L' ? f.m.kneeL : f.m.kneeR, reached = ang <= THRESH.lunge;
      return {
        cur: [kn, an], tgt: [kn, T], reached, vertex: kn, arcTo: [an, T], tgtEnd: T,
        dots: [{ p: hip }, { p: kn }, { p: an }],
        labels: {
          cur: { text: `지금 ${deg(ang)}`, at: an, dir: unit(sub(an, kn)) },
          tgt: { text: `목표 ${deg(THRESH.lunge)}${reached ? ' ✓' : ''}`, at: T, dir: unit(sub(T, kn)) },
        },
      };
    },
  };

  /* 점핑잭(정면): 추적선 = 지금 팔(어깨-손목), 판정선 = 팔 각도 150° 에 오는 팔 자리. 발 간격(어깨너비 1.4배)은 바닥의 작은 눈금.
     두 팔 모두 그린다(엔진은 덜 올라간 팔로 판정). 글자표는 견본 회차에서 덜 올라간 팔에만 붙이고, 반대 팔은 sc.more 로 선만 그린다. */
  guides['jumping-jack'] = {
    marks: { bottom: '팔 가장 높은 지점 · 판정', start: '시작', end: '끝' },
    phase: { down: '팔을 올리는 중', bottom: '팔 가장 높은 지점 · 팔 높이 확인', up: '내리는 중' },
    line: (rep, data) => `견본 회차 · 팔을 가장 높이 들었을 때 각도가 <b>${Math.round(data.frames[rep.bottomFrame].m.armMin)}°</b>예요. 목표는 150° 이상이에요.`,
    prep(data, rep) { const m = bottomOf(data, rep).m; this.side = m.armL <= m.armR ? 'L' : 'R'; },
    armTarget(k, side) {
      const I = COCO[side], sh = pt(k, I.sh), hip = pt(k, I.hip), wr = pt(k, I.wr);
      const len = Math.hypot(wr[0] - sh[0], wr[1] - sh[1]);
      const mid = (k[5][0] + k[6][0]) / 2, out = Math.sign(sh[0] - mid) || 1;
      const ba = unit(sub(hip, sh));
      const d1 = rot(ba, THRESH.arms), d2 = rot(ba, -THRESH.arms), d = d1[0] * out >= d2[0] * out ? d1 : d2;
      return [sh[0] + d[0] * len, sh[1] + d[1] * len];
    },
    scene(f) {
      const k = f.kpts, m = f.m, I = COCO[this.side];
      if (![I.sh, I.hip, I.wr].every(i => ok(k, i))) return null;
      const sh = pt(k, I.sh), wr = pt(k, I.wr), T = this.armTarget(k, this.side);
      const ang = this.side === 'L' ? m.armL : m.armR, reached = ang >= THRESH.arms;
      const sc = {
        cur: [sh, wr], tgt: [sh, T], reached, vertex: sh, arcTo: [wr, T], tgtEnd: T,
        dots: [{ p: sh }, { p: wr }], more: [],
        labels: {
          cur: { text: `지금 ${deg(ang)}`, at: wr, dir: unit(sub(wr, sh)) },
          tgt: { text: `목표 ${deg(THRESH.arms)}${reached ? '+ ✓' : '+'}`, at: T, dir: unit(sub(T, sh)) },
        },
      };
      const o = this.side === 'L' ? 'R' : 'L', J = COCO[o];
      if ([J.sh, J.hip, J.wr].every(i => ok(k, i))) {
        const sh2 = pt(k, J.sh), wr2 = pt(k, J.wr), T2 = this.armTarget(k, o);
        sc.more.push({ cur: [sh2, wr2], tgt: [sh2, T2], reached: (o === 'L' ? m.armL : m.armR) >= THRESH.arms, vertex: sh2, arcTo: [wr2, T2], tgtEnd: T2 });
        sc.dots.push({ p: sh2 }, { p: wr2 });
      }
      if (ok(k, 15) && ok(k, 16)) {
        const den = Math.max(m.shoulderW, m.torso * .5), y = Math.max(k[15][1], k[16][1]) + 6;
        const xl = m.centerX - THRESH.feet * den / 2, xr = m.centerX + THRESH.feet * den / 2, good = m.ankleW >= THRESH.feet * den;
        sc.ex = { a: [xl, y], b: [xr, y], reached: good };
        sc.labels.ex = { text: `발 간격 ${THRESH.feet}배${good ? ' ✓' : ''}`, at: [m.centerX, y], dir: [0, 1], done: good };
      }
      return sc;
    },
  };

  /* ---------- 그리기 ---------- */
  const rgba = (rgb, a) => `rgba(${rgb},${a})`;
  const stroke = (ctx, a, b, rgb, w, geo) => {
    const [x1, y1] = geo.map(a[0], a[1]), [x2, y2] = geo.map(b[0], b[1]);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
    ctx.strokeStyle = rgba(C.under, .5); ctx.lineWidth = w + 2.6; ctx.stroke();
    ctx.strokeStyle = rgba(rgb, 1); ctx.lineWidth = w; ctx.stroke();
  };
  const dot = (ctx, geo, p, rgb, r) => {
    const [x, y] = geo.map(p[0], p[1]);
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7);
    ctx.fillStyle = rgba(rgb, 1); ctx.fill();
    ctx.strokeStyle = rgba(C.under, .7); ctx.lineWidth = 1.6; ctx.stroke();
  };

  // 판정선(목표) + 끝 고리 + 추적선과 판정선 사이의 짧은 호. 판정선은 추적선보다 굵어서, 닿으면 흰 선 둘레가 초록으로 보인다.
  const drawGoal = (ctx, geo, p) => {
    const goal = p.reached ? C.done : C.goal;
    stroke(ctx, p.tgt[0], p.tgt[1], goal, 4.2, geo);
    if (p.tgtEnd) {
      const [x, y] = geo.map(p.tgtEnd[0], p.tgtEnd[1]);
      ctx.beginPath(); ctx.arc(x, y, 5.5, 0, 7); ctx.fillStyle = rgba(C.under, .55); ctx.fill();
      ctx.strokeStyle = rgba(goal, 1); ctx.lineWidth = 2.4; ctx.stroke();
    }
    if (p.vertex && p.arcTo) {
      const [vx, vy] = geo.map(p.vertex[0], p.vertex[1]);
      const a1 = Math.atan2(p.arcTo[0][1] - p.vertex[1], p.arcTo[0][0] - p.vertex[0]);
      const a2 = Math.atan2(p.arcTo[1][1] - p.vertex[1], p.arcTo[1][0] - p.vertex[0]);
      let d = a2 - a1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      const len = Math.hypot(p.cur[1][0] - p.cur[0][0], p.cur[1][1] - p.cur[0][1]) * geo.s;
      const r = Math.max(16, Math.min(46, len * .3));
      if (Math.abs(d) > .035) {
        ctx.beginPath(); ctx.arc(vx, vy, r, a1, a1 + d, d < 0);
        ctx.strokeStyle = rgba(C.under, .45); ctx.lineWidth = 3.8; ctx.stroke();
        ctx.strokeStyle = rgba(goal, 1); ctx.lineWidth = 1.6; ctx.stroke();
      }
    }
  };

  V2.drawGuide = (ctx, geo, sc) => {
    if (!sc) return;
    const parts = [sc, ...(sc.more || [])];
    ctx.save();
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const p of parts) drawGoal(ctx, geo, p);
    if (sc.ex) {                                                   // 점핑잭 발 간격 눈금
      const exc = sc.ex.reached ? C.done : C.goal;
      const [lx, ly] = geo.map(sc.ex.a[0], sc.ex.a[1]), [rx, ry] = geo.map(sc.ex.b[0], sc.ex.b[1]);
      ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(rx, ry); ctx.moveTo(lx, ly - 7); ctx.lineTo(lx, ly + 7); ctx.moveTo(rx, ry - 7); ctx.lineTo(rx, ry + 7);
      ctx.strokeStyle = rgba(C.under, .5); ctx.lineWidth = 5.6; ctx.stroke();
      ctx.strokeStyle = rgba(exc, 1); ctx.lineWidth = 3; ctx.stroke();
    }
    // 추적선(지금): 흰색, 판정선 위에
    for (const p of parts) stroke(ctx, p.cur[0], p.cur[1], C.track, 2.4, geo);
    for (const d of sc.dots) dot(ctx, geo, d.p, d.bad ? C.bad : C.track, 4.4);
    ctx.restore();
  };
})();
