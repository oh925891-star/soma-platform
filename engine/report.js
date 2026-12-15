// report.js - 세트 요약 (집계는 순수 함수, 표 그리기만 DOM 사용)

import { GOOD_REP_SCORE } from './core/defaults.js';
import { faultCatalog } from './faults.js';

/** 회차 배열 -> 요약. 동작은 회차의 exercise id 로 정한다(없으면 스쿼트). */
export function summarize(reps, cfg = faultCatalog(reps[0]?.exercise).exercise) {
  const { order, byId } = faultCatalog(reps[0]?.exercise);
  const total = reps.length;
  const heldCount = reps.filter((r) => r.held).length;
  const evaluated = reps.filter((r) => !r.held && Number.isFinite(r.score));
  const evaluatedCount = evaluated.length;
  const avgScore = evaluatedCount ? evaluated.reduce((s, r) => s + r.score, 0) / evaluatedCount : null;
  const goodCount = evaluated.filter((r) => r.score >= (cfg.goodRepScore ?? GOOD_REP_SCORE)).length;
  const faultCounts = {};
  for (const r of evaluated) for (const id of r.faults) faultCounts[id] = (faultCounts[id] || 0) + 1;
  let topFault = null;
  for (const id of order) { // 동률이면 우선순위가 높은 실수를 보여 준다
    const n = faultCounts[id] || 0;
    if (n > 0 && (!topFault || n > topFault.count)) topFault = { id, label: byId[id].label, count: n };
  }
  return { total, heldCount, evaluatedCount, avgScore, goodCount, goodRatio: evaluatedCount ? goodCount / evaluatedCount : null, topFault, faultCounts };
}

/** 세트 종료 때 읽어 줄 한 줄 */
export function summaryText(s) {
  if (!s.total) return '완료한 횟수가 없어요';
  const held = s.heldCount ? ` ${s.heldCount}회는 잘 안 보이거나 이 각도에서 확인하기 어려워 자세 판정을 보류했어요.` : '';
  if (s.avgScore == null) return `수고하셨어요. 총 ${s.total}회. 자세를 판정한 회차가 없어요.${held}`;
  const fault = s.topFault ? `가장 잦은 실수는 ${s.topFault.label}이에요` : '눈에 띄는 실수가 없었어요';
  return `수고하셨어요. 총 ${s.total}회, 평균 ${Math.round(s.avgScore)}점. ${fault}${held}`;
}

const fmt = (v, d = 0) => (v == null || !Number.isFinite(v) ? '-' : v.toFixed(d));
const sec = (ms) => (ms == null ? '-' : (ms / 1000).toFixed(1) + '초');

function el(tag, text, cls) {
  const e = document.createElement(tag);
  if (text != null) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}

/** container 안에 요약 카드 + 회차 표를 그린다 */
export function renderReport(container, reps, { finished = false, cfg = faultCatalog(reps[0]?.exercise).exercise } = {}) {
  const s = summarize(reps, cfg);
  const { id, exercise, byId } = faultCatalog(reps[0]?.exercise);
  const squat = id === 'squat', goodRepScore = cfg.goodRepScore ?? GOOD_REP_SCORE;
  container.replaceChildren();

  const cards = el('div', null, 'sum-cards');
  const card = (label, value, sub) => {
    const c = el('div', null, 'sum-card');
    c.append(el('span', label, 'sum-label'), el('strong', value, 'sum-value'));
    if (sub) c.append(el('span', sub, 'sum-sub'));
    return c;
  };
  cards.append(
    card('총 횟수', s.total + '회'),
    card('평균 점수', s.avgScore == null ? '-' : Math.round(s.avgScore) + '점', s.heldCount ? `${s.heldCount}회 판정 보류` : ''),
    card('좋은 자세 비율', s.goodRatio == null ? '-' : Math.round(s.goodRatio * 100) + '%', s.evaluatedCount ? `${s.goodCount}/${s.evaluatedCount}회 (${goodRepScore}점 이상)` : ''),
    card('가장 잦은 실수', s.topFault ? s.topFault.label : s.evaluatedCount ? '없음' : '-', s.topFault ? s.topFault.count + '회' : ''),
  );
  container.append(cards);

  if (finished) container.append(el('p', '세트가 종료되었어요. "초기화"를 누르면 새 세트를 시작해요.', 'report-note'));

  if (!reps.length) {
    container.append(el('p', '아직 완료한 횟수가 없어요. 준비가 끝나면 운동을 시작해 보세요.', 'empty'));
    return s;
  }

  const wrap = el('div', null, 'table-wrap');
  const table = el('table', null, 'rep-table');
  const head = el('tr');
  // 스쿼트 지표(깊이·무릎각·상체)는 스쿼트에만 있다. 다른 동작은 공통 지표(소요 시간)만 보여 준다.
  for (const h of squat ? ['회차', '점수', '깊이', '최소 무릎각', '상체 기울기', '내려가기 / 올라오기', '지적 사항'] : ['회차', '점수', '소요 시간', '지적 사항']) head.append(el('th', h));
  const thead = el('thead');
  thead.append(head);
  table.append(thead);
  const body = el('tbody');
  for (const r of reps) {
    const tr = el('tr');
    const scoreCell = el('td', r.held ? '-' : String(r.score), 'score ' + (r.held ? '' : r.score >= goodRepScore ? 'good' : r.score >= 60 ? 'mid' : 'low'));
    const depthTxt = r.held ? '-' : (exercise.gradeLabels?.[r.depthGrade] || '-') + (r.bottomThigh != null ? ` (허벅지 ${fmt(r.bottomThigh)}°)` : '');
    const faults = r.held ? (r.reason ? r.reason + ', 판정 보류' : '잘 안 보여 판정 보류') : r.faults.length ? r.faults.map((id) => byId[id].label).join(', ') : '없음';
    const faultCell = el('td', faults, r.faults.length ? 'faults' : 'faults none');
    if (squat) tr.append(
      el('td', String(r.index)),
      scoreCell,
      el('td', depthTxt),
      el('td', fmt(r.minKnee) + '°'),
      el('td', r.maxTorso == null ? '-' : fmt(r.maxTorso) + '°'),
      el('td', `${sec(r.descentMs)} / ${sec(r.ascentMs)}`),
      faultCell,
    );
    else tr.append(el('td', id === 'side-lunge' && ['L', 'R'].includes(r.side) ? r.index + (r.side === 'L' ? ' (왼쪽)' : ' (오른쪽)') : String(r.index)), scoreCell, el('td', sec(r.durationMs)), faultCell);
    body.append(tr);
  }
  table.append(body);
  wrap.append(table);
  container.append(wrap);
  return s;
}
