import { renderShell, initAccessibleForms, showToast } from './shell.js';
import { initStore, getProfile, saveProfile, computeNutritionTargets } from './store.js';

const $ = (id) => document.getElementById(id);

const NUMBER_FIELDS = ['age', 'heightCm', 'weightKg', 'monthlyDeltaKg', 'muscleLevel'];
const RADIO_FIELDS = ['gender', 'experience', 'goalType'];
const SELECT_FIELDS = ['activityLevel', 'workoutGoal', 'largestMeal', 'cameraDevice'];
const MEAL_LABEL = { breakfast: '아침', lunch: '점심', dinner: '저녁' };
const PROTEIN_RATIO = { lose: 1.8, gain: 1.9, maintain: 1.6 };

const state = {
  saved: null,
  savedSnapshot: '',
  tab: 'body',
  saving: false,
};

const form = () => $('profile-form');
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('ko-KR');

/* ── 폼 ↔ 값 ── */
function normalize(p) {
  return {
    name: String(p.name ?? '').trim(),
    gender: p.gender === 'male' ? 'male' : 'female',
    age: Number(p.age),
    heightCm: Number(p.heightCm),
    weightKg: Number(p.weightKg),
    activityLevel: p.activityLevel || 'light',
    experience: p.experience === 'experienced' ? 'experienced' : 'beginner',
    workoutGoal: p.workoutGoal || 'posture',
    muscleLevel: Number.isFinite(Number(p.muscleLevel)) ? Number(p.muscleLevel) : 50,
    goalType: ['lose', 'maintain', 'gain'].includes(p.goalType) ? p.goalType : 'maintain',
    monthlyDeltaKg: Number(p.monthlyDeltaKg),
    largestMeal: p.largestMeal || 'dinner',
    cameraDevice: p.cameraDevice || 'default',
    voiceFeedback: p.voiceFeedback !== false,
  };
}

function snapshot(values) {
  return JSON.stringify(normalize(values));
}

const TILE_SELECT_LABELS = {
  'f-activity': {
    sedentary: '앉아서 생활',
    light: '가벼움 (주 1~3회)',
    moderate: '보통 (주 3~5회)',
    active: '활동적 (주 6~7회)',
    very_active: '매일 고강도',
  },
  'f-workout-goal': {
    posture: '바른 자세 익히기',
    strength: '하체 근력 키우기',
    fatloss: '체지방 줄이기',
    mobility: '유연성 늘리기',
  },
  'f-largest': {
    breakfast: '아침',
    lunch: '점심',
    dinner: '저녁',
  },
};

function syncTileGroups() {
  for (const id of Object.keys(TILE_SELECT_LABELS)) {
    const sel = $(id);
    const group = sel?.parentElement?.querySelector('.spatial-tile-group');
    if (!group) continue;
    for (const btn of group.children) {
      btn.setAttribute('aria-pressed', String(btn.dataset.value === sel.value));
    }
  }
}

function initTileSelects() {
  for (const [id, labels] of Object.entries(TILE_SELECT_LABELS)) {
    const sel = $(id);
    if (!sel || sel.dataset.tilesBuilt) continue;
    sel.dataset.tilesBuilt = '1';
    sel.classList.add('visually-hidden');
    sel.tabIndex = -1;
    const group = document.createElement('div');
    group.className = 'spatial-tile-group';
    group.setAttribute('role', 'group');
    const lbl = sel.previousElementSibling;
    if (lbl?.textContent) group.setAttribute('aria-label', lbl.textContent);
    for (const opt of sel.options) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'spatial-tile-btn';
      btn.dataset.value = opt.value;
      btn.textContent = labels[opt.value] || opt.textContent;
      const detail = id === 'f-largest' ? {
        breakfast:'아침 40% · 점심 35% · 저녁 25%',
        lunch:'아침 25% · 점심 45% · 저녁 30%',
        dinner:'아침 25% · 점심 35% · 저녁 40%'
      }[opt.value] : id === 'f-activity' ? '× '+computeNutritionTargets({activityLevel:opt.value}).activityFactor : '';
      if(detail){
        const sub=document.createElement('small');
        sub.textContent=detail;
        btn.append(sub);
      }
      btn.setAttribute('aria-pressed', String(opt.value === sel.value));
      btn.addEventListener('click', () => {
        if (sel.value === opt.value) return;
        sel.value = opt.value;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        syncTileGroups();
      });
      group.append(btn);
    }
    sel.after(group);
  }
  syncTileGroups();
}

function writeForm(p) {
  const v = normalize(p);
  const f = form();
  $('f-name').value = v.name;
  for (const key of NUMBER_FIELDS) f.elements[key].value = String(v[key]);
  for (const key of RADIO_FIELDS) {
    for (const r of f.querySelectorAll(`input[name="${key}"]`)) r.checked = r.value === v[key];
  }
  for (const key of SELECT_FIELDS) {
    const sel = f.elements[key];
    if (![...sel.options].some((o) => o.value === v[key])) {
      const opt = new Option(key === 'cameraDevice' ? '저장해 둔 카메라' : v[key], v[key]);
      sel.add(opt);
    }
    sel.value = v[key];
  }
  f.elements.voiceFeedback.checked = v.voiceFeedback;
  syncTileGroups();
}

function readForm() {
  const f = form();
  const radio = (name) => f.querySelector(`input[name="${name}"]:checked`)?.value;
  const out = {
    name: $('f-name').value,
    gender: radio('gender'),
    experience: radio('experience'),
    goalType: radio('goalType'),
    voiceFeedback: f.elements.voiceFeedback.checked,
  };
  for (const key of NUMBER_FIELDS) out[key] = f.elements[key].value === '' ? NaN : Number(f.elements[key].value);
  for (const key of SELECT_FIELDS) out[key] = f.elements[key].value;
  return out;
}

/* 범위를 벗어난 칸은 저장된 값으로 바꿔 미리보기를 계산한다 */
function previewValues() {
  const values = readForm();
  let usedSaved = false;
  for (const key of ['age', 'heightCm', 'weightKg', 'monthlyDeltaKg']) {
    const el = form().elements[key];
    if (!el.disabled && !el.checkValidity()) {
      values[key] = state.saved[key];
      usedSaved = true;
    }
  }
  return { values, usedSaved };
}

/* ── 저장 상태 표시 ── */
function isDirty() {
  return snapshot(readForm()) !== state.savedSnapshot;
}

function renderStatus(extra = '') {
  const badge = $('save-status');
  if (isDirty()) {
    badge.dataset.tone = 'warn';
    badge.textContent = extra ? `미저장 변경 · ${extra}` : '미저장 변경';
  } else {
    badge.dataset.tone = 'ok';
    badge.textContent = '저장됨 · 전체 적용 중';
    $('tab-notice').textContent = '';
  }
}

/* ── 목표 미리보기 ── */
function renderPreview() {
  const { values, usedSaved } = previewValues();
  const t = computeNutritionTargets(values);
  $('pv-kcal').textContent=fmt(t.targetKcal);
  $('preview-title').textContent=t.goalLabel+' 하루 목표';
  $('daily-protein').textContent=fmt(t.proteinG)+' g';
  $('pv-bmr').textContent=fmt(t.bmr)+' kcal';
  $('pv-tdee').textContent=fmt(t.tdee)+' kcal';
  $('pv-bmi').textContent=(values.weightKg/((values.heightCm/100)**2)).toFixed(1);
  t.mealSplit[values.largestMeal]+=t.targetKcal-Object.values(t.mealSplit).reduce((a,b)=>a+b,0);

  let goalText = `${t.goalLabel} · 유지 열량 ${fmt(t.tdee)}kcal 그대로`;
  if (t.goalDelta < 0) goalText = `${t.goalLabel} · 유지 열량 ${fmt(t.tdee)}kcal에서 하루 ${fmt(-t.goalDelta)}kcal 줄임`;
  if (t.goalDelta > 0) goalText = `${t.goalLabel} · 유지 열량 ${fmt(t.tdee)}kcal에서 하루 ${fmt(t.goalDelta)}kcal 더함`;
  $('pv-goal').textContent = goalText;

  $('pv-protein').textContent='단백질 '+fmt(t.proteinG)+'g';
  $('pv-carb').textContent='탄수화물 '+fmt(t.carbG)+'g';
  $('pv-fat').textContent='지방 '+fmt(t.fatG)+'g';
  for (const slot of ['breakfast', 'lunch', 'dinner']) {
    $(`pv-${slot}`).textContent = `${fmt(t.mealSplit[slot])}kcal`;
    $(`pv-l-${slot}`).textContent = values.largestMeal === slot ? `${MEAL_LABEL[slot]} 목표` : MEAL_LABEL[slot]+' 목표';
  }

  $('pv-basis').textContent = t.basisText;
  const weight = Math.max(30, Math.min(200, Number(values.weightKg) || 63));
  const ratio = PROTEIN_RATIO[values.goalType] || 1.6;
  $('pv-protein-basis').textContent = `단백질은 체중 ${weight}kg × ${ratio}g = ${fmt(t.proteinG)}g, 지방은 목표 열량의 25%, 남은 열량은 탄수화물로 채웠어요.`;

  const note = $('pv-note');
  if (usedSaved) {
    note.dataset.tone = 'warn';
    note.textContent = '범위를 벗어난 칸은 저장된 값으로 계산했어요. 칸 아래 안내대로 고쳐 주세요.';
  } else {
    note.dataset.tone = '';
    note.textContent = isDirty() ? '저장 버튼을 누르면 홈·운동·식사 화면의 목표가 이 값으로 바뀌어요.' : '';
  }

  const deltaEl = form().elements.monthlyDeltaKg;
  const maintain = values.goalType === 'maintain';
  deltaEl.disabled = maintain;
  $('hint-delta').textContent = maintain ? '유지 목표에서는 쓰지 않아요.' : '한 달에 바꾸고 싶은 체중이에요.';

  $('out-muscle').textContent = `${Number(values.muscleLevel) || 0}%`;
  const camSel = form().elements.cameraDevice;
  $('pv-camera').textContent = camSel.selectedOptions[0]?.textContent || '기기 기본 카메라';
  $('pv-voice').textContent = values.voiceFeedback ? '켜짐' : '꺼짐';
}

function onFormChange(e) {
  if (e?.target?.validity?.valid) e.target.classList.remove('user-invalid-fallback');
  renderPreview();
  renderStatus();
}

/* ── 저장 ── */
async function onSubmit(e) {
  e.preventDefault();
  if (state.saving) return;
  const f = form();
  let firstBad = null;
  for (const el of f.querySelectorAll('input, select')) {
    if (el.disabled || el.type === 'radio' || el.type === 'checkbox') continue;
    const ok = el.checkValidity();
    el.classList.toggle('user-invalid-fallback', !ok);
    el.setAttribute('aria-invalid', String(!ok));
    if (!ok && !firstBad) firstBad = el;
  }
  if (firstBad) {
    const inDevice = $('panel-device').contains(firstBad);
    if ((state.tab === 'device') !== inDevice) selectTab(inDevice ? 'device' : 'body');
    firstBad.focus();
    renderStatus('고칠 칸이 있어요');
    return;
  }

  const values = normalize(readForm());
  if (f.elements.monthlyDeltaKg.disabled && !f.elements.monthlyDeltaKg.checkValidity()) {
    values.monthlyDeltaKg = state.saved.monthlyDeltaKg;
  }
  state.saving = true;
  $('btn-save').disabled = $('apply-goal').disabled = true;
  try {
    const saved = await saveProfile({ ...values, isConfigured: true });
    state.saved = normalize(saved);
    state.savedSnapshot = snapshot(state.saved);
    writeForm(state.saved);
    renderPreview();
    renderStatus();
    showToast('프로필을 저장했어요. 모든 화면의 목표에 적용돼요.');
  } catch {
    renderStatus('저장하지 못했어요. 다시 눌러 주세요');
  } finally {
    state.saving = false;
    $('btn-save').disabled = $('apply-goal').disabled = false;
  }
}

/* ── 탭 ── */
function selectTab(tab, focus = false) {
  if (tab !== state.tab && isDirty()) {
    $('tab-notice').textContent = '저장하지 않은 변경이 있어요. 탭을 옮겨도 값은 남아 있고, 저장 버튼을 눌러야 다른 화면에 적용돼요.';
  }
  state.tab = tab;
  $('btn-save').hidden = tab !== 'device';
  const pairs = [['body', 'tab-body', 'panel-body'], ['device', 'tab-device', 'panel-device']];
  for (const [id, tabId, panelId] of pairs) {
    const on = id === tab;
    const el = $(tabId);
    el.setAttribute('aria-selected', String(on));
    el.tabIndex = on ? 0 : -1;
    $(panelId).hidden = !on;
    if (on && focus) el.focus();
  }
}

function bindTabs() {
  const tabs = [$('tab-body'), $('tab-device')];
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => selectTab(i === 0 ? 'body' : 'device'));
    tab.addEventListener('keydown', (e) => {
      let next = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') next = 1 - i;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = 1;
      if (next == null) return;
      e.preventDefault();
      selectTab(next === 0 ? 'body' : 'device', true);
    });
  });
}

/* ── 카메라 목록 (권한 요청 없이 이미 허용된 이름만) ── */
async function fillCameras(savedId) {
  const sel = form().elements.cameraDevice;
  if (!navigator.mediaDevices?.enumerateDevices) return;
  try {
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput' && d.deviceId);
    let n = 0;
    for (const d of devices) {
      n += 1;
      if ([...sel.options].some((o) => o.value === d.deviceId)) continue;
      sel.add(new Option(d.label || `카메라 ${n}`, d.deviceId));
    }
    const placeholder = [...sel.options].find((o) => o.value === savedId && o.textContent === '저장해 둔 카메라');
    const real = devices.find((d) => d.deviceId === savedId);
    if (placeholder && real) placeholder.textContent = real.label || '저장해 둔 카메라';
    if (sel.value === savedId) renderPreview();
  } catch {
    // 목록을 못 읽으면 기본 카메라만 둔다.
  }
}

/* ── 시작 ── */
async function main() {
  renderShell({
    activeNav: 'profile',
    pageTitle: '프로필 · SOMA.',
    attribution: '하루 목표 열량: Mifflin-St Jeor 기초대사량 × 활동계수',
  });

  await initStore();
  state.saved = normalize(getProfile());
  initTileSelects();
  writeForm(state.saved);
  void fillCameras(state.saved.cameraDevice);
  state.savedSnapshot = snapshot(readForm());

  const f = form();
  f.addEventListener('input', onFormChange);
  f.addEventListener('change', onFormChange);
  f.addEventListener('submit', onSubmit);
  initAccessibleForms(f);
  bindTabs();
  $('btn-save').hidden=true;

  window.addEventListener('beforeunload', (e) => {
    if (!isDirty()) return;
    e.preventDefault();
    e.returnValue = '';
  });

  if (new URLSearchParams(location.search).get('tab') === 'device') selectTab('device');
  renderPreview();
  renderStatus();
}

main();
