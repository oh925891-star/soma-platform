// home.js — SOMA. 홈 (안 A: ECG 인트로 → 풀스크린 3D 블루-펄 히어로 → 바로 아래 카드 대시보드).
//  히어로: hero-scene-soma.js를 동적 import(three CDN이 실패해도 대시보드는 동작), 화면 밖이면 pause
//  대시보드 왼쪽: 이름·오늘 과제(최근 리포트의 nextTask)·주 버튼 1개·최근 운동/오늘 식사 타일
//  오른쪽: 실제 시연 영상 + AR 각도기 오버레이(정지 첫 장면, '시연 재생'을 눌러야 재생)
//  아래: 최근 7일 스트립. 날짜를 누르면 그날 운동 세션·식사·단백질 달성을 아래 행에 보인다.
import { renderShell, setFooterAttribution } from './shell.js';
import {
  initStore, getProfile, getWorkoutSessions, getMealRecords,
  computeNutritionTargets, toLocalDateKey,
} from './store.js';
import { EXERCISE_IDS, getExercise, isSupportedExercise, setupUrl, reportUrl } from './exercises.js';
import { createAROverlay } from './coach-core/ar-overlay.js';
import { frameIndexAt, repAt, phaseAt } from './coach-core/session.mjs';

const $ = (id) => document.getElementById(id);
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const nf = new Intl.NumberFormat('ko-KR');

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function dateLabel(key) {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return `${m}월 ${d}일 ${WEEKDAYS[dt.getDay()]}요일`;
}

const sessionKey = (s) => s.dateKey || toLocalDateKey(s.endedAt);
const mealKey = (m) => m.dateKey || toLocalDateKey(m.timestamp);
const mealKcal = (m) => Math.round(Number(m.netKcal ?? m.consumedKcal ?? m.initialKcal) || 0);
const mealProtein = (m) => Math.round(Number(m.netMacros?.protein ?? m.macros?.protein) || 0);

/* ───────── 히어로: 3D 블루-펄 & 스크롤 헤더 전환 ───────── */

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function initHeroCopy() {
  const hero = $('soma-hero');
  const enter = () => {
    if (!reducedMotion.matches) hero.classList.add('is-entering');
  };
  if (document.documentElement.dataset.introDone === '1') enter();
  else document.addEventListener('soma:intro-done', enter, { once: true });

  $('hero-start-btn').addEventListener('click', () => {
    $('dashboard').scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth', block: 'start' });
    $('today-title').focus({ preventScroll: true });
  });

  const syncHeaderScroll = () => {
    const header = document.querySelector('.baro-header');
    if (!header || !hero) return;
    const y = window.scrollY;
    const scrolled = y > Math.max(120, hero.offsetHeight - 180);
    const heroScrolling = y > 36 && !scrolled;
    header.classList.toggle('is-scrolled', scrolled);
    header.classList.toggle('is-hero-scrolling', heroScrolling);
  };
  syncHeaderScroll();
  window.addEventListener('scroll', syncHeaderScroll, { passive: true });
  window.addEventListener('resize', syncHeaderScroll, { passive: true });
}

async function initHeroScene() {
  const host = $('hero-canvas');
  const hero = $('soma-hero');
  let scene = null;
  try {
    const { HeroLandingScene } = await import('./dsd2/hero-scene-soma.js');
    scene = new HeroLandingScene(host, { reducedMotion: reducedMotion.matches });
  } catch (err) {
    console.warn('[home] 3D 히어로를 열지 못했어요', err);
    host.replaceChildren();
    $('hero-hint').hidden = true;
    return;
  }

  let visible = true;
  let started = false;
  scene.ready
    .then(() => {
      started = true;
      if (visible) scene.start();
    })
    .catch((err) => {
      console.warn('[home] 3D 인체 자산을 불러오지 못했어요', err);
      scene.dispose();
      host.replaceChildren();
      $('hero-hint').hidden = true;
    });

  new IntersectionObserver((entries) => {
    visible = entries[entries.length - 1].isIntersecting;
    if (!started) return;
    if (visible) scene.resume();
    else scene.pause();
  }, { threshold: 0 }).observe(hero);

  document.addEventListener('visibilitychange', () => {
    if (!started) return;
    if (document.hidden) scene.pause();
    else if (visible) scene.resume();
  });
}

/* ───────── 대시보드 공통: 포인터를 따라가는 유리 반사광 ───────── */

function initSpecularSurfaces() {
  if (reducedMotion.matches || window.matchMedia('(hover: none)').matches) return;
  for (const surface of document.querySelectorAll('[data-specular]')) {
    surface.addEventListener('pointermove', (e) => {
      const box = surface.getBoundingClientRect();
      surface.style.setProperty('--mx', `${Math.round(e.clientX - box.left)}px`);
      surface.style.setProperty('--my', `${Math.round(e.clientY - box.top)}px`);
    }, { passive: true });
  }
}

/* ───────── 대시보드 왼쪽: 오늘 과제 ───────── */

function pickTask(sessions) {
  for (const s of sessions) {
    const t = s.nextTask;
    const exId = t?.exercise || s.exercise;
    if (t && isSupportedExercise(exId)) {
      const repsMatch = /(\d+)\s*회/.exec(t.cue || '');
      return { session: s, exId, title: t.title || '', cue: t.cue || '', reps: repsMatch ? Number(repsMatch[1]) : getExercise(exId).defaultReps };
    }
  }
  return null;
}

function renderToday(profile, sessions, meals, targets) {
  const todayKey = toLocalDateKey(new Date());
  const name = profile.name ? `${profile.name}님` : '오늘';
  const task = pickTask(sessions);

  if (task) {
    const ex = getExercise(task.exId);
    $('today-meta').textContent = `${name} · ${dateLabel(todayKey)} · 지난 리포트 과제`;
    $('today-title').textContent = `${ex.fullName} ${task.reps}회`;
    $('today-task').textContent = task.title;
    const cta = $('today-cta');
    cta.textContent = `${ex.name} 자세 코치 준비`;
    cta.href = setupUrl(ex.id, task.title || task.cue);
  } else {
    const exId = isSupportedExercise(sessions[0]?.exercise) ? sessions[0].exercise : 'squat';
    const ex = getExercise(exId);
    $('today-meta').textContent = `${name} · ${dateLabel(todayKey)}`;
    $('today-title').textContent = '오늘의 자세 점검';
    $('today-task').textContent = `${ex.fullName} ${ex.defaultReps}회로 자세를 점검해 보세요.`;
    const cta = $('today-cta');
    cta.textContent = `${ex.name} 자세 코치 준비`;
    cta.href = setupUrl(ex.id);
  }

  const recent = sessions[0];
  const recentLink = $('recent-workout');
  const recentText = $('recent-workout-text');
  if (recent) {
    const ex = getExercise(recent.exercise);
    const label = recent.exerciseName || ex?.name || '운동';
    const score = Number.isFinite(recent.avgScore) ? ` · 평균 ${recent.avgScore}점` : '';
    recentText.textContent = `${dateLabel(sessionKey(recent)).replace(/ .요일$/, '')} ${label} ${recent.totalReps ?? 0}회${score}`;
    recentLink.href = reportUrl(recent.sessionId);
  }

  const todayMeals = meals.filter((m) => mealKey(m) === todayKey);
  const kcal = todayMeals.reduce((sum, m) => sum + mealKcal(m), 0);
  $('today-meal-text').textContent = todayMeals.length
    ? `섭취 ${nf.format(kcal)}kcal / 목표 ${nf.format(targets.targetKcal)}kcal`
    : `아직 기록 없음 · 목표 ${nf.format(targets.targetKcal)}kcal`;
}

/* ───────── 대시보드 오른쪽: AR 시연 무대 ───────── */

const demo = {
  exId: 'squat',
  data: null,
  overlay: null,
  raf: 0,
  gen: 0,
};

function demoState(time) {
  const reps = demo.data?.reps || [];
  if (!reps.length) return { state: 'guide', faultId: null };
  const rep = repAt(reps, time);
  const phase = rep ? phaseAt(rep, time) : null;
  if (!phase || phase === 'descending') return { state: 'guide', faultId: null };
  if (rep.judgement === '좋음') return { state: 'good', faultId: null };
  return rep.judgement ? { state: 'fault', faultId: rep.faultId || null } : { state: 'guide', faultId: null };
}

function drawDemoFrame() {
  const v = $('demo-video');
  if (!demo.data || !demo.overlay) return;
  const t = v.currentTime || 0;
  const frame = demo.data.frames[frameIndexAt(demo.data, t)];
  const { state, faultId } = demoState(t);
  const fit = v.dataset.fit || 'contain';
  const res = demo.overlay.render({ exercise: demo.exId, frame, meta: demo.data.meta, state, faultId, fit });
  const angle = res?.primaryAngle;
  $('demo-readout').textContent = Number.isFinite(angle) ? `${angleLabel(demo.exId, state, faultId)} ${angle}°` : '';
}

function angleLabel(exId, state, faultId) {
  const fault = state === 'fault';
  if (exId === 'squat') return fault && faultId === 'torso' ? '상체 숙임 각도' : '무릎 각도';
  if (exId === 'good-morning') return fault && faultId === 'knee_bend' ? '무릎 각도' : '고관절 각도';
  if (exId === 'jumping-jack') return '팔 올림 각도';
  return '무릎 각도';
}

function loop() {
  drawDemoFrame();
  if (!$('demo-video').paused) demo.raf = requestAnimationFrame(loop);
}

async function loadDemo(exId) {
  const ex = getExercise(exId);
  if (!ex) return;
  const gen = ++demo.gen;
  demo.exId = exId;
  demo.data = null;
  cancelAnimationFrame(demo.raf);
  const v = $('demo-video');
  const play = $('demo-play');
  v.pause();
  delete $('demo-stage').dataset.playing;
  v.removeAttribute('src');
  v.load();
  demo.overlay?.clear();
  play.disabled = true;
  play.textContent = '시연 재생';
  $('demo-readout').textContent = '';
  setFooterAttribution(ex.attribution);
  for (const chip of $('demo-chips').children) {
    const on = chip.dataset.ex === exId;
    chip.setAttribute('aria-checked', String(on));
    chip.tabIndex = on ? 0 : -1;
  }

  v.dataset.fit = ex.orientation === 'landscape' ? 'cover' : 'contain';
  v.loop = true;
  v.src = ex.clipMp4;
  try {
    const res = await fetch(ex.clipJson);
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.json();
    if (gen !== demo.gen) return;
    demo.data = data;
  } catch (err) {
    console.error('[home] 시연 좌표를 불러오지 못했어요', err);
  }
  const ready = () => {
    if (gen !== demo.gen) return;
    play.disabled = false;
    drawDemoFrame();
  };
  if (v.readyState >= 2) ready();
  else v.addEventListener('loadeddata', ready, { once: true });
}

function initDemo() {
  demo.overlay = createAROverlay($('demo-canvas'), { fit: 'contain', posX: 0.5, posY: 0.5 });
  const chips = $('demo-chips');
  chips.replaceChildren(...EXERCISE_IDS.map((id) => {
    const b = el('button', 'demo-chip', getExercise(id).name);
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.dataset.ex = id;
    b.addEventListener('click', () => { if (id !== demo.exId) loadDemo(id); });
    return b;
  }));
  chips.addEventListener('keydown', (e) => {
    const list = [...chips.children];
    const i = list.indexOf(document.activeElement);
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (i < 0 || !step) return;
    e.preventDefault();
    const next = list[(i + step + list.length) % list.length];
    next.focus();
    loadDemo(next.dataset.ex);
  });

  const v = $('demo-video');
  const play = $('demo-play');
  play.addEventListener('click', () => {
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  });
  v.addEventListener('play', () => {
    play.textContent = '일시정지';
    $('demo-stage').dataset.playing = 'true';
    cancelAnimationFrame(demo.raf);
    demo.raf = requestAnimationFrame(loop);
  });
  v.addEventListener('pause', () => {
    play.textContent = '시연 재생';
    delete $('demo-stage').dataset.playing;
    drawDemoFrame();
  });
  v.addEventListener('seeked', drawDemoFrame);
  new ResizeObserver(() => drawDemoFrame()).observe($('demo-stage'));
  loadDemo('squat');
}

/* ───────── 대시보드 아래: 최근 7일 ───────── */

function lastSevenDays() {
  const days = [];
  const now = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    days.push({ key: toLocalDateKey(d), date: d, isToday: i === 0 });
  }
  return days;
}

function renderWeek(sessions, meals, targets) {
  const days = lastSevenDays();
  const byDay = new Map(days.map((d) => [d.key, { sessions: [], meals: [] }]));
  for (const s of sessions) byDay.get(sessionKey(s))?.sessions.push(s);
  for (const m of meals) byDay.get(mealKey(m))?.meals.push(m);

  const activeDays = days.filter((d) => byDay.get(d.key).sessions.length || byDay.get(d.key).meals.length).length;
  $('week-summary').textContent = `활동 ${activeDays}일`;

  const strip = $('week-strip');
  let selectedKey = null;
  const select = (key) => {
    for (const b of strip.children) b.setAttribute('aria-pressed', String(b.dataset.key === key));
    renderDayDetail(key, byDay.get(key), targets);
    if (selectedKey && selectedKey !== key && !reducedMotion.matches) {
      $('week-detail').animate(
        [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }],
        { duration: 180, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
      );
    }
    selectedKey = key;
  };

  strip.replaceChildren(...days.map((d) => {
    const info = byDay.get(d.key);
    const hasWorkout = info.sessions.length > 0;
    const hasMeal = info.meals.length > 0;
    const dayKcal = info.meals.reduce((sum, m) => sum + mealKcal(m), 0);

    const b = el('button', 'day-btn');
    b.type = 'button';
    b.dataset.key = d.key;
    b.dataset.today = String(d.isToday);
    if (hasWorkout) b.dataset.hasWorkout = 'true';
    if (hasMeal) b.dataset.hasMeal = 'true';
    b.setAttribute('aria-pressed', 'false');

    const weekday = d.isToday ? '오늘' : WEEKDAYS[d.date.getDay()];
    const top = el('div', 'day-top');
    top.append(el('span', 'day-week', weekday));
    b.append(top, el('span', 'day-date tabular', String(d.date.getDate())));

    if (hasWorkout || hasMeal) {
      const metrics = el('div', 'day-metrics');
      if (hasWorkout) {
        const metric = el('span', 'day-metric tabular', `${info.sessions.length}세트`);
        metric.dataset.kind = 'workout';
        metrics.append(metric);
      }
      if (hasMeal) {
        const metric = el('span', 'day-metric tabular', `${nf.format(dayKcal)}kcal`);
        metric.dataset.kind = 'meal';
        metrics.append(metric);
      }
      b.append(metrics);
    }

    const sr = `운동 ${info.sessions.length}세트, 식사 ${info.meals.length}끼`;
    b.append(el('span', 'visually-hidden', sr));
    b.setAttribute('aria-label', `${dateLabel(d.key)}, ${sr}`);
    b.addEventListener('click', () => select(d.key));
    return b;
  }));
  select(days[days.length - 1].key);
}

function emptyRow(message, linkText, href) {
  const row = el('div', 'week-empty-row');
  const link = el('a', null, linkText);
  link.href = href;
  row.append(el('p', null, message), link);
  return row;
}

function renderDayDetail(key, info, targets) {
  const box = $('week-detail');
  const title = el('p', 'week-detail-title', dateLabel(key));

  const work = el('div', 'week-col');
  work.append(el('span', 'week-col-label', '운동'));
  if (info.sessions.length) {
    const ul = el('ul');
    for (const s of info.sessions) {
      const li = el('li');
      const a = el('a', null, `${s.exerciseName || getExercise(s.exercise)?.name || '운동'} ${s.totalReps ?? 0}회${Number.isFinite(s.avgScore) ? ` · 평균 ${s.avgScore}점` : ''} · 리포트 보기 →`);
      a.href = reportUrl(s.sessionId);
      li.append(a);
      ul.append(li);
    }
    work.append(ul);
  } else {
    work.append(emptyRow('이날은 운동 기록이 없어요.', '운동 고르기 →', 'workout.html'));
  }

  const meal = el('div', 'week-col');
  meal.append(el('span', 'week-col-label', '식사'));
  if (info.meals.length) {
    const kcal = info.meals.reduce((sum, m) => sum + mealKcal(m), 0);
    const protein = info.meals.reduce((sum, m) => sum + mealProtein(m), 0);
    const ok = protein >= targets.proteinG;
    const pct = Math.min(100, Math.round((protein / Math.max(1, targets.proteinG)) * 100));
    const line = el('p');
    line.append(document.createTextNode(`${info.meals.length}끼 · ${nf.format(kcal)}kcal · 단백질 ${protein}g / 목표 ${targets.proteinG}g `));
    const badge = el('span', 'status-badge', ok ? '목표 달성' : '목표 미달');
    badge.dataset.tone = ok ? 'ok' : 'warn';
    line.append(badge);

    const bar = el('div', 'week-protein-bar');
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', '단백질 목표 달성률');
    bar.setAttribute('aria-valuenow', String(pct));
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', '100');
    const fill = el('div', 'week-protein-fill');
    fill.style.width = `${pct}%`;
    fill.dataset.done = String(ok);
    bar.append(fill);

    const link = el('a', 'week-meal-link', '식사 기록 보기 →');
    link.href = 'meals.html';
    const row = el('div', 'week-meal-row');
    row.append(line, link);
    meal.append(row, bar);
  } else {
    meal.append(emptyRow('이날은 식사 기록이 없어요.', '식사 기록 →', 'meals.html'));
  }

  box.replaceChildren(title, work, meal);
}

/* ───────── 시작 ───────── */

async function init() {
  renderShell({ activeNav: 'home', pageTitle: '홈 · SOMA.', attribution: getExercise('squat').attribution, overlayHero: true });
  initHeroCopy();
  initHeroScene();
  initSpecularSurfaces();
  initDemo();
  await initStore();
  const profile = getProfile();
  const sessions = getWorkoutSessions();
  const meals = getMealRecords();
  const targets = computeNutritionTargets(profile);
  renderToday(profile, sessions, meals, targets);
  renderWeek(sessions, meals, targets);
}

init();
