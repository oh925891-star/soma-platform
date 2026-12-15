const LS_PROFILE = 'baro.platform.profile.v1';
const LS_SESSIONS = 'baro.platform.sessions.v1';
const LS_MEALS = 'baro.platform.meals.v1';
const LS_WEIGHTS = 'baro.platform.weights.v1';

const ACTIVITY_FACTORS = {
  sedentary: { label: '앉아서 생활 (거의 안 움직임)', factor: 1.2 },
  light: { label: '가벼운 활동 (주 1~3회 운동)', factor: 1.375 },
  moderate: { label: '보통 활동 (주 3~5회 운동)', factor: 1.55 },
  active: { label: '활동적 (주 6~7회 운동)', factor: 1.725 },
  very_active: { label: '매우 활동적 (고강도 매일)', factor: 1.9 },
};

const DEFAULT_PROFILE = {
  name: '김바로',
  gender: 'female',
  age: 24,
  heightCm: 170,
  weightKg: 63,
  activityLevel: 'light',
  experience: 'beginner',
  workoutGoal: 'posture',
  goalType: 'maintain',
  monthlyDeltaKg: 2,
  largestMeal: 'dinner',
  muscleLevel: 50,
  cameraDevice: 'default',
  voiceFeedback: true,
  updatedAt: new Date().toISOString(),
};

const state = {
  initialized: false,
  backendMode: 'static-fallback',
  serverStatus: {
    mode: 'static-fallback',
    configured: { logmeal: false, gemini: false, mfds: false },
    remainingQuota: 10,
    maxQuota: 10,
    resetAt: null,
  },
  profile: { ...DEFAULT_PROFILE },
  meals: [],
  dailyWeights: {},
  workoutSessions: [],
  recentExerciseId: 'squat',
};

function readLS(key, fallback = null) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeLS(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Ignore storage quota errors in private windows.
  }
}

export function toLocalDateKey(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatRelativeDateLabel(isoOrDateKey, mealPeriod = '') {
  if (!isoOrDateKey) return '';
  const str = String(isoOrDateKey);
  const targetKey = /^\d{4}-\d{2}-\d{2}$/.test(str) ? str : toLocalDateKey(new Date(str));
  if (!targetKey) return '';

  const now = new Date();
  const todayKey = toLocalDateKey(now);
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  const yestKey = toLocalDateKey(yest);

  let prefix = '';
  if (targetKey === todayKey) {
    prefix = '오늘';
  } else if (targetKey === yestKey) {
    prefix = '어제';
  } else {
    const [, mm, dd] = targetKey.split('-');
    prefix = `${Number(mm)}월 ${Number(dd)}일`;
  }

  let period = mealPeriod;
  if (!period && str.includes('T')) {
    const hour = new Date(str).getHours();
    if (hour < 11) period = '아침';
    else if (hour < 16) period = '점심';
    else period = '저녁';
  }
  return period ? `${prefix} ${period}` : prefix;
}

export function computeNutritionTargets(rawProfile = state.profile) {
  const p = { ...DEFAULT_PROFILE, ...rawProfile };
  const weight = Math.max(30, Math.min(200, Number(p.weightKg) || 63));
  const height = Math.max(120, Math.min(230, Number(p.heightCm) || 170));
  const age = Math.max(10, Math.min(100, Number(p.age) || 24));
  const sexOffset = p.gender === 'male' ? 5 : -161;
  const bmr = Math.round(10 * weight + 6.25 * height - 5 * age + sexOffset);

  const act = ACTIVITY_FACTORS[p.activityLevel] || ACTIVITY_FACTORS.light;
  const tdee = Math.round(bmr * act.factor);

  const monthlyDelta = Math.max(0.5, Math.min(6, Number(p.monthlyDeltaKg) || 2));
  const dailyDelta = Math.round((monthlyDelta * 7700) / 30);
  let goalDelta = 0;
  let goalLabel = '체중 유지';
  if (p.goalType === 'lose') {
    goalDelta = -Math.min(700, dailyDelta);
    goalLabel = '체지방 감량';
  } else if (p.goalType === 'gain') {
    goalDelta = Math.min(600, dailyDelta);
    goalLabel = '근육 증량';
  }

  const targetKcal = Math.max(1200, tdee + goalDelta);
  const proteinRatio = p.goalType === 'lose' ? 1.8 : p.goalType === 'gain' ? 1.9 : 1.6;
  const proteinG = Math.round(weight * proteinRatio);
  const fatG = Math.round((targetKcal * 0.25) / 9);
  const remainingKcal = Math.max(200, targetKcal - proteinG * 4 - fatG * 9);
  const carbG = Math.round(remainingKcal / 4);

  const splits = {
    breakfast: { breakfast: 0.4, lunch: 0.35, dinner: 0.25 },
    lunch: { breakfast: 0.25, lunch: 0.45, dinner: 0.3 },
    dinner: { breakfast: 0.25, lunch: 0.35, dinner: 0.4 },
  }[p.largestMeal] || { breakfast: 0.25, lunch: 0.35, dinner: 0.4 };

  const mealSplit = {
    breakfast: Math.round(targetKcal * splits.breakfast),
    lunch: Math.round(targetKcal * splits.lunch),
    dinner: Math.round(targetKcal * splits.dinner),
  };

  const signStr = goalDelta === 0 ? '0' : goalDelta > 0 ? `+${goalDelta}` : `${goalDelta}`;
  const basisText = `Mifflin-St Jeor 기초대사량 ${bmr.toLocaleString()}kcal × 활동계수 ${act.factor} (${act.label}) = 유지 열량 ${tdee.toLocaleString()}kcal (${goalLabel} ${signStr}kcal 적용)`;

  return {
    bmr,
    activityLabel: act.label,
    activityFactor: act.factor,
    tdee,
    goalDelta,
    goalLabel,
    targetKcal,
    proteinG,
    carbG,
    fatG,
    mealSplit,
    basisText,
  };
}

export function computeMealTotals(items = []) {
  let initialKcal = 0;
  let consumedKcal = 0;
  let carbs = 0;
  let protein = 0;
  let fat = 0;
  let initialCarbs = 0;
  let initialProtein = 0;
  let initialFat = 0;

  const enriched = items.map((item) => {
    const servingGrams = Math.max(0, Math.round(Number(item.servingGrams ?? item.grams) || 0));
    const rawLeftover = item.leftoverGrams != null
      ? Number(item.leftoverGrams)
      : Math.round(servingGrams * (Number(item.leftoverRatio) || 0));
    const leftoverGrams = Math.max(0, Math.min(servingGrams, Math.round(rawLeftover)));
    const consumedGrams = Math.max(0, servingGrams - leftoverGrams);
    const per = item.per100g || {};
    const kcalPer100 = Number(per.kcal) || (servingGrams > 0 ? ((Number(item.kcal) || 0) * 100) / servingGrams : 0);
    const cPer100 = Number(per.carbs) || (servingGrams > 0 ? ((Number(item.carbs) || 0) * 100) / servingGrams : 0);
    const pPer100 = Number(per.protein) || (servingGrams > 0 ? ((Number(item.protein) || 0) * 100) / servingGrams : 0);
    const fPer100 = Number(per.fat) || (servingGrams > 0 ? ((Number(item.fat) || 0) * 100) / servingGrams : 0);

    const itemInitialKcal = Math.round((kcalPer100 * servingGrams) / 100);
    const itemConsumedKcal = Math.round((kcalPer100 * consumedGrams) / 100);
    const itemCarbs = Math.round((cPer100 * consumedGrams) / 100);
    const itemProtein = Math.round((pPer100 * consumedGrams) / 100);
    const itemFat = Math.round((fPer100 * consumedGrams) / 100);

    initialKcal += itemInitialKcal;
    consumedKcal += itemConsumedKcal;
    carbs += itemCarbs;
    protein += itemProtein;
    fat += itemFat;
    initialCarbs += Math.round((cPer100 * servingGrams) / 100);
    initialProtein += Math.round((pPer100 * servingGrams) / 100);
    initialFat += Math.round((fPer100 * servingGrams) / 100);

    return {
      ...item,
      servingGrams,
      leftoverGrams,
      consumedGrams,
      leftoverRatio: servingGrams > 0 ? Number((leftoverGrams / servingGrams).toFixed(2)) : 0,
      initialKcal: itemInitialKcal,
      consumedKcal: itemConsumedKcal,
      macros: { carbs: itemCarbs, protein: itemProtein, fat: itemFat },
    };
  });

  return {
    items: enriched,
    initialKcal,
    consumedKcal,
    savedKcal: Math.max(0, initialKcal - consumedKcal),
    macros: { carbs, protein, fat },
    initialMacros: { carbs: initialCarbs, protein: initialProtein, fat: initialFat },
  };
}

async function syncRecordsToServer() {
  if (state.backendMode !== 'local-node') return;
  try {
    await fetch('/api/records', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        meals: state.meals,
        dailyWeights: state.dailyWeights,
        userProfile: state.profile,
        recentExerciseId: state.recentExerciseId,
      }),
    });
  } catch {
    // Keep localStorage copy even if server temporarily disconnected.
  }
}

export async function initStore(force = false) {
  if (state.initialized && !force) return state;

  try {
    const health = await fetch('/api/health', { signal: AbortSignal.timeout(1500) });
    if (health.ok) {
      state.backendMode = 'local-node';
      const st = await fetch('/api/logmeal/status').then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (st) state.serverStatus = st;
    }
  } catch {
    state.backendMode = 'static-fallback';
  }

  let serverRecords = null;
  try {
    const url = state.backendMode === 'local-node' ? '/api/records' : 'data/records.json';
    const resp = await fetch(url);
    if (resp.ok) serverRecords = await resp.json();
  } catch {
    serverRecords = null;
  }

  let seedSessions = [];
  try {
    const resp = await fetch('data/seed-sessions.json');
    if (resp.ok) seedSessions = await resp.json();
  } catch {
    seedSessions = [];
  }

  const lsProfile = readLS(LS_PROFILE, null);
  state.profile = {
    ...DEFAULT_PROFILE,
    ...(serverRecords?.userProfile || {}),
    ...(lsProfile || {}),
  };

  const lsMeals = readLS(LS_MEALS, null);
  const baseMeals = Array.isArray(serverRecords?.meals) ? serverRecords.meals : [];
  if (Array.isArray(lsMeals) && lsMeals.length) {
    const byId = new Map(baseMeals.map((m) => [m.id, m]));
    for (const m of lsMeals) byId.set(m.id, m);
    state.meals = [...byId.values()].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  } else {
    state.meals = [...baseMeals].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  }

  const lsWeights = readLS(LS_WEIGHTS, null);
  state.dailyWeights = {
    ...(serverRecords?.dailyWeights && !Array.isArray(serverRecords.dailyWeights) ? serverRecords.dailyWeights : {}),
    ...(lsWeights && !Array.isArray(lsWeights) ? lsWeights : {}),
  };

  const lsSessions = readLS(LS_SESSIONS, []);
  const sessionMap = new Map((Array.isArray(seedSessions) ? seedSessions : []).map((s) => [s.sessionId, s]));
  for (const s of Array.isArray(lsSessions) ? lsSessions : []) {
    if (s?.sessionId) sessionMap.set(s.sessionId, s);
  }
  state.workoutSessions = [...sessionMap.values()].sort(
    (a, b) => new Date(b.endedAt || b.dateKey) - new Date(a.endedAt || a.dateKey)
  );

  if (serverRecords?.recentExerciseId) {
    state.recentExerciseId = serverRecords.recentExerciseId;
  }

  state.initialized = true;
  return state;
}

export function getBackendMode() {
  return state.backendMode;
}

export function getServerStatus() {
  return { ...state.serverStatus };
}

export function getProfile() {
  return { ...state.profile };
}

export async function saveProfile(nextPartial) {
  const prevWeight = Number(state.profile.weightKg);
  const merged = {
    ...state.profile,
    ...nextPartial,
    updatedAt: new Date().toISOString(),
  };
  state.profile = merged;
  writeLS(LS_PROFILE, merged);

  const newWeight = Number(merged.weightKg);
  if (Number.isFinite(newWeight) && newWeight > 0 && newWeight !== prevWeight) {
    const todayKey = toLocalDateKey(new Date());
    state.dailyWeights[todayKey] = {
      weightKg: newWeight,
      updatedAt: merged.updatedAt,
      isSeed: false,
    };
    writeLS(LS_WEIGHTS, state.dailyWeights);
  }

  window.dispatchEvent(new CustomEvent('baro:profile-changed', { detail: getProfile() }));
  await syncRecordsToServer();
  return getProfile();
}

export function getWorkoutSessions() {
  return [...state.workoutSessions];
}

export function getWorkoutSession(sessionId) {
  return state.workoutSessions.find((s) => s.sessionId === sessionId) || null;
}

export async function saveWorkoutSession(session) {
  if (!session?.sessionId) throw new Error('sessionId is required');
  const normalized = {
    ...session,
    dateKey: session.dateKey || toLocalDateKey(session.endedAt || new Date()),
  };
  const idx = state.workoutSessions.findIndex((s) => s.sessionId === normalized.sessionId);
  if (idx >= 0) {
    state.workoutSessions[idx] = normalized;
  } else {
    state.workoutSessions.unshift(normalized);
  }
  state.workoutSessions.sort((a, b) => new Date(b.endedAt || b.dateKey) - new Date(a.endedAt || a.dateKey));
  state.recentExerciseId = normalized.exercise || state.recentExerciseId;
  writeLS(LS_SESSIONS, state.workoutSessions);
  try {
    localStorage.setItem('baro-last-exercise', state.recentExerciseId);
  } catch {}
  await syncRecordsToServer();
  return normalized;
}

export function getMealRecords() {
  return [...state.meals];
}

export async function saveMealRecord(record) {
  if (!record?.id) throw new Error('meal record id is required');
  const next = {
    ...record,
    timestamp: record.timestamp || new Date().toISOString(),
    dateKey: record.dateKey || toLocalDateKey(record.timestamp || new Date()),
  };
  const idx = state.meals.findIndex((m) => m.id === next.id);
  if (idx >= 0) {
    state.meals[idx] = next;
  } else {
    state.meals.unshift(next);
  }
  state.meals.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  writeLS(LS_MEALS, state.meals);
  await syncRecordsToServer();
  return next;
}

export async function deleteMealRecord(id) {
  state.meals = state.meals.filter((m) => m.id !== id);
  writeLS(LS_MEALS, state.meals);
  await syncRecordsToServer();
}

export function getWeightHistory() {
  return Object.entries(state.dailyWeights || {})
    .map(([dateKey, v]) => ({
      dateKey,
      weightKg: Number(v?.weightKg ?? v),
      updatedAt: v?.updatedAt || `${dateKey}T09:00:00.000Z`,
      isSeed: Boolean(v?.isSeed),
    }))
    .filter((entry) => Number.isFinite(entry.weightKg))
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey));
}

export async function addWeightEntry(weightKg, dateKey = toLocalDateKey(new Date())) {
  const num = Number(Number(weightKg).toFixed(1));
  if (!Number.isFinite(num) || num < 30 || num > 200) {
    throw new Error('체중은 30~200kg 범위여야 합니다.');
  }
  const now = new Date().toISOString();
  state.dailyWeights[dateKey] = { weightKg: num, updatedAt: now, isSeed: false };
  writeLS(LS_WEIGHTS, state.dailyWeights);

  const history = getWeightHistory();
  const latest = history[history.length - 1];
  if (!latest || dateKey >= latest.dateKey) {
    state.profile = { ...state.profile, weightKg: num, updatedAt: now };
    writeLS(LS_PROFILE, state.profile);
    window.dispatchEvent(new CustomEvent('baro:profile-changed', { detail: getProfile() }));
  }

  await syncRecordsToServer();
  return getWeightHistory();
}
