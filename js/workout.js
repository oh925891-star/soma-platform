// workout.js — 운동 화면. ?tab=explore|setup&exercise=<id>&region=<id>&task=<text>
//  explore: 다크 3D 스튜디오에서 10부위를 고르고 부위별 운동 안내를 본다.
//  setup:   지원 4종(exercises.js) 중 하나를 골라 입력 방식·목표 횟수를 정하고 coach.html로 넘어간다.
import { renderShell, setFooterAttribution, showToast } from './shell.js';
import { initStore, getProfile, saveProfile } from './store.js';
import { EXERCISE_IDS, getExercise, isSupportedExercise, setupUrl, coachUrl } from './exercises.js';
import { MUSCLE_REGIONS, MUSCLE_BY_ID, MEDIA_ATTRIBUTION, isRegionId, REGION_FOR_EXERCISE } from './dsd2/muscle-data-platform.js';
import { standFor } from './coach-core/placement.js';
import { createSetupCalibration, renderStandDiagram } from './setup-calibration.js';

const $ = (id) => document.getElementById(id);

const state = {
  tab: 'explore',
  regionId: null,
  exerciseId: 'squat',
  input: 'demo',
  reps: 10,
  task: '',
};

let engine = null;
let stage = null;
let bodyBase = null; // profileToBody 결과(근육량 제외 값의 기준)
let savedMuscleLevel = 50;
let calibration = null; // 모드 B의 실시간 자리 맞추기(setup-calibration.js)

/* ───────── URL ───────── */

function readUrl() {
  const p = new URLSearchParams(location.search);
  const ex = p.get('exercise');
  const region = p.get('region');
  state.task = (p.get('task') || '').trim().slice(0, 140);
  let notice = '';
  state.tab = p.get('tab') === 'setup' ? 'setup' : 'explore';
  if (isSupportedExercise(ex)) state.exerciseId = ex;
  if (state.tab === 'setup' && ex && !isSupportedExercise(ex)) {
    state.tab = 'explore';
    notice = '이 동작은 AI 자세 코치가 아직 지원하지 않아요. 3D 근육에서 동작 가이드를 확인해 주세요.';
  }
  if (isRegionId(region)) state.regionId = region;
  else if (state.tab === 'explore' && isSupportedExercise(ex)) state.regionId = REGION_FOR_EXERCISE[ex];
  return notice;
}

function writeUrl() {
  const p = new URLSearchParams();
  p.set('tab', state.tab);
  if (state.tab === 'setup') p.set('exercise', state.exerciseId);
  if (state.tab === 'explore' && state.regionId) p.set('region', state.regionId);
  if (state.task) p.set('task', state.task);
  history.replaceState(null, '', `workout.html?${p.toString()}`);
}

/* ───────── 탭 공통 ───────── */

function wireTablist(list, onSelect) {
  list.addEventListener('click', (e) => {
    const tab = e.target.closest('[role="tab"]');
    if (tab) onSelect(tab);
  });
  list.addEventListener('keydown', (e) => {
    const tabs = [...list.querySelectorAll('[role="tab"]')];
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    let next = -1;
    if (e.key === 'ArrowRight') next = (i + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') next = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    tabs[next].focus();
    onSelect(tabs[next]);
  });
}

function markTabs(list, selected) {
  for (const tab of list.querySelectorAll('[role="tab"]')) {
    const on = tab === selected;
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
  }
}

function setTab(tab, { focusRegion = true } = {}) {
  state.tab = tab;
  document.body.classList.toggle('is-workout-3d', tab === 'explore');
  document.body.classList.toggle('drawer-open', tab === 'explore' && !!state.regionId);
  markTabs(document.querySelector('.workout-mode-tabs'), $(`mode-tab-${tab}`));
  $('panel-explore').hidden = tab !== 'explore';
  $('panel-setup').hidden = tab !== 'setup';
  $('workout-title').textContent = tab === 'explore' ? '3D 근육으로 운동 고르기' : '자세 코치 준비';
  if (tab === 'explore') {
    calibration.close();
    setFooterAttribution(MEDIA_ATTRIBUTION);
    stage?.start();
    stage?.resize();
    requestAnimationFrame(() => stage?.resize());
    if (focusRegion && stage && state.regionId) stage.focusRegion(state.regionId);
  } else {
    stage?.stop();
    setExercise(state.exerciseId);
  }
  writeUrl();
}

/* ───────── 모드 A: 3D 근육 탐색 ───────── */

/* 3D 메쉬·핫스팟·하단 부위 버튼이 같은 근육 프리뷰(stage.setHoveredRegion)를 쓴다.
   프리뷰는 보조 피드백이다. 선택은 여전히 클릭·Enter로 한다. */
function previewRegion(id, on) {
  if (!stage) return;
  if (on) stage.setHoveredRegion(id);
  else if (stage.hoveredRegionId === id) stage.setHoveredRegion(null);
}

function bindRegionPreview(b, id) {
  b.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') previewRegion(id, true); });
  b.addEventListener('pointerleave', () => previewRegion(id, false));
  // 키보드 포커스에서만 띄운다(마우스 클릭으로 생긴 포커스는 바로 선택으로 이어진다).
  b.addEventListener('focus', () => { if (b.matches(':focus-visible')) previewRegion(id, true); });
  b.addEventListener('blur', () => previewRegion(id, false));
}

function buildRegionButtons(container) {
  container.replaceChildren(...MUSCLE_REGIONS.map((r) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'region-btn';
    b.dataset.region = r.id;
    b.textContent = r.nameKo;
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => toggleRegion(r.id));
    bindRegionPreview(b, r.id);
    return b;
  }));
}

function syncRegionButtons() {
  for (const b of document.querySelectorAll('.region-btn')) {
    b.setAttribute('aria-pressed', String(b.dataset.region === state.regionId));
  }
  // 드로어가 열린 뒤의 목록 폭을 기준으로 선택 부위를 보이게 한다.
  if (state.regionId) requestAnimationFrame(revealSelectedRegion);
  for (const h of document.querySelectorAll('.hotspot')) {
    h.setAttribute('aria-pressed', String(h.dataset.region === state.regionId));
  }
}

function revealSelectedRegion() {
  const list = $('region-list');
  const selected = list.querySelector('[aria-pressed="true"]');
  if (!selected || !list.clientWidth || list.scrollWidth <= list.clientWidth) return;
  const item = selected.getBoundingClientRect();
  const bounds = list.getBoundingClientRect();
  if (item.left < bounds.left || item.right > bounds.right) {
    list.scrollLeft += item.left - bounds.left - (bounds.width - item.width) / 2;
  }
}

/** 하단 버튼·핫스팟·3D 메쉬 공통: 이미 고른 부위를 다시 누르면 전신으로 돌아간다(전신 보기·X·Esc와 같다). */
function toggleRegion(id) {
  if (state.regionId === id) clearRegion();
  else selectRegion(id);
}

function selectRegion(id) {
  if (!isRegionId(id)) return;
  state.regionId = id;
  syncRegionButtons();
  renderRegionDetail(MUSCLE_BY_ID[id]);
  if (stage) {
    stage.focusRegion(id);
    $('reset-view').disabled = false;
    syncFlipLabel();
  }
  writeUrl();
}

function clearRegion() {
  const prevId = state.regionId;
  const wasInsideDrawer = $('region-panel')?.contains(document.activeElement);
  state.regionId = null;
  syncRegionButtons();
  renderRegionDetail(null);
  if (stage) {
    stage.goToExplore();
    $('reset-view').disabled = true;
    syncFlipLabel();
  }
  writeUrl();
  if (wasInsideDrawer && state.tab === 'explore') {
    const target = (prevId && document.querySelector(`#region-list [data-region="${prevId}"]`)) || $('mode-tab-explore');
    target?.focus();
  }
}

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function renderRegionExercise(ex) {
  const list = $('exercise-list');
  const ctaSlot = $('drawer-cta-slot');

  const li = el('li', 'exercise-item');
  const img = el('img', 'exercise-gif');
  img.src = ex.gifUrl;
  img.alt = ex.gifAlt;
  img.width = 104;
  img.height = 104;
  img.loading = 'lazy';
  img.decoding = 'async';

  const head = el('div', 'exercise-head');
  head.append(el('h3', 'exercise-title', ex.title), el('p', 'exercise-meta', `${ex.level} · ${ex.reps}`));
  const coachId = isSupportedExercise(ex.coachExerciseId) ? ex.coachExerciseId : null;
  if (!coachId) head.append(el('p', 'guide-only', '동작 가이드 전용 · AI 자세 코치 미지원'));

  const body = el('div', 'exercise-body');
  const cues = el('ol', 'exercise-cues');
  cues.append(...ex.cues.map((c) => el('li', null, c)));
  const notes = el('div', 'exercise-notes');
  const mistake = el('p', 'exercise-note');
  mistake.append(el('b', null, '주의 '), document.createTextNode(ex.mistake));
  const breath = el('p', 'exercise-note');
  breath.append(el('b', null, '호흡 '), document.createTextNode(ex.breath));
  notes.append(mistake, breath);
  body.append(cues, notes);

  li.append(img, head, body);
  list.replaceChildren(li);
  list.hidden = false;

  if (ctaSlot) {
    if (coachId) {
      const exData = getExercise(coachId);
      const a = el('a', 'btn-primary exercise-coach', `${exData.name} 자세 코치 준비 →`);
      a.href = setupUrl(coachId);
      a.addEventListener('click', (e) => {
        e.preventDefault();
        state.exerciseId = coachId;
        setTab('setup');
        $('mode-tab-setup').focus();
      });
      const halo = el('div', 'soma-cta-halo drawer-cta-halo');
      halo.append(a);
      ctaSlot.replaceChildren(halo);
    } else {
      const note = el('p', 'drawer-guide-note', '이 동작은 운동 가이드를 보고 따라 하는 종목이에요.');
      ctaSlot.replaceChildren(note);
    }
    ctaSlot.hidden = false;
  }
  $('region-detail').scrollTop = 0;
}

function renderRegionDetail(region) {
  const list = $('exercise-list');
  const tabs = $('drawer-ex-tabs');
  const ctaSlot = $('drawer-cta-slot');
  const panel = $('region-panel');
  const open = !!region;
  panel.classList.toggle('is-open', open);
  panel.setAttribute('aria-hidden', String(!open));
  panel.inert = !open;
  document.body.classList.toggle('drawer-open', state.tab === 'explore' && open);

  if (!region) {
    $('region-name').textContent = '부위를 고르세요';
    $('region-anatomy').textContent = '3D 인체의 빛나는 점이나 하단 부위 버튼을 눌러 보세요.';
    $('region-desc').hidden = true;
    list.hidden = true;
    list.replaceChildren();
    if (tabs) { tabs.hidden = true; tabs.replaceChildren(); }
    if (ctaSlot) { ctaSlot.hidden = true; ctaSlot.replaceChildren(); }
    return;
  }
  $('region-name').textContent = region.nameKo;
  $('region-anatomy').textContent = region.anatomyLabel;
  $('region-desc').textContent = region.shortDesc;
  $('region-desc').hidden = false;

  const exercises = region.exercises || [];
  let activeIdx = 0;
  if (tabs && exercises.length > 1) {
    const syncTabs = (idx) => {
      activeIdx = idx;
      for (const b of tabs.children) {
        const on = Number(b.dataset.idx) === idx;
        b.setAttribute('aria-selected', String(on));
        b.tabIndex = on ? 0 : -1;
      }
      renderRegionExercise(exercises[idx]);
    };
    tabs.replaceChildren(...exercises.map((ex, idx) => {
      const b = el('button', 'drawer-ex-tab', ex.title);
      b.type = 'button';
      b.role = 'tab';
      b.dataset.idx = String(idx);
      b.setAttribute('aria-selected', String(idx === 0));
      b.tabIndex = idx === 0 ? 0 : -1;
      b._select = () => syncTabs(idx);
      return b;
    }));
    tabs.hidden = false;
    syncTabs(activeIdx);
  } else {
    if (tabs) { tabs.hidden = true; tabs.replaceChildren(); }
    if (exercises[0]) renderRegionExercise(exercises[0]);
  }
}

function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGL2RenderingContext && c.getContext('webgl2')) || !!c.getContext('webgl');
  } catch {
    return false;
  }
}

function showStudioFallback(message) {
  $('studio-status').hidden = true;
  $('studio-bar').hidden = true;
  $('hotspot-layer').replaceChildren();
  $('studio-fallback-text').textContent = message;
  $('studio-fallback').hidden = false;
}

function buildHotspots() {
  const layer = $('hotspot-layer');
  layer.replaceChildren(...MUSCLE_REGIONS.map((r) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'hotspot';
    b.dataset.region = r.id;
    b.hidden = true;
    b.tabIndex = -1;
    b.style.pointerEvents = 'none';
    b.setAttribute('aria-hidden', 'true');
    b.setAttribute('aria-label', `${r.nameKo} 부위 보기`);
    b.setAttribute('aria-pressed', 'false');
    const pulse = el('span', 'hotspot-pulse');
    pulse.setAttribute('aria-hidden', 'true');
    const ring = el('span', 'hotspot-ring');
    ring.setAttribute('aria-hidden', 'true');
    const core = el('span', 'hotspot-core');
    core.setAttribute('aria-hidden', 'true');
    b.append(pulse, ring, core, el('span', 'hotspot-label', r.nameKo));
    b.addEventListener('click', () => toggleRegion(r.id));
    bindRegionPreview(b, r.id);
    return b;
  }));
}

function updateHotspots() {
  if (!stage) return;
  const layer = $('hotspot-layer');
  for (const p of stage.projectHotspots()) {
    const b = layer.querySelector(`[data-region="${p.id}"]`);
    if (!b) continue;
    // 카메라 반대쪽(뒷면)·화면 밖 핫스팟은 숨기고 누를 수도, 탭으로 갈 수도 없게 한다.
    const show = p.visible;
    if (b.hidden === show) {
      // 숨겨지는 핫스팟에서는 pointerleave가 오지 않을 수 있어 프리뷰를 직접 내린다.
      if (!show && (b.matches(':hover') || document.activeElement === b)) previewRegion(p.id, false);
      if (!show && document.activeElement === b) $('stage-host').focus?.();
      b.hidden = !show;
      b.tabIndex = show ? 0 : -1;
      b.style.pointerEvents = show ? '' : 'none';
      b.setAttribute('aria-hidden', String(!show));
    }
    if (show) b.style.transform = `translate(${p.x}px, ${p.y}px)`;
  }
}

function syncFlipLabel() {
  if (!stage) return;
  $('flip-view').textContent = stage.isFlippedBack ? '앞모습 보기' : '뒷모습 보기';
}

/* 근육량 슬라이더 */
let morphRaf = 0;
let xrayTimer = 0;
function applyMuscle(level, { preview = true } = {}) {
  const v = Math.max(0, Math.min(100, Math.round(Number(level) || 0)));
  const range = $('muscle-range');
  range.value = String(v);
  range.style.setProperty('--control-value', String(v));
  range.setAttribute('aria-valuetext', `근육량 ${v}%`);
  $('muscle-value').textContent = `${v}%`;
  $('muscle-save').hidden = v === savedMuscleLevel;
  if (!engine || !stage || !bodyBase) return;
  cancelAnimationFrame(morphRaf);
  morphRaf = requestAnimationFrame(() => {
    engine.updateShape({ ...bodyBase, muscle: v / 100 });
    stage.setMuscleAmount(v / 100);
  });
  if (preview) {
    stage.setXrayPreview(true);
    clearTimeout(xrayTimer);
    xrayTimer = setTimeout(() => stage?.setXrayPreview(false), 900);
  }
}

async function initStudio() {
  const status = $('studio-status');
  status.hidden = false;
  status.textContent = '3D 인체 모델 불러오는 중...';
  if (!hasWebGL()) {
    showStudioFallback('이 기기에서는 3D 화면(WebGL)을 열 수 없어요. 아래 목록에서 부위를 고르세요.');
    return;
  }
  try {
    const [{ ParametricBodyEngine, profileToBody }, { LightStudioStage }] = await Promise.all([
      import('./dsd2/body-engine.js'),
      import('./dsd2/scene-stage-light.js'),
    ]);
    engine = await ParametricBodyEngine.load('assets/dsd2/body');
    bodyBase = profileToBody(getProfile());
    engine.updateShape(bodyBase);
    stage = new LightStudioStage($('stage-host'), engine, {
      drawer: $('region-panel'),
      toolbar: $('studio-bar'),
      onMuscleSelect: (id) => toggleRegion(id),
      onOrientation: syncFlipLabel,
      onFrame: updateHotspots,
    });
    stage.setMuscleAmount(bodyBase.muscle);
    buildHotspots();
    stage.goToExplore(true);
    if (state.regionId) {
      stage.focusRegion(state.regionId, true);
      $('reset-view').disabled = false;
    }
    syncFlipLabel();
    syncRegionButtons();
    status.hidden = true;
    $('studio-bar').hidden = false;
    if (state.tab === 'explore') stage.start();
  } catch (err) {
    console.error('[workout] 3D 스튜디오 실패', err);
    stage?.dispose();
    stage = null;
    engine = null;
    showStudioFallback('3D 인체 모델을 불러오지 못했어요. 아래 목록에서 부위를 고르세요.');
  }
}

function syncProfileChip(profile) {
  const chip = $('body-summary-text');
  if (!chip || !profile) return;
  const g = profile.gender === 'male' ? '남성' : profile.gender === 'neutral' ? '중립' : '여성';
  const age = Number(profile.age) || 24;
  const h = Number(profile.heightCm) || 170;
  const w = Number(profile.weightKg) || 63;
  chip.textContent = `${g} · ${age}세 · ${h}cm · ${w}kg`;
}

function initExplore() {
  buildRegionButtons($('region-list'));
  buildRegionButtons($('fallback-regions'));
  wireTablist($('drawer-ex-tabs'), (tab) => tab._select?.());
  renderRegionDetail(state.regionId ? MUSCLE_BY_ID[state.regionId] : null);
  syncRegionButtons();

  const profile = getProfile();
  syncProfileChip(profile);
  savedMuscleLevel = Math.round(Number.isFinite(Number(profile.muscleLevel)) ? Number(profile.muscleLevel) : 50);
  applyMuscle(savedMuscleLevel, { preview: false });

  $('muscle-range').addEventListener('input', (e) => applyMuscle(e.target.value));
  $('muscle-save').addEventListener('click', async () => {
    const v = Number($('muscle-range').value);
    await saveProfile({ muscleLevel: v });
    savedMuscleLevel = v;
    $('muscle-save').hidden = true;
    showToast(`근육량 ${v}%를 내 프로필에 저장했어요.`);
  });
  window.addEventListener('baro:profile-changed', (e) => {
    const p = e.detail || getProfile();
    syncProfileChip(p);
    if (!engine) return;
    import('./dsd2/body-engine.js').then(({ profileToBody }) => {
      bodyBase = profileToBody(p);
      savedMuscleLevel = Math.round(bodyBase.muscle * 100);
      applyMuscle(savedMuscleLevel, { preview: false });
    });
  });

  $('flip-view').addEventListener('click', () => {
    stage?.flipView();
    syncFlipLabel();
  });
  $('reset-view').addEventListener('click', clearRegion);
  $('drawer-close').addEventListener('click', clearRegion);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.tab === 'explore' && state.regionId) {
      clearRegion();
    }
  });
  initStudio();
}

/* ───────── 모드 B: 코치 준비 ───────── */

/** 지금 고른 종목·횟수·입력·과제로 여는 코치 화면 주소 */
function coachHref() {
  const mode = { demo: 'demo', file: 'upload' }[state.input] || 'live';
  let href = coachUrl(state.exerciseId, mode, { reps: state.reps, input: state.input, autostart: true });
  if (state.task) href += `&task=${encodeURIComponent(state.task)}`;
  return href;
}

/** 자리 확인 3단계가 끝나면 시작 버튼이 켜진다. 끝나기 전에는 건너뛰기 링크로도 시작할 수 있다. */
function syncCta() {
  const { ready, fileReady, countdown } = calibration.snapshot();
  const start = $('coach-start');
  const skip = $('coach-skip');
  const needsFile = state.input === 'file' && !fileReady;
  const canStart = ready && !needsFile;
  if (canStart) {
    start.href = coachHref();
    start.removeAttribute('role');
    start.removeAttribute('tabindex');
  } else {
    start.removeAttribute('href');
    start.setAttribute('role', 'link');
    start.tabIndex = 0;
  }
  skip.href = coachHref();
  start.setAttribute('aria-disabled', String(!canStart));
  const skipHidden = canStart || needsFile;
  if (skipHidden && document.activeElement === skip) start.focus({ preventScroll: true });
  skip.hidden = skipHidden;
  $('coach-start-note').textContent = needsFile ? '영상을 먼저 골라 주세요.'
    : countdown ? `${countdown}초 뒤 자동으로 시작해요`
      : canStart ? '준비 완료 · 지금 자세 코치를 시작할 수 있어요'
        : '자리 확인 세 가지가 켜지면 시작할 수 있어요.';
}

/** 폰이 연결되면 어느 입력을 보고 있었든 폰 카메라 탭으로 바뀐다. */
function onInputSync(input) {
  state.input = input;
  markTabs($('input-tabs'), $(`input-${input}`));
  syncInputInfo();
}

function syncInputInfo() {
  setFooterAttribution(state.input === 'demo' ? getExercise(state.exerciseId).attribution : '카메라 영상은 이 기기 안에서만 처리해요');
  syncCta();
}

function buildExSwitch() {
  const wrap = $('ex-switch');
  wrap.replaceChildren(...EXERCISE_IDS.map((id) => {
    const ex = getExercise(id);
    const b = el('button', 'ex-option', ex.name);
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.dataset.ex = id;
    b.addEventListener('click', () => setExercise(id));
    return b;
  }));
  wrap.addEventListener('keydown', (e) => {
    const opts = [...wrap.children];
    const i = opts.indexOf(document.activeElement);
    if (i < 0) return;
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = opts[(i + step + opts.length) % opts.length];
    next.focus();
    setExercise(next.dataset.ex);
  });
}

function setExercise(id) {
  if (!isSupportedExercise(id)) {
    showToast('이 동작은 AI 자세 코치가 아직 지원하지 않아요.');
    setTab('explore');
    return;
  }
  state.exerciseId = id;
  const ex = getExercise(id);
  for (const b of $('ex-switch').children) {
    const on = b.dataset.ex === id;
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on ? 0 : -1;
  }
  $('setup-ex-name').textContent = ex.fullName;
  $('setup-view-badge').textContent = ex.view;
  $('setup-view').textContent = standFor(id).text;
  $('setup-target-angle').textContent = ex.targetRange?.label || '';
  $('setup-muscles').replaceChildren(...(ex.primaryMuscles || []).map((m) => el('span', 'setup-muscle-chip', m)));
  $('setup-cues').replaceChildren(...ex.setupCues.slice(0, 2).map((c) => el('li', null, c)));
  renderStandDiagram(id);
  // 이전 종목의 영상·잔상·점검을 비우고 새 종목으로 다시 맞춘다(폰 연결은 종목과 무관하니 유지)
  calibration.open({ exerciseId: id, input: state.input });
  syncInputInfo();
  if (state.tab === 'setup') writeUrl();
}

function setInput(input) {
  if (state.input === input) return;
  state.input = input;
  markTabs($('input-tabs'), $(`input-${input}`));
  calibration.open({ exerciseId: state.exerciseId, input });
  syncInputInfo();
}

function wireCoachLinks() {
  const start = $('coach-start');
  const blocked = () => start.getAttribute('aria-disabled') === 'true';
  // aria-disabled는 상태만 알리므로 누르기와 키보드 실행은 직접 막는다(초점은 남겨 이유를 읽을 수 있게 한다).
  start.addEventListener('keydown', (e) => {
    if (blocked() && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
  });
  for (const link of [start, $('coach-skip')]) {
    link.addEventListener('click', (e) => {
      if (link === start && blocked()) { e.preventDefault(); return; }
      if (e.ctrlKey || e.metaKey || e.shiftKey) return; // 새 탭으로 열면 이 화면은 그대로 둔다
      calibration.prepareNavigate();
    });
  }
}

function initSetup() {
  calibration = createSetupCalibration({ getGoUrl: coachHref, onChange: () => { if (calibration) syncCta(); }, onInputSync });
  buildExSwitch();
  wireCoachLinks();
  if (state.task) {
    $('setup-task').textContent = `이번 세트 목표 과제: ${state.task}`;
    $('setup-task').hidden = false;
  }
  wireTablist($('input-tabs'), (tab) => setInput(tab.dataset.input));
  $('reps-options').addEventListener('change', (e) => {
    state.reps = Number(e.target.value) || 10;
    syncCta();
  });
  $('setup-file').addEventListener('change', (e) => {
    calibration.chooseFile(e.target.files?.[0]);
    e.target.value = '';
  });
  $('back-explore').addEventListener('click', (e) => {
    e.preventDefault();
    state.regionId = REGION_FOR_EXERCISE[state.exerciseId] || state.regionId;
    syncRegionButtons();
    renderRegionDetail(state.regionId ? MUSCLE_BY_ID[state.regionId] : null);
    setTab('explore');
    const target = (state.regionId && document.querySelector(`#region-list [data-region="${state.regionId}"]`)) || $('mode-tab-explore');
    target?.focus();
  });
  window.addEventListener('resize', () => {
    if (state.regionId && state.tab === 'explore') revealSelectedRegion();
  });
}

/* ───────── 포인터를 따라가는 유리 반사광 ───────── */

function initSpecularSurfaces() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || window.matchMedia('(hover: none)').matches) return;
  for (const surface of document.querySelectorAll('[data-specular]')) {
    surface.addEventListener('pointermove', (e) => {
      const box = surface.getBoundingClientRect();
      surface.style.setProperty('--mx', `${Math.round(e.clientX - box.left)}px`);
      surface.style.setProperty('--my', `${Math.round(e.clientY - box.top)}px`);
    }, { passive: true });
  }
}

/* ───────── 시작 ───────── */

async function init() {
  renderShell({ activeNav: 'workout', pageTitle: '운동 · SOMA.', attribution: MEDIA_ATTRIBUTION });
  await initStore();
  const notice = readUrl();
  wireTablist(document.querySelector('.workout-mode-tabs'), (tab) => setTab(tab.id === 'mode-tab-setup' ? 'setup' : 'explore'));
  initSetup();
  initExplore();
  initSpecularSurfaces();
  setTab(state.tab, { focusRegion: false });
  if (notice) showToast(notice);
}

init();
