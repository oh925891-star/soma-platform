// feedback.js - 화면 피드백(카운터·단계·자세 메시지·오버레이·디버그 패널) + 한국어 음성 안내
// selectCue / createCueState 는 DOM 없이 동작하는 순수 함수라 Node 에서 테스트할 수 있다.

import { faultCatalog, faultSegmentsFor } from './faults.js';
import { SKELETON_EDGES, LM } from './geometry.js';

export const FEEDBACK_CONFIG = {
  repeatWindowReps: 2,   // 같은 안내는 2회 이내에 다시 말하지 않는다
  persistReps: 3,        // 단, 같은 실수가 연속 3회 이어지면 다시 말한다
  positiveEvery: 3,      // 지적 없는 회차가 이만큼 쌓일 때마다 칭찬 한 번
  positiveText: '좋은 자세예요, 그대로 이어 가세요',
  highlightMs: 2500,     // 1회 끝난 뒤 문제 부위를 빨갛게 보여 주는 시간
  speechRate: 1.0,
};

export const PHASE_LABEL = {
  STANDING: '서 있기',
  DESCENDING: '내려가는 중',
  BOTTOM: '바닥',
  ASCENDING: '올라오는 중',
};

// ---------------------------------------------------------------------------
// 안내 문구 선택 (순수 함수)
// ---------------------------------------------------------------------------
export function createCueState() {
  return { lastSpoken: {}, streak: {}, cleanCount: 0 };
}

/**
 * 한 회차가 끝났을 때 "말할" 안내를 최대 하나 고른다.
 * 동작별 faults 목록의 순서가 안내 우선순위다.
 * 반환: { type: 'fault'|'positive', id?, text } 또는 null
 */
export function selectCue(rep, st, cfg = FEEDBACK_CONFIG) {
  if (rep.held) {
    st.cleanCount = 0;
    st.streak = {};
    return { type: 'held', text: screenCue(rep).text };
  }
  const { order, byId, exercise } = faultCatalog(rep.exercise);
  for (const id of order) st.streak[id] = rep.faults.includes(id) ? (st.streak[id] || 0) + 1 : 0;

  for (const id of order) {
    if (!rep.faults.includes(id)) continue;
    const last = st.lastSpoken[id];
    const recent = last != null && rep.index - last <= cfg.repeatWindowReps;
    if (!recent || st.streak[id] >= cfg.persistReps) {
      st.lastSpoken[id] = rep.index;
      if (recent) st.streak[id] = 0; // 지속 안내를 한 뒤에는 다시 3회 쌓여야 반복
      return { type: 'fault', id, text: byId[id].cue };
    }
  }

  const clean = rep.faults.every((id) => id === 'heel'); // 뒤꿈치는 참고라 칭찬을 막지 않는다
  if (clean) {
    st.cleanCount += 1;
    if (st.cleanCount >= cfg.positiveEvery) {
      st.cleanCount = 0;
      return { type: 'positive', text: (cfg !== FEEDBACK_CONFIG && cfg.positiveText) || exercise.positiveText || FEEDBACK_CONFIG.positiveText };
    }
  }
  return null;
}

/** 화면에 띄울 안내 (말하기 규칙과 별개로 항상 가장 중요한 지적 하나를 보여 준다) */
export function screenCue(rep) {
  if (rep.held) return { kind: 'note', text: `${rep.reason || '잘 안 보여요'}. 이번 회차 자세 판정을 보류해요` };
  if (rep.faults.length) {
    const f = faultCatalog(rep.exercise).byId[rep.faults[0]];
    return { kind: rep.faults[0] === 'heel' ? 'note' : 'warn', text: f.cue };
  }
  return { kind: 'good', text: '좋은 자세예요' };
}

// ---------------------------------------------------------------------------
// 음성
// ---------------------------------------------------------------------------
let cachedVoice = null;
function pickKoreanVoice() {
  if (!('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (cachedVoice && voices.includes(cachedVoice)) return cachedVoice;
  cachedVoice = voices.find((v) => v.lang && v.lang.toLowerCase().replace('_', '-') === 'ko-kr')
    || voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('ko')) || null;
  return cachedVoice;
}

export function voiceSupported() { return typeof window !== 'undefined' && 'speechSynthesis' in window; }

// ---------------------------------------------------------------------------
// 화면 피드백 컨트롤러
// els: { repCount, phase, cue, score, scoreLabel, warnings, voiceBtn }
// ---------------------------------------------------------------------------
export function createFeedback(els, cfg = FEEDBACK_CONFIG, exerciseId) {
  let voiceOn = true;
  let cueState = createCueState();
  let highlight = { ids: [], until: 0, side: 'L', view: 'SIDE' };

  const setText = (el, text) => { if (el && el.textContent !== text) el.textContent = text; };

  function speak(text) {
    if (!voiceOn || !voiceSupported()) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ko-KR';
    u.rate = cfg.speechRate;
    const v = pickKoreanVoice();
    if (v) u.voice = v;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  }

  function setVoice(on) {
    voiceOn = !!on;
    if (!voiceOn && voiceSupported()) window.speechSynthesis.cancel();
    if (els.voiceBtn) {
      els.voiceBtn.setAttribute('aria-pressed', String(voiceOn));
      els.voiceBtn.textContent = voiceOn ? '음성 안내 켬' : '음성 안내 끔';
    }
  }

  function setCue(kind, text) {
    if (!els.cue) return;
    setText(els.cue, text);
    els.cue.dataset.kind = kind;
  }

  return {
    setVoice,
    isVoiceOn: () => voiceOn,
    speak,
    /** 설정 단계 안내 (사람 없음, 전신 안 보임, 보정 중 …) */
    setStatus(text, kind = 'info') { setCue(kind, text); },
    setPhase(phase) { setText(els.phase, faultCatalog(exerciseId).exercise.phaseLabels?.[phase] ?? PHASE_LABEL[phase] ?? phase); if (els.phase) els.phase.dataset.phase = phase; },
    setCount(n) { setText(els.repCount, String(n)); },
    setLiveWarnings(list) {
      if (!els.warnings) return;
      const key = list.map((w) => w.id).join(',');
      if (els.warnings.dataset.key === key) return;
      els.warnings.dataset.key = key;
      els.warnings.replaceChildren(...list.map((w) => {
        const li = document.createElement('li');
        li.textContent = w.label;
        li.dataset.fault = w.id;
        return li;
      }));
    },
    /** 1회 완료 시 호출 */
    onRep(rep, nowMs = performance.now()) {
      setText(els.repCount, String(rep.index));
      setText(els.score, rep.held ? '-' : String(rep.score));
      const grade = faultCatalog(rep.exercise).exercise.gradeLabels?.[rep.depthGrade];
      if (els.scoreLabel) setText(els.scoreLabel, rep.held ? '판정 보류' : grade ? '깊이 ' + grade : '');
      const sc = screenCue(rep);
      setCue(sc.kind, sc.text);
      highlight = { ids: rep.held ? [] : rep.faults.slice(), until: nowMs + cfg.highlightMs, side: rep.side, view: rep.view };
      const spoken = selectCue(rep, cueState, cfg);
      if (spoken) speak(spoken.text);
      return spoken;
    },
    finishSet(summaryText) { speak(summaryText); },
    getHighlight(nowMs = performance.now()) { return nowMs < highlight.until ? highlight : null; },
    reset() {
      cueState = createCueState();
      highlight = { ids: [], until: 0, side: 'L', view: 'SIDE' };
      setText(els.repCount, '0'); setText(els.score, '-'); if (els.scoreLabel) setText(els.scoreLabel, '');
      setCue('info', '');
      if (els.warnings) { els.warnings.replaceChildren(); els.warnings.dataset.key = ''; }
      if (voiceSupported()) window.speechSynthesis.cancel();
    },
  };
}

// ---------------------------------------------------------------------------
// 캔버스 오버레이
// ---------------------------------------------------------------------------
const COLORS = {
  good: '#22c55e', warn: '#f59e0b', bad: '#ef4444', line: 'rgba(255,255,255,0.85)', dim: 'rgba(160,160,160,0.6)',
};

function outlinedText(ctx, text, x, y, size) {
  ctx.font = `700 ${size}px "Pretendard", "Noto Sans KR", system-ui, sans-serif`;
  ctx.lineWidth = Math.max(3, size / 4);
  ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  ctx.lineJoin = 'round';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = '#fff';
  ctx.fillText(text, x, y);
}

/**
 * o: { frame, mirrored, liveMetrics, warnings, highlight, side, view, minVisibility }
 * canvas 크기는 영상 해상도와 같게 맞춰 두고 CSS 로 늘린다. 거울 모드는 x 좌표만 뒤집어 그린다(글자는 뒤집히지 않음).
 */
export function drawOverlay(ctx, W, H, o) {
  ctx.clearRect(0, 0, W, H);
  const f = o.frame;
  if (!f) return;
  const T = o.minVisibility ?? 0.5;
  const X = (x) => (o.mirrored ? 1 - x : x) * W;
  const Y = (y) => y * H;
  const lw = Math.max(2, W / 320);
  const fs = Math.max(12, W / 48);
  const lm = f.lm;
  const rel = (i) => lm[i] && lm[i].v >= T;

  // 빨갛게 칠할 선분
  const hot = new Set();
  const hotIds = new Set([...(o.warnings || []).map((w) => w.id)]);
  if (o.highlight) o.highlight.ids.forEach((id) => hotIds.add(id));
  const sideForSeg = o.highlight ? o.highlight.side : o.side;
  for (const id of hotIds) {
    const segs = (o.warnings || []).find((w) => w.id === id)?.segments || faultSegmentsFor(o.exercise, id, sideForSeg, o.view);
    for (const [a, b] of segs) hot.add(a < b ? a + '-' + b : b + '-' + a);
  }

  // 깊이 기준선: 무릎 높이. 엉덩이가 이 선까지 내려가면 평행.
  if (faultCatalog(o.exercise).id === 'squat' && o.view && o.view !== 'FRONT') {
    const S = o.side === 'R' ? { hip: LM.R_HIP, knee: LM.R_KNEE } : { hip: LM.L_HIP, knee: LM.L_KNEE };
    if (rel(S.hip) && rel(S.knee)) {
      const y = Y(lm[S.knee].y);
      const below = lm[S.hip].y >= lm[S.knee].y;
      ctx.save();
      ctx.setLineDash([lw * 3, lw * 3]);
      ctx.lineWidth = lw;
      ctx.strokeStyle = below ? COLORS.good : COLORS.warn;
      ctx.beginPath();
      const cx = X(lm[S.knee].x);
      ctx.moveTo(Math.max(0, cx - W * 0.28), y);
      ctx.lineTo(Math.min(W, cx + W * 0.28), y);
      ctx.stroke();
      ctx.restore();
      ctx.textBaseline = 'bottom';
      outlinedText(ctx, below ? '평행 기준 (통과)' : '평행 기준', Math.max(4, cx - W * 0.28), y - 4, fs * 0.8);
    }
  }

  // 뼈대
  ctx.lineCap = 'round';
  for (const [a, b] of SKELETON_EDGES) {
    if (!lm[a] || !lm[b]) continue;
    const ok = rel(a) && rel(b);
    const key = a < b ? a + '-' + b : b + '-' + a;
    ctx.beginPath();
    ctx.setLineDash(ok ? [] : [lw * 2, lw * 2]);
    ctx.lineWidth = hot.has(key) ? lw * 2.4 : lw;
    ctx.strokeStyle = hot.has(key) ? COLORS.bad : ok ? COLORS.line : COLORS.dim;
    ctx.moveTo(X(lm[a].x), Y(lm[a].y));
    ctx.lineTo(X(lm[b].x), Y(lm[b].y));
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // 관절 (신뢰도 색)
  for (const i of [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32]) {
    const p = lm[i];
    if (!p) continue;
    ctx.beginPath();
    ctx.fillStyle = p.v >= T ? COLORS.good : p.v >= 0.3 ? COLORS.warn : COLORS.bad;
    ctx.arc(X(p.x), Y(p.y), lw * 1.9, 0, Math.PI * 2);
    ctx.fill();
  }

  // 각도 라벨
  const m = o.liveMetrics;
  if (m) {
    ctx.textBaseline = 'middle';
    const off = fs * 0.9;
    const label = (idx, text) => {
      if (!rel(idx) || text == null) return;
      outlinedText(ctx, text, X(lm[idx].x) + off, Y(lm[idx].y), fs);
    };
    if (o.view === 'FRONT') {
      if (m.kneeL != null) label(LM.L_KNEE, Math.round(m.kneeL) + '°');
      if (m.kneeR != null) label(LM.R_KNEE, Math.round(m.kneeR) + '°');
    } else {
      const k = o.side === 'R' ? LM.R_KNEE : LM.L_KNEE;
      const h = o.side === 'R' ? LM.R_HIP : LM.L_HIP;
      if (m.kneeAngle != null) label(k, '무릎 ' + Math.round(m.kneeAngle) + '°');
      if (m.hipAngle != null) label(h, '엉덩이 ' + Math.round(m.hipAngle) + '°');
    }
  }
}

// ---------------------------------------------------------------------------
// 디버그 패널
// ---------------------------------------------------------------------------
const f0 = (v, d = 0) => (v == null || !Number.isFinite(v) ? '-' : v.toFixed(d));
const STATE_KO = { active: '켜짐', off: '꺼짐', skipped: '건너뜀' };

/** el 안을 디버그 정보 표로 다시 그린다 */
export function renderDebug(el, d) {
  const { exercise } = faultCatalog(d.exercise);
  const m = d.liveMetrics || {};
  const rows = [];
  const add = (k, v) => rows.push(`<tr><th>${k}</th><td>${v}</td></tr>`);
  add('설정 상태', d.setupState || '-');
  add('동작 단계', exercise.phaseLabels?.[d.phase] ?? PHASE_LABEL[d.phase] ?? d.phase ?? '-');
  add('카메라 방향', d.view ? `${d.viewLabel || d.view}${d.ratio != null ? ' (비율 ' + d.ratio.toFixed(2) + ')' : ''}` : '-');
  add('사용하는 쪽', d.view === 'FRONT' ? '양쪽' : m.side ? (m.side === 'L' ? '왼쪽' : '오른쪽') : '-');
  add('카메라 해상도', d.camera ? d.camera.label : '-');
  add('FPS / 추론', `${f0(d.fps, 1)} fps / ${f0(d.inferMs, 0)} ms (${d.delegate || '-'})`);
  add('무릎각 (월드 3D)', `${f0(m.kneeAngle)}°` + (d.view === 'FRONT' ? ` (왼 ${f0(m.kneeL)}° / 오 ${f0(m.kneeR)}°)` : ''));
  add('엉덩이각', `${f0(m.hipAngle)}°`);
  if (exercise.id === 'squat') {
    add('허벅지 각도 (이미지)', `${f0(m.thigh)}°`);
    add('상체 / 정강이 기울기', `${f0(m.torso)}° / ${f0(m.shin)}°`);
    add('엉덩이 내려감', m.hipDrop == null ? '-' : (m.hipDrop * 100).toFixed(1) + '% (다리 길이 대비)');
    add('무릎/발목 너비 비율', f0(m.kneeRatio, 2));
  }
  if (d.calibration) {
    const c = d.calibration;
    if (exercise.id !== 'squat') add('기준 자세 신호', f0(c.restSignal, 1));
    else add('보정값', `서 있는 무릎각 ${f0(c.kneeAngle)}°, 다리 ${f0(c.legLength, 3)}, 몸통 ${f0(c.torsoLength, 3)}, 어깨 ${f0(c.shoulderWidth, 3)}, 무릎/발목 ${f0(c.kneeAnkleRatio, 2)}`);
  }
  if (m.checks) {
    const catalog = faultCatalog(d.exercise);
    const items = catalog.order.filter((id) => m.checks[id]).map((id) => {
      const c = m.checks[id];
      return `<li data-state="${c.state}"><b>${catalog.byId[id].label}</b> ${STATE_KO[c.state]}${c.reason ? ' - ' + c.reason : ''}</li>`;
    });
    add('검사', `<ul class="chk">${items.join('')}</ul>`);
  }
  if (d.frame) {
    const names = { 0: '코', 11: '왼어깨', 12: '오어깨', 23: '왼엉덩이', 24: '오엉덩이', 25: '왼무릎', 26: '오무릎', 27: '왼발목', 28: '오발목', 29: '왼뒤꿈치', 30: '오뒤꿈치', 31: '왼발끝', 32: '오발끝' };
    const vis = Object.entries(names).map(([i, n]) => {
      const v = d.frame.lm[i]?.v ?? 0;
      return `<span class="v ${v >= 0.5 ? 'ok' : v >= 0.3 ? 'mid' : 'low'}">${n} ${v.toFixed(2)}</span>`;
    });
    add('가시성', `<div class="vis">${vis.join('')}</div>`);
  }
  el.innerHTML = `<table>${rows.join('')}</table>`;
}
