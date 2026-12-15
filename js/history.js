import { renderShell, initDialogs, initAccessibleForms, showToast } from './shell.js';
import {
  initStore, saveProfile,
  getWorkoutSessions,
  getMealRecords,
  deleteMealRecord,
  getWeightHistory,
  addWeightEntry,
  getProfile,
  computeNutritionTargets,
  toLocalDateKey,
  formatRelativeDateLabel,
} from './store.js';
import { getExercise, reportUrl } from './exercises.js';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const $ = (id) => document.getElementById(id);

const state = {
  year: 2026,
  month: 11, // 0부터 시작: 11 = 12월
  selectedKey: '',
  metric: 'posture',
  byDay: new Map(),
  weights: [],
  proteinTarget: 0,
  mealToDelete: null,
};

function esc(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const fmt = (n, digits = 0) => Number(n || 0).toLocaleString('ko-KR', { maximumFractionDigits: digits, minimumFractionDigits: digits });

function parseKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function keyOf(y, m, d) {
  return toLocalDateKey(new Date(y, m, d));
}

function longDate(key) {
  const d = parseKey(key);
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEKDAYS[d.getDay()]}요일`;
}

function shortDate(key) {
  const d = parseKey(key);
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

const todayKey = () => toLocalDateKey(new Date());

/* ── 데이터 묶기 ── */
const mealProtein = (m) => Number(m?.netMacros?.protein ?? m?.macros?.protein) || 0;
const mealKcal = (m) => Number(m?.netKcal ?? m?.consumedKcal ?? m?.initialKcal) || 0;
const mealDateKey = (m) => m.dateKey || toLocalDateKey(m.timestamp);
const sessionDateKey = (s) => s.dateKey || toLocalDateKey(s.endedAt);

function rebuildIndex() {
  const byDay = new Map();
  const bucket = (key) => {
    if (!byDay.has(key)) byDay.set(key, { sessions: [], meals: [], weight: null });
    return byDay.get(key);
  };
  for (const s of getWorkoutSessions()) {
    const k = sessionDateKey(s);
    if (k) bucket(k).sessions.push(s);
  }
  for (const m of getMealRecords()) {
    const k = mealDateKey(m);
    if (k) bucket(k).meals.push(m);
  }
  state.weights = getWeightHistory();
  for (const w of state.weights) bucket(w.dateKey).weight = w;
  for (const day of byDay.values()) {
    day.sessions.sort((a, b) => new Date(a.endedAt) - new Date(b.endedAt));
    day.meals.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  }
  state.byDay = byDay;
  state.proteinTarget = computeNutritionTargets(getProfile()).proteinG;
}

function dayInfo(key) {
  return state.byDay.get(key) || { sessions: [], meals: [], weight: null };
}

function hasRecord(info) {
  return info.sessions.length > 0 || info.meals.length > 0 || Boolean(info.weight);
}

/* ── 월력 ── */
function renderCalendar(focusSelected = false) {
  const { year, month } = state;
  $('cal-month').textContent = `${year}년 ${month + 1}월`;
  $('protein-ref').textContent = '(' + state.proteinTarget + 'g)';
  const body = $('cal-body');
  body.textContent = '';

  const firstWd = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  const today = todayKey();
  const selectedInView = state.selectedKey.startsWith(`${year}-${String(month + 1).padStart(2, '0')}-`);
  const rovingKey = selectedInView ? state.selectedKey : keyOf(year, month, 1);

  let row = null;
  const totalCells = Math.ceil((firstWd + days) / 7) * 7;
  for (let i = 0; i < totalCells; i += 1) {
    if (i % 7 === 0) {
      row = document.createElement('div');
      row.className = 'cal-row';
      row.setAttribute('role', 'row');
      body.appendChild(row);
    }
    const dayNum = i - firstWd + 1;
    if (dayNum < 1 || dayNum > days) {
      const blank = document.createElement('span');
      blank.className = 'cal-cell is-blank'; blank.textContent = new Date(year, month, dayNum).getDate();
      blank.setAttribute('role', 'gridcell');
      row.appendChild(blank);
      continue;
    }
    const key = keyOf(year, month, dayNum);
    const info = dayInfo(key);
    const protein = info.meals.reduce((s, m) => s + mealProtein(m), 0);
    const proteinMet = info.meals.length > 0 && state.proteinTarget > 0 && protein >= state.proteinTarget;

    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'cal-cell';
    cell.setAttribute('role', 'gridcell');
    cell.dataset.key = key;
    cell.tabIndex = key === rovingKey ? 0 : -1;
    cell.setAttribute('aria-selected', String(key === state.selectedKey));
    if (key === today) {
      cell.classList.add('is-today');
      cell.setAttribute('aria-current', 'date');
    }
    if (hasRecord(info)) cell.classList.add('has-record');
    if (info.sessions.length) cell.classList.add('has-workout');
    if (info.meals.length) cell.classList.add('has-meal');

    const parts = [`<span class="cal-day">${dayNum}</span>`];
    const labelParts = [`${month + 1}월 ${dayNum}일 ${WEEKDAYS[(firstWd + dayNum - 1) % 7]}요일`];
    if (key === today) labelParts.push('오늘');
    if (info.sessions.length) {
      parts.push(`<span class="cal-line is-sets">${info.sessions.length}세트</span>`);
      labelParts.push(`운동 ${info.sessions.length}세트`);
    }
    if (info.meals.length) {
      const energy = info.meals.reduce((s,m)=>s+mealKcal(m),0);
      parts.push('<span class="cal-line">'+fmt(energy)+'</span><span class="cal-protein">단 '+fmt(protein)+'g</span>');
      labelParts.push(fmt(energy)+'kcal, 단백질 '+fmt(protein)+'g');
      labelParts.push(`식사 ${info.meals.length}끼`);
    }
    if(info.weight && !info.meals.length) parts.push('<span class="weigh-in">'+fmt(info.weight.weightKg,1)+'kg</span>');
    if (proteinMet) {
      cell.classList.add('met-goal');
      parts.push('<b class="cal-p" aria-hidden="true">P</b>');
      labelParts.push('단백질 목표 달성');
    }
    if (info.weight && !info.sessions.length && !info.meals.length) labelParts.push('체중만 기록');
    if (!hasRecord(info)) labelParts.push('기록 없음');
    cell.setAttribute('aria-label', labelParts.join(', '));
    cell.innerHTML = parts.join('');
    cell.addEventListener('click', () => selectDate(key));
    row.appendChild(cell);
  }

  if (focusSelected) {
    body.querySelector(`[data-key="${state.selectedKey}"]`)?.focus();
  }
}

function moveSelection(deltaDays = 0, deltaMonths = 0) {
  const d = parseKey(state.selectedKey);
  if (deltaMonths) {
    const day = d.getDate();
    const target = new Date(d.getFullYear(), d.getMonth() + deltaMonths, 1);
    const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(day, last));
    selectDate(toLocalDateKey(target), true);
    return;
  }
  d.setDate(d.getDate() + deltaDays);
  selectDate(toLocalDateKey(d), true);
}

function bindCalendarKeys() {
  $('cal-body').addEventListener('keydown', (e) => {
    if (!e.target.closest?.('.cal-cell[data-key]')) return;
    const d = parseKey(state.selectedKey);
    const map = {
      ArrowLeft: () => moveSelection(-1),
      ArrowRight: () => moveSelection(1),
      ArrowUp: () => moveSelection(-7),
      ArrowDown: () => moveSelection(7),
      Home: () => moveSelection(-d.getDay()),
      End: () => moveSelection(6 - d.getDay()),
      PageUp: () => moveSelection(0, -1),
      PageDown: () => moveSelection(0, 1),
    };
    const fn = map[e.key];
    if (!fn) return;
    e.preventDefault();
    fn();
  });
}

function selectDate(key, focus = false) {
  if (!key) return;
  state.selectedKey = key;
  const d = parseKey(key);
  state.year = d.getFullYear();
  state.month = d.getMonth();
  const url = new URL(location.href);
  url.searchParams.set('date', key);
  history.replaceState(null, '', url);
  renderAll(focus);
}

function shiftMonth(delta) {
  const target = new Date(state.year, state.month + delta, 1);
  selectDate(toLocalDateKey(target));
}

/* ── 하루 상세 ── */
function sessionTime(s) {
  const d = new Date(s.endedAt);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
}

function renderDay() {
  const key = state.selectedKey;
  const info = dayInfo(key);
  const rel = formatRelativeDateLabel(key);
  $('day-title').textContent = rel === '오늘' || rel === '어제' ? `${rel} · ${longDate(key)}` : longDate(key);

  const any = hasRecord(info);
  const protein = info.meals.reduce((s, m) => s + mealProtein(m), 0);
  const kcal = info.meals.reduce((s, m) => s + mealKcal(m), 0);
  $('day-count').textContent = info.meals.length ? '식사 '+info.meals.length+'끼' : '식사 미기록';
  const macro = name => info.meals.reduce((s,m)=>s+Number((m.netMacros || m.macros)?.[name] || 0),0);
  const saved = info.meals.reduce((s,m)=>s+(Number(m.savedKcal)||0),0);
  $('day-summary').innerHTML = '<div class="weight-strip">일일 체중 <b>'+(info.weight?fmt(info.weight.weightKg,1)+' kg':'미기록')+'</b></div>'+
    (info.meals.length ? '<div class="daily-intake"><div><strong>'+fmt(kcal)+' kcal</strong>'+(saved?'<b>'+fmt(saved)+' kcal 덜 먹었어요</b>':'')+'</div>'+
    '<p>탄수화물 '+fmt(macro('carbs'))+'g · 단백질 '+fmt(protein)+'g · 지방 '+fmt(macro('fat'))+'g</p>'+
    '<div>일일 단백질 목표 <b>'+fmt(protein)+' / '+state.proteinTarget+'g ('+Math.round(protein/state.proteinTarget*100)+'%)</b></div>'+
    '<progress aria-label="단백질 목표" value="'+protein+'" max="'+state.proteinTarget+'"></progress></div>':'');
  $('block-workout').hidden=!info.sessions.length;
  $('block-meal').hidden=!info.meals.length;
  $('block-weight').hidden=true;
  const empty = $('day-empty');
  empty.hidden = any;
  if (!any) {
    if (key > todayKey()) {
      empty.textContent = '아직 오지 않은 날이에요. 지난 날짜나 오늘을 골라 주세요.';
    } else if (key === todayKey()) {
      empty.innerHTML = '오늘은 아직 기록이 없어요. <a href="meals.html">식사 기록하기</a>로 첫 기록을 남겨 보세요.';
    } else {
      empty.textContent = '이날은 기록이 없어요. + 체중 기록으로 이날 체중을 남길 수 있어요.';
    }
    return;
  }

  /* 운동: 세션마다 자기 리포트로 연결 */
  const wl = $('list-workout');
  wl.textContent = '';
  if (!info.sessions.length) {
    wl.innerHTML = '<li class="row-empty">이날 운동 기록이 없어요. <a href="workout.html">운동 고르기</a></li>';
  }
  for (const s of info.sessions) {
    const ex = getExercise(s.exercise);
    const name = ex?.name || s.exerciseName || s.exercise || '운동';
    const total = Number(s.totalReps) || 0;
    const good = Number(s.goodReps) || 0;
    const meta = [
      sessionTime(s),
      s.view || ex?.view,
      `${total}회 중 ${good}회 바른 자세`,
      Number.isFinite(Number(s.avgScore)) ? `평균 ${s.avgScore}점` : '',
    ].filter(Boolean).join(' · ');
    const li = document.createElement('li');
    li.innerHTML = `
      <a class="session-row" href="${esc(reportUrl(s.sessionId))}">
        <span class="row-main"><span class="row-name">${esc(name)}</span><span class="row-meta">${esc(meta)}</span></span>
        <span class="row-side">리포트 보기</span>
      </a>`;
    wl.appendChild(li);
  }

  /* 식사: 저장 문자열 대신 저장 시각으로 날짜 이름을 다시 계산 */
  const ml = $('list-meal');
  ml.textContent = '';
  if (!info.meals.length) {
    ml.innerHTML = '<li class="row-empty">이날 식사 기록이 없어요. <a href="meals.html">식사 기록하기</a></li>';
  }
  for (const m of info.meals) {
    const label = formatRelativeDateLabel(m.timestamp || m.dateKey, m.mealPeriod || '');
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'meal-row';
    btn.innerHTML = `
      <span class="row-main">
        <span class="row-name">${esc(label)} · ${esc(m.title || '식사')}</span>
        <span class="row-meta">단백질 ${fmt(mealProtein(m))}g${m.savedKcal > 0 ? ` · 남겨서 ${fmt(m.savedKcal)}kcal 덜 먹음` : ''}</span>
      </span>
      <span class="row-side">${fmt(mealKcal(m))}kcal</span>`;
    btn.addEventListener('click', () => openMealDialog(m));
    li.appendChild(btn);
    if(m.dishSummary){const sub=document.createElement('p');sub.className='dish-list';sub.textContent=m.dishSummary;li.append(sub);}
    ml.appendChild(li);
  }

  /* 체중 */
  const wline = $('weight-line');
  const idx = state.weights.findIndex((w) => w.dateKey === key);
  if (idx >= 0) {
    const w = state.weights[idx];
    const prev = state.weights[idx - 1];
    let diffText = '';
    if (prev) {
      const diff = Number((w.weightKg - prev.weightKg).toFixed(1));
      diffText = diff === 0
        ? ` 지난 기록(${shortDate(prev.dateKey)})과 같아요.`
        : ` 지난 기록(${shortDate(prev.dateKey)})보다 ${fmt(Math.abs(diff), 1)}kg ${diff > 0 ? '늘었어요' : '줄었어요'}.`;
    }
    wline.innerHTML = `<strong>${fmt(w.weightKg, 1)}kg</strong>${esc(diffText)}`;
  } else {
    const before = state.weights.filter((w) => w.dateKey < key).pop();
    wline.textContent = before
      ? `이날 체중 기록이 없어요. 그 전 기록은 ${shortDate(before.dateKey)} ${fmt(before.weightKg, 1)}kg이에요.`
      : '이날 체중 기록이 없어요.';
  }
}

/* ── 식사 상세 · 삭제 ── */
function openMealDialog(m) {
  state.mealToDelete = m;
  $('edit-meal').hidden=!(m.items?.length || m.pins?.length);
  $('edit-meal').href='meals.html?record='+encodeURIComponent(m.id);
  const label = formatRelativeDateLabel(m.timestamp || m.dateKey, m.mealPeriod || '');
  $('meal-dialog-title').textContent = m.title || '식사 상세';
  const net = m.netMacros || m.macros || {};
  let listHtml = '';
  if (Array.isArray(m.items) && m.items.length) {
    listHtml = m.items.map((it) => `<li><span>${esc(it.name)}</span><span>${fmt(it.consumedGrams)}/${fmt(it.servingGrams)}g · ${fmt(it.consumedKcal)}kcal</span></li>`).join('');
  } else if (m.dishSummary) {
    listHtml = String(m.dishSummary).split(' · ').map((t) => `<li><span>${esc(t)}</span><span></span></li>`).join('');
  }
  $('meal-dialog-body').innerHTML = `
    <p class="meal-detail-sub">${esc(label)} · ${esc(shortDate(mealDateKey(m)))}</p>
    <p class="meal-detail-kcal">${fmt(mealKcal(m))}kcal 먹음</p>
    <p class="meal-detail-sub">처음 담은 양 ${fmt(m.initialKcal)}kcal · 탄수화물 ${fmt(net.carbs)}g · 단백질 ${fmt(net.protein)}g · 지방 ${fmt(net.fat)}g</p>
    ${listHtml ? `<ul class="meal-detail-list hairline-list">${listHtml}</ul>` : ''}`;
  resetDeleteButton();
  $('meal-dialog').showModal();
}

let armTimer = null;
function resetDeleteButton() {
  clearTimeout(armTimer);
  const btn = $('btn-delete-meal');
  btn.dataset.armed = 'false';
  btn.textContent = '이 기록 지우기';
  $('delete-note').textContent = '';
}

function bindMealDialog() {
  const btn = $('btn-delete-meal');
  btn.addEventListener('click', async () => {
    const m = state.mealToDelete;
    if (!m) return;
    if (btn.dataset.armed !== 'true') {
      btn.dataset.armed = 'true';
      btn.textContent = '지우기 확인';
      $('delete-note').textContent = '한 번 더 누르면 이 식사 기록이 사라져요.';
      clearTimeout(armTimer);
      armTimer = setTimeout(resetDeleteButton, 5000);
      return;
    }
    btn.disabled = true;
    try {
      await deleteMealRecord(m.id);
      $('meal-dialog').close('deleted');
      rebuildIndex();
      renderAll();
      showToast(`${m.title || '식사'} 기록을 지웠어요.`);
    } finally {
      btn.disabled = false;
      resetDeleteButton();
    }
  });
  $('meal-dialog').addEventListener('close', resetDeleteButton);
}

/* ── 체중 기록 ── */
function openWeightDialog() {
  const today = todayKey();
  const dateEl = $('weight-date');
  const kgEl = $('weight-kg');
  dateEl.max = today;
  dateEl.value = state.selectedKey && state.selectedKey <= today ? state.selectedKey : today;
  const sameDay = state.weights.find((w) => w.dateKey === dateEl.value);
  const latest = state.weights[state.weights.length - 1];
  kgEl.value = String(sameDay?.weightKg ?? latest?.weightKg ?? getProfile().weightKg ?? '');
  for (const el of [dateEl, kgEl]) {
    el.classList.remove('user-invalid-fallback');
    el.setAttribute('aria-invalid', 'false');
  }
  updateWeightActions();
  $('weight-dialog').showModal();
}

function bindWeightDialog() {
  $('btn-add-weight').addEventListener('click', openWeightDialog);
  const form = $('weight-form');
  form.addEventListener('input', (e) => {
    if (e.target.validity?.valid) e.target.classList.remove('user-invalid-fallback');
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const dateEl = $('weight-date');
    const kgEl = $('weight-kg');
    let firstBad = null;
    for (const el of [dateEl, kgEl]) {
      const ok = el.checkValidity();
      el.classList.toggle('user-invalid-fallback', !ok);
      el.setAttribute('aria-invalid', String(!ok));
      if (!ok && !firstBad) firstBad = el;
    }
    if (firstBad) {
      firstBad.focus();
      return;
    }
    try {
      const kg = Number(kgEl.value);
      await addWeightEntry(kg, dateEl.value);
      $('weight-dialog').close('saved');
      rebuildIndex();
      selectDate(dateEl.value);
      showToast(`${shortDate(dateEl.value)} 체중 ${fmt(kg, 1)}kg을 저장했어요.`);
    } catch (err) {
      kgEl.classList.add('user-invalid-fallback');
      kgEl.setAttribute('aria-invalid', 'true');
      kgEl.focus();
    }
  });
  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => dialog.close('cancel')));
  }
}

/* ── 추이 차트: 항목마다 자기 축과 단위 ── */
const METRICS = {
  posture: { label: '자세 정확도', unit: '%', tab: 'tt-posture', digits: 0 },
  protein: { label: '단백질 섭취', unit: 'g', tab: 'tt-protein', digits: 0 },
  weight: { label: '체중', unit: 'kg', tab: 'tt-weight', digits: 1 },
};

function metricSeries(metric) {
  const { year, month } = state;
  const days = new Date(year, month + 1, 0).getDate();
  const points = [];
  for (let d = 1; d <= days; d += 1) {
    const key = keyOf(year, month, d);
    const info = dayInfo(key);
    let value = null;
    if (metric === 'posture') {
      const total = info.sessions.reduce((s, x) => s + (Number(x.totalReps) || 0), 0);
      const good = info.sessions.reduce((s, x) => s + (Number(x.goodReps) || 0), 0);
      if (total > 0) value = Math.round((good / total) * 100);
    } else if (metric === 'protein') {
      if (info.meals.length) value = Math.round(info.meals.reduce((s, m) => s + mealProtein(m), 0));
    } else if (info.weight) {
      value = Number(info.weight.weightKg);
    }
    points.push({ day: d, key, value });
  }
  return { days, points };
}

function niceDomain(metric, values) {
  if (metric === 'posture') return { min: 0, max: 100, step: 25 };
  if (metric === 'protein') {
    const top = Math.max(state.proteinTarget, ...values, 10);
    const step = top > 160 ? 50 : top > 80 ? 25 : 20;
    return { min: 0, max: Math.ceil((top * 1.1) / step) * step, step };
  }
  if (!values.length) return { min: 50, max: 80, step: 10 };
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const step = hi - lo > 6 ? 2 : hi - lo > 2 ? 1 : 0.5;
  return { min: Math.floor((lo - step) / step) * step, max: Math.ceil((hi + step) / step) * step, step };
}

const SVGNS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs, parent) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  parent?.appendChild(el);
  return el;
}

function renderChart() {
  const metric = METRICS[state.metric];
  const svg = $('trend-svg');
  const titleEl = $('trend-svg-title');
  svg.textContent = '';
  svg.appendChild(titleEl);
  const W = $('trend-chart').clientWidth || 1312;
  const H = 240;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const m = { l: 52, r: 16, t: 24, b: 32 };
  const pw = W - m.l - m.r;
  const ph = H - m.t - m.b;

  const { days, points } = metricSeries(state.metric);
  const withData = points.filter((p) => p.value != null);
  const dom = niceDomain(state.metric, withData.map((p) => p.value));
  const x = (d) => m.l + ((d - 1) / Math.max(1, days - 1)) * pw;
  const y = (v) => m.t + (1 - (v - dom.min) / (dom.max - dom.min)) * ph;

  // 격자 · y축
  for (let v = dom.min; v <= dom.max + 1e-9; v += dom.step) {
    svgEl('line', { class: 'grid-line', x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }, svg);
    const t = svgEl('text', { class: 'axis-text', x: m.l - 8, y: y(v) + 4, 'text-anchor': 'end' }, svg);
    t.textContent = fmt(v, dom.step < 1 ? 1 : 0);
  }
  const unit = svgEl('text', { class: 'unit-text', x: m.l - 8, y: 12, 'text-anchor': 'end' }, svg);
  unit.textContent = metric.unit;

  // x축 날짜
  const ticks = [1, 5, 10, 15, 20, 25, days].filter((d, i, arr) => arr.indexOf(d) === i && d <= days);
  for (const d of ticks) {
    const t = svgEl('text', { class: 'axis-text', x: x(d), y: H - 8, 'text-anchor': 'middle' }, svg);
    t.textContent = `${state.month + 1}/${d}`;
  }

  // 단백질 목표선
  if (state.metric === 'protein' && state.proteinTarget > 0) {
    svgEl('line', { class: 'goal-line', x1: m.l, x2: W - m.r, y1: y(state.proteinTarget), y2: y(state.proteinTarget) }, svg);
  }

  // 선택 날짜 세로선
  const selPoint = points.find((p) => p.key === state.selectedKey);
  if (selPoint) {
    svgEl('line', { class: 'sel-line', x1: x(selPoint.day), x2: x(selPoint.day), y1: m.t - 8, y2: m.t + ph }, svg);
  }

  const hoverLine = svgEl('line', { class: 'hover-line', x1: 0, x2: 0, y1: m.t, y2: m.t + ph, visibility: 'hidden' }, svg);

  // 계열
  if (withData.length > 1) {
    const d = withData.map((p, i) => `${i ? 'L' : 'M'}${x(p.day).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
    svgEl('path', { class: 'series-line', d }, svg);
  }
  for (const p of withData) {
    svgEl('circle', { class: 'series-dot', cx: x(p.day), cy: y(p.value), r: p.key === state.selectedKey ? 6 : 4 }, svg);
  }

  // 마우스 반응 영역 + 툴팁
  const tip = $('trend-tip');
  const colW = pw / Math.max(1, days - 1);
  for (const p of points) {
    const hit = svgEl('rect', { class: 'hit', x: x(p.day) - colW / 2, y: m.t, width: colW, height: ph }, svg);
    hit.addEventListener('pointerenter', () => {
      hoverLine.setAttribute('x1', x(p.day));
      hoverLine.setAttribute('x2', x(p.day));
      hoverLine.setAttribute('visibility', 'visible');
      tip.textContent = `${shortDate(p.key)} · ${p.value == null ? '기록 없음' : `${fmt(p.value, metric.digits)}${metric.unit}`}`;
      tip.hidden = false;
      const tx = Math.min(W - tip.offsetWidth - 4, Math.max(4, x(p.day) - tip.offsetWidth / 2));
      const ty = p.value == null ? m.t : Math.max(0, y(p.value) - tip.offsetHeight - 12);
      tip.style.transform = `translate(${tx}px, ${ty}px)`;
    });
    hit.addEventListener('pointerleave', () => {
      hoverLine.setAttribute('visibility', 'hidden');
      tip.hidden = true;
    });
    hit.addEventListener('click', () => selectDate(p.key));
  }

  const monthLabel = `${state.year}년 ${state.month + 1}월`;
  titleEl.textContent = `${monthLabel} ${metric.label} 추이, 기록 ${withData.length}일`;
  const note = $('trend-note');
  if (!withData.length) {
    note.textContent = `${monthLabel}에는 ${metric.label} 기록이 없어요.`;
  } else if (state.metric === 'posture') {
    note.textContent = `${monthLabel} 운동한 ${withData.length}일의 바른 자세 회차 비율이에요.`;
  } else if (state.metric === 'protein') {
    note.textContent = `${monthLabel} 식사를 기록한 ${withData.length}일의 단백질이에요. 점선은 하루 목표 ${fmt(state.proteinTarget)}g이에요.`;
  } else {
    note.textContent = `${monthLabel} 체중 기록 ${withData.length}번이에요.`;
  }

  $('trend-th').textContent = `${metric.label} (${metric.unit})`;
  $('trend-tbody').innerHTML = withData.length
    ? withData.map((p) => `<tr><td>${shortDate(p.key)}</td><td>${fmt(p.value, metric.digits)}</td></tr>`).join('')
    : '<tr><td colspan="2">기록 없음</td></tr>';
}

function selectMetric(metric, focus = false) {
  state.metric = metric;
  for (const [id, cfg] of Object.entries(METRICS)) {
    const tab = $(cfg.tab);
    const on = id === metric;
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
    if (on) {
      $('trend-panel').setAttribute('aria-labelledby', cfg.tab);
      if (focus) tab.focus();
    }
  }
  renderChart();
}

function bindTrendTabs() {
  const tabs = Object.values(METRICS).map((c) => $(c.tab));
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => selectMetric(tab.dataset.metric));
    tab.addEventListener('keydown', (e) => {
      const i = tabs.indexOf(tab);
      let next = null;
      if (e.key === 'ArrowRight') next = tabs[(i + 1) % tabs.length];
      else if (e.key === 'ArrowLeft') next = tabs[(i - 1 + tabs.length) % tabs.length];
      else if (e.key === 'Home') next = tabs[0];
      else if (e.key === 'End') next = tabs[tabs.length - 1];
      if (!next) return;
      e.preventDefault();
      selectMetric(next.dataset.metric, true);
    });
  });
}

function renderAll(focus = false) {
  renderCalendar(focus);
  renderDay();
  renderChart();
}

/* ── 시작 ── */
function updateWeightActions(){
  const current=state.weights.find(w=>w.dateKey===$('weight-date').value);
  $('remove-weight').hidden=!current;
  if(current)$('weight-kg').value=current.weightKg;
}
function setupDietTools(){
  $('weight-date').addEventListener('change',updateWeightActions);
  document.querySelectorAll('[data-step]').forEach(btn=>btn.onclick=()=>{
    const el=$('weight-kg');
    el.value=Math.max(30,Math.min(200,Number(el.value)+Number(btn.dataset.step))).toFixed(1);
    el.dispatchEvent(new Event('input',{bubbles:true}));
  });
  $('remove-weight').onclick=async()=>{
    const key=$('weight-date').value;
    if(!state.weights.some(w=>w.dateKey===key)||!confirm(key+'의 체중 기록을 삭제할까요?'))return;
    const store=await initStore();
    // 날짜별 체중 삭제만 반영하고 프로필의 현재 체중은 유지한다.
    delete store.dailyWeights[key];
    localStorage.setItem('baro.platform.weights.v1',JSON.stringify(store.dailyWeights));
    await saveProfile({});
    $('weight-dialog').close();
    rebuildIndex(); selectDate(key);
  };
  $('btn-stats').onclick=()=>{
    statsView.calendarYear=state.year;
    statsView.calendarMonth=state.month;
    statsView.open();
  };
}
const statsView=new class {
  open(){
    $('main').classList.add('stats-mode');
    $('diet-stats').hidden=false;
    this.renderMonthlyStatsView($('diet-stats'));
    $('btn-stats-back-calendar').focus({preventScroll:true});
    window.scrollTo(0,0);
  }
  close(){
    $('main').classList.remove('stats-mode');
    $('diet-stats').hidden=true;
    if(state.year!==this.calendarYear || state.month!==this.calendarMonth) selectDate(keyOf(this.calendarYear,this.calendarMonth,1));
    $('btn-stats').focus({preventScroll:true});
    window.scrollTo(0,0);
  }
  getUserProfile(){return getProfile();}
  calculateProfileNutritionTargets(profile){
    const t=computeNutritionTargets(profile);
    return {...t, goalType:({lose:'loss',gain:'muscle'})[profile.goalType]||'maintain',
      monthlyDeltaKg:Number(profile.monthlyDeltaKg),targetProteinG:t.proteinG};
  }
  getDailyWeightMap(){return Object.fromEntries(state.weights.map(w=>[w.dateKey,w]));}
  getCalendarDayMap(){
    const days={};
    for(const [key,{meals}] of state.byDay){
      if(!meals.length)continue;
      const sum=fn=>meals.reduce((s,m)=>s+Number(fn(m)||0),0);
      const totalProtein=sum(mealProtein);
      days[key]={meals,totalProtein,totalKcal:sum(mealKcal),totalSavedKcal:sum(m=>m.savedKcal),
        totalCarbs:sum(m=>(m.netMacros||m.macros)?.carbs),totalFat:sum(m=>(m.netMacros||m.macros)?.fat),
        proteinGoalMet:totalProtein>=state.proteinTarget};
    }
    return days;
  }

  evaluateMonthlyDietStats(year, month) {
    const dayMap = this.getCalendarDayMap();
    const weightMap = this.getDailyWeightMap();
    const profile = this.getUserProfile();
    const targets = this.calculateProfileNutritionTargets(profile);

    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const today = new Date();
    const isCurrentMonth = today.getFullYear() === year && today.getMonth() === month;
    const isFutureMonth = year > today.getFullYear() || (year === today.getFullYear() && month > today.getMonth());
    const elapsedDays = isFutureMonth ? 0 : (isCurrentMonth ? today.getDate() : daysInMonth);
    const monthProgressRatio = daysInMonth > 0 ? Math.max(0.15, elapsedDays / daysInMonth) : 1;

    const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}-`;

    // 1. 해당 달 식단 집계
    const loggedDayList = Object.keys(dayMap)
      .filter(k => k.startsWith(monthPrefix))
      .sort()
      .map(k => dayMap[k]);

    const loggedDays = loggedDayList.length;
    const totalMeals = loggedDayList.reduce((acc, d) => acc + d.meals.length, 0);
    const proteinMetDays = loggedDayList.filter(d => d.proteinGoalMet).length;
    const sumKcal = loggedDayList.reduce((acc, d) => acc + d.totalKcal, 0);
    const sumProtein = loggedDayList.reduce((acc, d) => acc + d.totalProtein, 0);
    const sumCarbs = loggedDayList.reduce((acc, d) => acc + d.totalCarbs, 0);
    const sumFat = loggedDayList.reduce((acc, d) => acc + d.totalFat, 0);
    const totalSavedKcal = loggedDayList.reduce((acc, d) => acc + d.totalSavedKcal, 0);

    const avgDailyKcal = loggedDays > 0 ? Math.round(sumKcal / loggedDays) : 0;
    const avgDailyProtein = loggedDays > 0 ? Math.round(sumProtein / loggedDays) : 0;
    const avgDailyCarbs = loggedDays > 0 ? Math.round(sumCarbs / loggedDays) : 0;
    const avgDailyFat = loggedDays > 0 ? Math.round(sumFat / loggedDays) : 0;

    // 칼로리 목표 준수일 계산
    const calorieAdherenceDays = loggedDayList.filter(d => {
      if (targets.goalType === 'loss') {
        return d.totalKcal <= Math.round(targets.targetKcal * 1.12);
      }
      if (targets.goalType === 'muscle') {
        return d.totalKcal >= Math.round(targets.targetKcal * 0.85);
      }
      return Math.abs(d.totalKcal - targets.targetKcal) <= Math.round(targets.targetKcal * 0.20);
    }).length;

    const loggingRate = elapsedDays > 0 ? Math.min(1, loggedDays / elapsedDays) : 0;
    const proteinRate = loggedDays > 0 ? Math.min(1, proteinMetDays / loggedDays) : 0;
    const calorieRate = loggedDays > 0 ? Math.min(1, calorieAdherenceDays / loggedDays) : 0;

    // 성실도 종합 점수 (0~100): 기록률 50% + 단백질 달성률 30% + 칼로리 준수율 20%
    const diligenceScore = loggedDays > 0
      ? Math.round((loggingRate * 50) + (proteinRate * 30) + (calorieRate * 20))
      : 0;

    // 식단 성실 수행 판정: 경과일 대비 60% 이상 기록 & 성실도 점수 60점 이상
    const isDiligent = loggedDays >= Math.min(elapsedDays, 2) && loggingRate >= 0.60 && diligenceScore >= 58;

    // 2. 해당 달 일일 체중 기록 집계
    const monthWeights = Object.keys(weightMap)
      .filter(k => k.startsWith(monthPrefix) && Number.isFinite(Number(weightMap[k]?.weightKg)))
      .sort()
      .map(k => ({
        dateKey: k,
        day: Number(k.split('-')[2]),
        weightKg: Number(weightMap[k].weightKg)
      }));

    const hasWeightTrend = monthWeights.length >= 2;
    const startWeightKg = monthWeights.length > 0 ? monthWeights[0].weightKg : null;
    const endWeightKg = monthWeights.length > 0 ? monthWeights[monthWeights.length - 1].weightKg : null;
    const actualWeightChangeKg = hasWeightTrend
      ? Number((endWeightKg - startWeightKg).toFixed(1))
      : null;

    // 목표 체중 변화량 (진행 중인 달은 경과일 비율 반영, 최소 0.3kg)
    const fullMonthTargetDelta = targets.goalType === 'loss'
      ? -targets.monthlyDeltaKg
      : targets.goalType === 'muscle'
        ? targets.monthlyDeltaKg
        : 0;
    const scaledTargetDelta = targets.goalType === 'maintain'
      ? 0
      : Number((fullMonthTargetDelta * monthProgressRatio).toFixed(1));

    // 목표치 3단계 판정: 'perfect'(완벽해요) | 'partial'(목표 일부 달성) | 'fail'(조금 더 노력해 보세요)
    let goalTier = 'no_data';
    let goalTierLabel = '기록 없음';
    let isGoalReached = false;
    let goalProgressPct = 0;
    let goalCompareBasis = 'weight'; // 'weight' | 'calorie_est'
    let targetChartSpec = null;
    const maintainToleranceKg = 0.8;
    const maintainPartialKg = 1.5;

    if (hasWeightTrend) {
      if (targets.goalType === 'loss') {
        const neededLoss = Math.max(0.4, Math.abs(scaledTargetDelta));
        const actualLoss = -actualWeightChangeKg; // 양수일수록 감량
        goalProgressPct = Math.max(0, Math.min(130, Math.round((actualLoss / neededLoss) * 100)));
        if (actualLoss >= neededLoss * 0.90) {
          goalTier = 'perfect';
          goalTierLabel = '완벽해요';
        } else if (actualLoss >= neededLoss * 0.45) {
          goalTier = 'partial';
          goalTierLabel = '목표 일부 달성';
        } else {
          goalTier = 'fail';
          goalTierLabel = '조금 더 노력해 보세요';
        }
        targetChartSpec = {
          type: 'line',
          startKg: startWeightKg,
          endKg: Number((startWeightKg - neededLoss).toFixed(1))
        };
      } else if (targets.goalType === 'muscle') {
        const neededGain = Math.max(0.4, Math.abs(scaledTargetDelta));
        const actualGain = actualWeightChangeKg; // 양수일수록 증량
        goalProgressPct = Math.max(0, Math.min(130, Math.round((actualGain / neededGain) * 100)));
        if (actualGain >= neededGain * 0.90) {
          goalTier = 'perfect';
          goalTierLabel = '완벽해요';
        } else if (actualGain >= neededGain * 0.45) {
          goalTier = 'partial';
          goalTierLabel = '목표 일부 달성';
        } else {
          goalTier = 'fail';
          goalTierLabel = '조금 더 노력해 보세요';
        }
        targetChartSpec = {
          type: 'line',
          startKg: startWeightKg,
          endKg: Number((startWeightKg + neededGain).toFixed(1))
        };
      } else {
        // 체중 유지: 선형이 아닌 ±0.8kg 허용 구간 유지 여부로 판정
        const absDiff = Math.abs(actualWeightChangeKg);
        const inBandCount = monthWeights.filter(w => Math.abs(w.weightKg - startWeightKg) <= maintainToleranceKg).length;
        const inBandRatio = inBandCount / Math.max(1, monthWeights.length);

        if (absDiff <= maintainToleranceKg && inBandRatio >= 0.75) {
          goalTier = 'perfect';
          goalTierLabel = '완벽해요';
          goalProgressPct = 100;
        } else if (absDiff <= maintainPartialKg) {
          goalTier = 'partial';
          goalTierLabel = '목표 일부 달성';
          goalProgressPct = Math.max(50, Math.min(89, Math.round(100 - Math.max(0, absDiff - maintainToleranceKg) * 45)));
        } else {
          goalTier = 'fail';
          goalTierLabel = '조금 더 노력해 보세요';
          goalProgressPct = Math.max(10, Math.min(44, Math.round(44 - (absDiff - maintainPartialKg) * 20)));
        }
        targetChartSpec = {
          type: 'band',
          centerKg: startWeightKg,
          minKg: Number((startWeightKg - maintainToleranceKg).toFixed(1)),
          maxKg: Number((startWeightKg + maintainToleranceKg).toFixed(1)),
          toleranceKg: maintainToleranceKg
        };
      }
      isGoalReached = (goalTier === 'perfect');
    } else if (loggedDays > 0) {
      // 체중 기록이 2건 미만인 경우 식단 섭취 칼로리·단백질 달성률로 추정
      goalCompareBasis = 'calorie_est';
      goalProgressPct = Math.round(((calorieRate * 0.6) + (proteinRate * 0.4)) * 100);
      if (goalProgressPct >= 80) {
        goalTier = 'perfect';
        goalTierLabel = '완벽해요';
      } else if (goalProgressPct >= 50) {
        goalTier = 'partial';
        goalTierLabel = '목표 일부 달성';
      } else {
        goalTier = 'fail';
        goalTierLabel = '조금 더 노력해 보세요';
      }
      isGoalReached = (goalTier === 'perfect');
    }

    // 3. 진행 중인 달(isCurrentMonth) vs 완료된 달(과거) 구분 + 3단계 달성 기준 × 성실도 맞춤 평가 산출
    let evaluation;
    const monthTitle = `${year}년 ${month + 1}월`;
    const remainingDays = isCurrentMonth ? Math.max(0, daysInMonth - elapsedDays) : 0;
    // 팀원 원본(api-service.js)의 평가 문구를 그대로 옮김. 목표 공식만 SOMA 프로필 값을 쓴다.
    const weightDeltaLabel = actualWeightChangeKg === null
      ? '체중 기록 부족'
      : actualWeightChangeKg === 0
        ? '0.0kg 변화 없음'
        : `${actualWeightChangeKg > 0 ? '+' : ''}${actualWeightChangeKg.toFixed(1)}kg`;

    const adjustDetailText = targets.goalType === 'loss'
      ? `현재 목표 칼로리(${targets.targetKcal.toLocaleString()} kcal)를 150~200 kcal 더 타이트하게 조정하거나, 운동 강도를 한 단계 높여보세요.`
      : targets.goalType === 'muscle'
        ? `현재 목표 칼로리(${targets.targetKcal.toLocaleString()} kcal)를 +200 kcal 더 높게 조정하고, 근력 운동 볼륨을 한 단계 올려보세요.`
        : `허용 구간(±${maintainToleranceKg}kg)을 벗어났으므로, 유지 열량(${targets.targetKcal.toLocaleString()} kcal)과 활동량·운동 강도를 다시 점검해보세요.`;
    const pct = v => Math.round(v * 100);

    if (isFutureMonth) {
      evaluation = {
        code: 'no_data', tone: 'neutral',
        headline: `${monthTitle}은 아직 시작되지 않았어요`,
        summary: '다가오는 달에 맞춰 프로필에서 하루 목표 열량과 단백질을 미리 준비해보세요.',
        actionAdvice: '이번 달 기록을 마무리하며 다음 달 목표를 점검할 수 있어요.',
        recommendAdjustGoal: false
      };
    } else if (loggedDays === 0 && monthWeights.length === 0) {
      evaluation = {
        code: 'no_data', tone: 'neutral',
        headline: isCurrentMonth
          ? `${monthTitle}이 시작되었어요! 첫 기록을 남겨볼까요?`
          : `${monthTitle}의 식단·체중 기록이 아직 없어요`,
        summary: '식단을 분석해 기록하거나 일일 체중을 입력하면 월간 흐름과 목표 진행 상태를 자동으로 평가해드려요.',
        actionAdvice: '달력 화면의 체중 기록 버튼과 식단 분석으로 기록을 시작해보세요.',
        recommendAdjustGoal: false
      };
    } else if (isCurrentMonth) {
      // 아직 마무리되지 않은 진행 중인 달 평가 문구
      if (goalTier === 'perfect' && isDiligent) {
        evaluation = {
          code: 'inprogress_diligent_on_track', tone: 'excellent',
          headline: '목표를 잘 유지하고 있어요! 이 페이스로 계속 이어가요',
          summary: `${monthTitle} 현재(${elapsedDays}일 차) ${pct(loggingRate)}%의 성실한 식단 기록과 함께 '${targets.goalLabel}' 목표(${weightDeltaLabel})를 아주 잘 따라가고 있어요.`,
          actionAdvice: `남은 ${remainingDays}일 동안도 지금의 섭취 열량과 단백질 루틴을 그대로 유지하면 이번 달 목표를 완벽하게 마무리할 수 있어요.`,
          recommendAdjustGoal: false
        };
      } else if (goalTier === 'perfect' && !isDiligent) {
        evaluation = {
          code: 'inprogress_undiligent_on_track', tone: 'encourage',
          headline: '목표를 잘 유지하고 있어요! 식단 기록도 조금 더 챙겨봐요',
          summary: `${monthTitle} 현재(${elapsedDays}일 차) 체중 흐름(${weightDeltaLabel})은 목표 범위 안에서 잘 유지되고 있지만, 식단 기록률(${pct(loggingRate)}%)이 조금 아쉬워요.`,
          actionAdvice: `남은 ${remainingDays}일 동안 식단과 단백질 기록을 꾸준히 챙기면 흔들림 없이 목표를 끝까지 유지할 수 있어요.`,
          recommendAdjustGoal: false
        };
      } else if (goalTier === 'partial' && isDiligent) {
        evaluation = {
          code: 'inprogress_diligent_partial', tone: 'partial',
          headline: '목표를 향해 잘 가고 있어요! 조금 더 노력하면 달성할 수 있어요',
          summary: `${monthTitle} 현재(${elapsedDays}일 차) 식단 기록률 ${pct(loggingRate)}%로 성실하게 진행하며 목표의 ${goalProgressPct}%(${weightDeltaLabel})까지 따라오고 있어요.`,
          actionAdvice: `남은 ${remainingDays}일 안에 목표를 채울 수 있도록 ${adjustDetailText}`,
          recommendAdjustGoal: true
        };
      } else if (goalTier === 'partial' && !isDiligent) {
        evaluation = {
          code: 'inprogress_undiligent_partial', tone: 'partial',
          headline: '조금 더 노력해야 달성할 수 있어요!',
          summary: `${monthTitle} 현재 목표의 ${goalProgressPct}%(${weightDeltaLabel}) 수준으로 진행 중이지만, 식단 기록률(${pct(loggingRate)}%)이 아직 부족해요.`,
          actionAdvice: `남은 ${remainingDays}일 동안 하루 한 끼라도 빠짐없이 기록하고 단백질을 채우면 이번 달 목표에 충분히 도달할 수 있어요.`,
          recommendAdjustGoal: true
        };
      } else if (goalTier === 'fail' && isDiligent) {
        evaluation = {
          code: 'inprogress_diligent_behind', tone: 'adjust',
          headline: '식단은 성실하지만, 조금 더 노력해야 달성할 수 있어요',
          summary: `${monthTitle} 현재(${elapsedDays}일 차) 식단은 성실하게 기록(${pct(loggingRate)}%)하고 있지만, 체중 변화(${weightDeltaLabel})가 목표 흐름에서 벗어나 있어요.`,
          actionAdvice: `아직 ${remainingDays}일이 남아 있어요. 지금 ${adjustDetailText}`,
          recommendAdjustGoal: true
        };
      } else {
        evaluation = {
          code: 'inprogress_undiligent_behind', tone: 'adjust',
          headline: '조금 더 노력해야 달성할 수 있어요! 지금부터 다시 시작해봐요',
          summary: `${monthTitle} 현재(${elapsedDays}일 차) 식단 기록률(${pct(loggingRate)}%)과 체중 변화(${weightDeltaLabel}) 모두 아직 목표 궤도에 올라오지 않았어요.`,
          actionAdvice: `남은 ${remainingDays}일 동안 식단 기록과 주 3회 체중 체크부터 다시 챙기며 흐름을 되돌려보세요.`,
          recommendAdjustGoal: true
        };
      }
    } else if (goalTier === 'perfect' && isDiligent) {
      evaluation = {
        code: 'diligent_reached', tone: 'excellent',
        headline: '완벽해요! 이대로 계속 진행해봐요',
        summary: `${monthTitle} 동안 ${pct(loggingRate)}%의 성실한 식단 기록과 함께 '${targets.goalLabel}' 목표(${weightDeltaLabel})를 완벽하게 달성했어요.`,
        actionAdvice: '지금의 하루 섭취 칼로리와 단백질 루틴이 몸에 딱 맞고 있어요. 현재 페이스를 그대로 이어가세요!',
        recommendAdjustGoal: false
      };
    } else if (goalTier === 'perfect' && !isDiligent) {
      evaluation = {
        code: 'undiligent_reached', tone: 'encourage',
        headline: '완벽해요! 다만 식단 관리도 조금 더 챙겨봐요',
        summary: `체중 지표(${weightDeltaLabel})는 목표 범위를 훌륭하게 달성했지만, 식단 기록률(${pct(loggingRate)}%)과 단백질 달성률(${pct(proteinRate)}%)이 다소 아쉬웠어요.`,
        actionAdvice: '목표에 잘 도달한 만큼 다음 달에는 식단 기록과 단백질 섭취까지 꾸준히 챙겨 탄탄하게 유지해보세요!',
        recommendAdjustGoal: false
      };
    } else if (goalTier === 'partial' && isDiligent) {
      evaluation = {
        code: 'diligent_partial', tone: 'partial',
        headline: '목표 일부 달성! 칼로리나 운동을 조금만 더 조정해봐요',
        summary: `${monthTitle} 식단 기록률 ${pct(loggingRate)}%(${loggedDays}일)로 성실하게 수행하며 목표의 ${goalProgressPct}%(${weightDeltaLabel})까지 다가왔어요.`,
        actionAdvice: `아주 좋은 흐름이에요! 최종 목표까지 도달할 수 있도록 ${adjustDetailText}`,
        recommendAdjustGoal: true
      };
    } else if (goalTier === 'partial' && !isDiligent) {
      evaluation = {
        code: 'undiligent_partial', tone: 'partial',
        headline: '목표 일부 달성! 식단 기록만 조금 더 꾸준히 챙겨봐요',
        summary: `목표의 ${goalProgressPct}%(${weightDeltaLabel}) 범위까지 다가왔지만, 식단 기록률(${pct(loggingRate)}%)이 조금 부족했어요.`,
        actionAdvice: '조금만 더 꾸준히 식단과 단백질을 기록하면 다음 달에는 완벽하게 목표를 달성할 수 있어요!',
        recommendAdjustGoal: true
      };
    } else if (goalTier === 'fail' && isDiligent) {
      evaluation = {
        code: 'diligent_unreached', tone: 'adjust',
        headline: '식단은 성실했어요! 목표 칼로리나 운동을 더 높게 조정해보세요',
        summary: `${monthTitle} 식단 기록률 ${pct(loggingRate)}%(${loggedDays}일)로 성실하게 수행했지만, 체중 변화(${weightDeltaLabel})가 목표 범위를 벗어났어요.`,
        actionAdvice: `개인 대사량 차이로 현재 설정이 여유로울 수 있어요. ${adjustDetailText}`,
        recommendAdjustGoal: true
      };
    } else {
      evaluation = {
        code: 'undiligent_unreached', tone: 'adjust',
        headline: '조금 더 노력해 보세요! 다음 달엔 기록부터 다시 다져봐요',
        summary: `${monthTitle} 식단 기록률(${pct(loggingRate)}%)과 체중 변화(${weightDeltaLabel}) 모두 목표 범위를 초과해 달성에 실패했어요.`,
        actionAdvice: '부담 없이 하루 한 끼 식단 사진 기록과 주 3회 체중 기록부터 꾸준히 쌓으며 목표를 다시 조정해보세요.',
        recommendAdjustGoal: true
      };
    }
    evaluation.title = evaluation.headline;
    return {
      year,
      month,
      monthTitle,
      daysInMonth,
      elapsedDays,
      remainingDays,
      isCurrentMonth,
      isFutureMonth,
      profile,
      targets,
      loggedDays,
      totalMeals,
      proteinMetDays,
      calorieAdherenceDays,
      loggingRate,
      proteinRate,
      calorieRate,
      diligenceScore,
      isDiligent,
      avgDailyKcal,
      avgDailyProtein,
      avgDailyCarbs,
      avgDailyFat,
      totalSavedKcal,
      monthWeights,
      hasWeightTrend,
      startWeightKg,
      endWeightKg,
      actualWeightChangeKg,
      fullMonthTargetDelta,
      scaledTargetDelta,
      goalProgressPct,
      goalCompareBasis,
      goalTier,
      goalTierLabel,
      isGoalReached,
      targetChartSpec,
      evaluation
    };
  }
  buildWeightChartSvg(stats) {
    const monthWeights = stats?.monthWeights || [];
    const targetSpec = stats?.targetChartSpec || null;

    if (!Array.isArray(monthWeights) || monthWeights.length < 2) {
      return `
        <div style="height:220px; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; color:#8B95A1; text-align:center;">
          <span style="font-size:15px; font-weight:700; color:#4E5968;">체중 변화 그래프를 보려면 2일 이상 기록해주세요</span>
          <span style="font-size:13px;">달력 화면의 '+ 체중 기록' 버튼으로 일일 체중을 추가할 수 있어요</span>
        </div>
      `;
    }

    const W = 920;
    const H = 256;
    const padL = 56;
    const padR = 72;
    const padT = 32;
    const padB = 34;
    const chartW = W - padL - padR;
    const chartH = H - padT - padB;

    const allVals = monthWeights.map(w => w.weightKg);
    if (targetSpec) {
      if (targetSpec.type === 'band') {
        allVals.push(targetSpec.minKg, targetSpec.maxKg);
      } else if (targetSpec.type === 'line') {
        allVals.push(targetSpec.startKg, targetSpec.endKg);
      }
    }

    const rawMin = Math.min(...allVals);
    const rawMax = Math.max(...allVals);
    const spread = Math.max(1.0, rawMax - rawMin);
    const minW = rawMin - spread * 0.18;
    const maxW = rawMax + spread * 0.18;

    const toY = (kg) => Number((padT + (1 - (kg - minW) / (maxW - minW)) * chartH).toFixed(1));

    const pts = monthWeights.map((item, idx) => {
      const x = padL + (idx / (monthWeights.length - 1)) * chartW;
      return { ...item, x: Number(x.toFixed(1)), y: toY(item.weightKg) };
    });

    // 실제 기록 곡선 경로 생성 (Smooth midpoint Bezier)
    let linePath = `M ${pts[0].x} ${pts[0].y}`;
    if (pts.length === 2) {
      linePath += ` L ${pts[1].x} ${pts[1].y}`;
    } else {
      for (let i = 1; i < pts.length - 1; i++) {
        const midX = ((pts[i].x + pts[i + 1].x) / 2).toFixed(1);
        const midY = ((pts[i].y + pts[i + 1].y) / 2).toFixed(1);
        linePath += ` Q ${pts[i].x} ${pts[i].y}, ${midX} ${midY}`;
      }
      const last = pts[pts.length - 1];
      linePath += ` T ${last.x} ${last.y}`;
    }

    const areaPath = `${linePath} L ${pts[pts.length - 1].x} ${padT + chartH} L ${pts[0].x} ${padT + chartH} Z`;
    const labelStep = Math.max(1, Math.ceil(pts.length / 8));
    const midYLine = padT + chartH / 2;
    const midVal = ((rawMax + rawMin) / 2).toFixed(1);

    // 연한 초록색 목표선(감량/근육) 또는 목표 구간(유지 ±0.8kg)
    let targetOverlaySvg = '';
    if (targetSpec && targetSpec.type === 'band') {
      const yTop = toY(targetSpec.maxKg);
      const yBot = toY(targetSpec.minKg);
      const yMid = toY(targetSpec.centerKg);
      const bandH = Math.max(4, Number((yBot - yTop).toFixed(1)));
      const xStart = pts[0].x;
      const xEnd = pts[pts.length - 1].x;
      targetOverlaySvg = `
        <g class="weight-target-band-anim">
          <rect x="${xStart}" y="${yTop}" width="${xEnd - xStart}" height="${bandH}" rx="8" fill="rgba(52, 211, 153, 0.16)" />
          <line x1="${xStart}" y1="${yTop}" x2="${xEnd}" y2="${yTop}" stroke="#34D399" stroke-width="1.8" stroke-dasharray="6 4" />
          <line x1="${xStart}" y1="${yMid}" x2="${xEnd}" y2="${yMid}" stroke="rgba(16, 185, 129, 0.35)" stroke-width="1.2" stroke-dasharray="3 4" />
          <line x1="${xStart}" y1="${yBot}" x2="${xEnd}" y2="${yBot}" stroke="#34D399" stroke-width="1.8" stroke-dasharray="6 4" />
          <text x="${xEnd + 8}" y="${yTop + 4}" fill="#059669" font-size="11" font-weight="700">+${targetSpec.toleranceKg}kg</text>
          <text x="${xEnd + 8}" y="${yMid + 4}" fill="#10B981" font-size="11" font-weight="800">유지 구간</text>
          <text x="${xEnd + 8}" y="${yBot + 4}" fill="#059669" font-size="11" font-weight="700">-${targetSpec.toleranceKg}kg</text>
        </g>
      `;
    } else if (targetSpec && targetSpec.type === 'line') {
      const xStart = pts[0].x;
      const xEnd = pts[pts.length - 1].x;
      const yStart = toY(targetSpec.startKg);
      const yEnd = toY(targetSpec.endKg);
      targetOverlaySvg = `
        <g>
          <path class="weight-target-line-anim" pathLength="1000"
                d="M ${xStart} ${yStart} L ${xEnd} ${yEnd}"
                fill="none" stroke="#34D399" stroke-width="3.2" stroke-linecap="round" />
          <g class="weight-dot-anim" style="animation-delay:860ms;">
            <circle cx="${xEnd}" cy="${yEnd}" r="5" fill="#34D399" stroke="#FFFFFF" stroke-width="2" />
            <text x="${xEnd + 8}" y="${yEnd + 4}" fill="#059669" font-size="11.5" font-weight="800">목표 ${targetSpec.endKg.toFixed(1)}kg</text>
          </g>
        </g>
      `;
    }

    return `
      <svg viewBox="0 0 ${W} ${H}" width="100%" height="256" style="display:block; overflow:visible;">
        <defs>
          <linearGradient id="weightHeroLineGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#60A5FA" />
            <stop offset="50%" stop-color="#3182F6" />
            <stop offset="100%" stop-color="#1B64DA" />
          </linearGradient>
          <linearGradient id="weightHeroAreaGrad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="rgba(49, 130, 246, 0.22)" />
            <stop offset="100%" stop-color="rgba(49, 130, 246, 0.0)" />
          </linearGradient>
        </defs>

        <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="#EBF0F6" stroke-dasharray="5 5" />
        <line x1="${padL}" y1="${midYLine}" x2="${W - padR}" y2="${midYLine}" stroke="#F1F5F9" stroke-dasharray="4 4" />
        <line x1="${padL}" y1="${padT + chartH}" x2="${W - padR}" y2="${padT + chartH}" stroke="#E5E8EB" />

        <text x="8" y="${padT + 4}" fill="#8B95A1" font-size="11.5" font-weight="700">${rawMax.toFixed(1)}kg</text>
        <text x="8" y="${midYLine + 4}" fill="#B0B8C1" font-size="11" font-weight="600">${midVal}</text>
        <text x="8" y="${padT + chartH + 4}" fill="#8B95A1" font-size="11.5" font-weight="700">${rawMin.toFixed(1)}kg</text>

        ${targetOverlaySvg}

        <path class="weight-area-anim" d="${areaPath}" fill="url(#weightHeroAreaGrad)" />
        <path class="weight-line-anim" pathLength="1000" d="${linePath}" fill="none" stroke="url(#weightHeroLineGrad)" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round" />

        ${pts.map((p, idx) => {
          const isEdge = idx === 0 || idx === pts.length - 1;
          const showDay = isEdge || idx % labelStep === 0;
          const delayMs = Math.round(180 + (idx / Math.max(1, pts.length - 1)) * 820);
          return `
            <g class="weight-dot-anim" style="animation-delay:${delayMs}ms;">
              ${isEdge ? `<circle cx="${p.x}" cy="${p.y}" r="11" fill="rgba(49, 130, 246, 0.14)" />` : ''}
              <circle cx="${p.x}" cy="${p.y}" r="${isEdge ? 5.5 : 4}" fill="${isEdge ? '#3182F6' : '#FFFFFF'}" stroke="#3182F6" stroke-width="2.5" />
              ${isEdge ? `
                <text x="${p.x}" y="${p.y - 14}" text-anchor="middle" fill="#191F28" font-size="12.5" font-weight="800">${p.weightKg.toFixed(1)}kg</text>
              ` : ''}
              ${showDay ? `
                <text x="${p.x}" y="${H - 8}" text-anchor="middle" fill="#8B95A1" font-size="11.5" font-weight="600">${p.day}일</text>
              ` : ''}
            </g>
          `;
        }).join('')}
      </svg>
    `;
  }

  renderMonthlyStatsView(container) {
    const year = this.calendarYear;
    const month = this.calendarMonth;
    const stats = this.evaluateMonthlyDietStats(year, month);
    const ev = stats.evaluation;
    const loggingPct = Math.round(stats.loggingRate * 100);
    const proteinPct = Math.round(stats.proteinRate * 100);
    const caloriePct = Math.round(stats.calorieRate * 100);
    const goalBarPct = Math.min(100, Math.max(0, stats.goalProgressPct));
    const showAdjustGoalCta = stats.goalTier !== 'perfect' && ev.code !== 'no_data';
    const isMaintainGoal = stats.targets.goalType === 'maintain';

    const weightDeltaText = stats.actualWeightChangeKg === null
      ? (stats.monthWeights.length === 1 ? `${stats.endWeightKg.toFixed(1)}kg` : '체중 미기록')
      : stats.actualWeightChangeKg === 0
        ? '0.0 kg 변화 없음'
        : `${stats.actualWeightChangeKg > 0 ? '+' : ''}${stats.actualWeightChangeKg.toFixed(1)} kg`;

    const weightRangeText = stats.hasWeightTrend
      ? `${stats.startWeightKg.toFixed(1)}kg → ${stats.endWeightKg.toFixed(1)}kg (${weightDeltaText})`
      : weightDeltaText;

    const targetDeltaText = isMaintainGoal
      ? '체중 유지 (±0.8kg 구간)'
      : stats.targets.goalType === 'loss'
        ? `월 -${stats.targets.monthlyDeltaKg}kg 감량`
        : `월 +${stats.targets.monthlyDeltaKg}kg 증량`;

    const monthStatusText = stats.isCurrentMonth
      ? `진행 중 · ${stats.elapsedDays}일 차`
      : stats.isFutureMonth
        ? '예정'
        : '마감됨';

    container.innerHTML = `
      <div class="stats-focused-stack">
        <div class="stats-top-nav-row">
          <div class="calendar-nav-group">
            <button class="btn-outline-dark" id="btn-stats-back-calendar" type="button" style="padding:8px 14px; font-size:13.5px; margin-right:6px;">
              <span>← 달력</span>
            </button>
            <button class="cal-nav-btn" id="btn-stats-prev" type="button" title="이전 달">◀</button>
            <span class="cal-month-label">${year}년 ${month + 1}월</span>
            <button class="cal-nav-btn" id="btn-stats-next" type="button" title="다음 달">▶</button>
            <button class="cal-today-btn" id="btn-stats-today" type="button">이번 달</button>
          </div>
          <div class="stats-chart-legend">
            <span class="stats-legend-item">
              <span class="stats-legend-line"></span>
              실제 체중
            </span>
            <span class="stats-legend-item">
              ${isMaintainGoal
                ? '<span class="stats-legend-band"></span>목표 구간 (±0.8kg)'
                : '<span class="stats-legend-line target"></span>목표선'}
            </span>
          </div>
        </div>

        <!-- 1. 그래프와 조언 통합 탭 -->
        <section class="stats-hero-graph-card">
          <div class="stats-hero-graph-head">
            <div>
              <h1 class="stats-hero-graph-title">식단 · 체중 추이</h1>
              <p class="stats-hero-graph-sub">${monthStatusText} · ${stats.targets.goalLabel} (${targetDeltaText})</p>
            </div>
            <span class="stats-hero-weight-pill ${stats.goalTier === 'perfect' ? 'ok' : ''}">${weightRangeText}</span>
          </div>

          <div class="weight-chart-hero-box">
            ${this.buildWeightChartSvg(stats)}
          </div>

          <div class="stats-integrated-advice tone-${ev.tone}">
            <h2 class="stats-eval-headline">${ev.headline}</h2>
            <p class="stats-eval-summary">${ev.summary}</p>
            <div class="stats-eval-tip">${ev.actionAdvice}</div>
          </div>
        </section>

        <!-- 2. 기록률과 목표 달성률 통합 탭 -->
        <section class="stats-rates-card">
          <div class="stats-rates-head">
            <h3 class="stats-panel-title">기록률 · 목표 달성률</h3>
          </div>

          <div class="stats-rates-grid">
            <div class="stats-rate-tile">
              <div class="stats-bar-head">
                <span>식단 기록률</span>
                <strong>${loggingPct}%</strong>
              </div>
              <div class="stats-bar-track">
                <div class="stats-bar-fill ${loggingPct >= 60 ? 'green' : ''}" style="width:${loggingPct}%;"></div>
              </div>
              <span class="stats-rate-sub">${stats.loggedDays}일 / 경과 ${stats.elapsedDays}일 · 총 ${stats.totalMeals}끼 기록</span>
            </div>

            <div class="stats-rate-tile">
              <div class="stats-bar-head">
                <span>${stats.isCurrentMonth ? '현재 목표 진행률' : '목표 달성률'}</span>
                <strong>${stats.goalProgressPct}%</strong>
              </div>
              <div class="stats-bar-track">
                <div class="stats-bar-fill ${stats.goalTier === 'perfect' ? 'green' : stats.goalTier === 'partial' ? '' : 'amber'}" style="width:${goalBarPct}%;"></div>
              </div>
              <span class="stats-rate-sub">${stats.targets.goalLabel} 기준</span>
            </div>

            <div class="stats-rate-tile">
              <div class="stats-bar-head">
                <span>단백질 목표 달성률</span>
                <strong>${proteinPct}%</strong>
              </div>
              <div class="stats-bar-track">
                <div class="stats-bar-fill ${proteinPct >= 45 ? 'green' : ''}" style="width:${proteinPct}%;"></div>
              </div>
              <span class="stats-rate-sub">${stats.proteinMetDays}일 달성 · 하루 목표 ${stats.targets.targetProteinG}g+</span>
            </div>

            <div class="stats-rate-tile">
              <div class="stats-bar-head">
                <span>목표 칼로리 준수율</span>
                <strong>${caloriePct}%</strong>
              </div>
              <div class="stats-bar-track">
                <div class="stats-bar-fill ${caloriePct >= 55 ? 'green' : 'amber'}" style="width:${caloriePct}%;"></div>
              </div>
              <span class="stats-rate-sub">${stats.calorieAdherenceDays}일 준수 · 하루 목표 ${stats.targets.targetKcal.toLocaleString()} kcal</span>
            </div>
          </div>

          <div class="stats-avg-footer">
            <span>일 평균 섭취 <strong>${stats.avgDailyKcal.toLocaleString()} kcal</strong> (덜 먹은 열량 ${stats.totalSavedKcal.toLocaleString()} kcal)</span>
            <strong>탄수화물 ${stats.avgDailyCarbs}g · 단백질 ${stats.avgDailyProtein}g · 지방 ${stats.avgDailyFat}g</strong>
          </div>
        </section>

        <!-- 3. 미달성 달의 경우 목표 수정하러 가기 버튼 -->
        ${showAdjustGoalCta ? `
          <button class="btn-primary-blue stats-unreached-cta-btn" id="btn-stats-adjust-goal-cta" type="button">
            <span>목표 수정하러 가기 →</span>
          </button>
        ` : ''}
      </div>
    `;

    document.getElementById('btn-stats-back-calendar')?.addEventListener('click', () => {
      this.close();
    });

    document.getElementById('btn-stats-adjust-goal-cta')?.addEventListener('click', () => {
      location.href='profile.html';
    });

    document.getElementById('btn-stats-prev')?.addEventListener('click', () => {
      const prev = new Date(this.calendarYear, this.calendarMonth - 1, 1);
      this.calendarYear = prev.getFullYear();
      this.calendarMonth = prev.getMonth();
      this.open();
    });

    document.getElementById('btn-stats-next')?.addEventListener('click', () => {
      const next = new Date(this.calendarYear, this.calendarMonth + 1, 1);
      this.calendarYear = next.getFullYear();
      this.calendarMonth = next.getMonth();
      this.open();
    });

    document.getElementById('btn-stats-today')?.addEventListener('click', () => {
      const now = new Date();
      this.calendarYear = now.getFullYear();
      this.calendarMonth = now.getMonth();
      this.selectedCalendarDateKey = toLocalDateKey(now);
      this.open();
    });
  }

};

async function main() {
  renderShell({
    activeNav: 'history',
    pageTitle: '운동·식사 기록 · SOMA.',
    attribution: '운동 기록은 이 기기의 자세 코치 세션, 식사 기록은 식약처 식품영양성분 DB 기준',
  });

  bindCalendarKeys();
  bindTrendTabs();
  bindWeightDialog();
  setupDietTools();
  bindMealDialog();
  $('btn-prev-month').addEventListener('click', () => shiftMonth(-1));
  $('btn-next-month').addEventListener('click', () => shiftMonth(1));
  $('btn-today').addEventListener('click', () => selectDate(todayKey(), true));
  initDialogs();
  initAccessibleForms(document);

  await initStore();
  rebuildIndex();

  const param = new URLSearchParams(location.search).get('date');
  const start = param && /^\d{4}-\d{2}-\d{2}$/.test(param) && !Number.isNaN(parseKey(param).getTime()) ? param : todayKey();
  selectDate(start);

  new ResizeObserver(() => renderChart()).observe($('trend-chart'));
  window.addEventListener('baro:profile-changed', () => {
    rebuildIndex();
    renderAll();
  });
}

main();
