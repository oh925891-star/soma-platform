import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = __dirname;
const DATA_DIR = path.join(ROOT_DIR, 'data');
const RECORDS_PATH = path.join(DATA_DIR, 'records.json');
const TRANSLATIONS_PATH = path.join(DATA_DIR, 'food-translations.json');
const KEY_ENV_PATH = 'C:\\Users\\lsh46\\Documents\\카카오톡 받은 파일\\새 폴더 (3)\\DSD_식단_1212\\DSD_식단\\key.env';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream',
  '.hdr': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
};

function parsePortArg() {
  const idx = process.argv.indexOf('--port');
  if (idx !== -1 && process.argv[idx + 1]) {
    const p = Number(process.argv[idx + 1]);
    if (Number.isInteger(p) && p > 0 && p < 65536) return p;
  }
  const envPort = Number(process.env.PORT);
  return Number.isInteger(envPort) && envPort > 0 && envPort < 65536 ? envPort : 4173;
}

function loadRuntimeKeys() {
  const keys = {};
  try {
    if (fs.existsSync(KEY_ENV_PATH)) {
      const lines = fs.readFileSync(KEY_ENV_PATH, 'utf8').split(/\r?\n/);
      for (const raw of lines) {
        const line = raw.replace(/^\uFEFF/, '').trim();
        if (!line || line.startsWith('#')) continue;
        const eq = line.indexOf('=');
        if (eq <= 0) continue;
        const k = line.slice(0, eq).trim();
        const v = line.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
        if (k && v) keys[k] = v;
      }
    }
  } catch {
    // Key file is optional; runtime operates cleanly without exposing details.
  }
  return keys;
}

const RUNTIME_KEYS = loadRuntimeKeys();
const HOURLY_LIMIT = 10;
const rateHistory = new Map();

function getRateState(ip = '127.0.0.1') {
  const now = Date.now();
  const windowMs = 60 * 60 * 1000;
  const active = (rateHistory.get(ip) || []).filter((ts) => now - ts < windowMs);
  rateHistory.set(ip, active);
  const oldest = active.length ? active[0] : now;
  const resetAt = new Date(oldest + windowMs).toISOString();
  return {
    used: active.length,
    remainingQuota: Math.max(0, HOURLY_LIMIT - active.length),
    maxQuota: HOURLY_LIMIT,
    resetAt,
  };
}

function consumeRateQuota(ip = '127.0.0.1') {
  const state = getRateState(ip);
  if (state.remainingQuota <= 0) return { allowed: false, ...state };
  const list = rateHistory.get(ip) || [];
  list.push(Date.now());
  rateHistory.set(ip, list);
  return { allowed: true, ...getRateState(ip) };
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

async function readJsonBody(req, maxBytes = 15 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw new Error('PAYLOAD_TOO_LARGE');
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

function decodeBase64Image(input) {
  const match = String(input || '').match(/^data:([^;]+);base64,(.+)$/);
  if (match) {
    return { mimeType: match[1], buffer: Buffer.from(match[2], 'base64') };
  }
  return { mimeType: 'image/jpeg', buffer: Buffer.from(String(input || ''), 'base64') };
}

async function getLogMealEffectiveToken(apiKey) {
  const resp = await fetch('https://api.logmeal.com/v2/users/APIUsers', {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(12000),
  });
  if (resp.ok) {
    const users = await resp.json();
    if (Array.isArray(users) && users.length && users[0]?.token) {
      return users[0].token;
    }
  }
  return apiKey;
}

async function runLogMealSegmentation(imageBuffer, mimeType) {
  const apiKey = RUNTIME_KEYS.LOGMEAL_API_KEY;
  if (!apiKey) {
    const err = new Error('LogMeal API 키가 설정되어 있지 않습니다. 수동 입력 또는 샘플을 이용해 주세요.');
    err.statusCode = 503;
    throw err;
  }
  const token = await getLogMealEffectiveToken(apiKey);
  const ext = mimeType.includes('png') ? 'png' : 'jpg';
  const form = new FormData();
  form.append('image', new Blob([imageBuffer], { type: mimeType }), `meal.${ext}`);

  const segResp = await fetch('https://api.logmeal.com/v2/image/segmentation/complete', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
    signal: AbortSignal.timeout(25000),
  });
  if (!segResp.ok) {
    const err = new Error(`LogMeal 인식 응답 오류 (${segResp.status})`);
    err.statusCode = 502;
    throw err;
  }
  const seg = await segResp.json();
  const imageId = seg.imageId;

  let nut = null;
  if (imageId) {
    const nutResp = await fetch('https://api.logmeal.com/v2/nutrition/recipe/nutritionalInfo', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ imageId }),
      signal: AbortSignal.timeout(20000),
    });
    if (nutResp.ok) nut = await nutResp.json();
  }

  const segList = Array.isArray(seg.segmentation_results) ? seg.segmentation_results : [];
  const items = segList.map((entry, idx) => {
    const top = Array.isArray(entry.recognition_results) && entry.recognition_results[0] ? entry.recognition_results[0] : {};
    const name = top.name || `음식 ${idx + 1}`;
    const box = entry.food_item_position || {};
    const info = nut?.nutritional_info_per_item?.find((x) => x.food_item_position?.id === box.id) || {};
    const kcal = Math.round(Number(info.nutritional_info?.calories ?? 180));
    const carbs = Math.round(Number(info.nutritional_info?.totalNutrients?.CHOCDF?.quantity ?? 18));
    const protein = Math.round(Number(info.nutritional_info?.totalNutrients?.PROCNT?.quantity ?? 10));
    const fat = Math.round(Number(info.nutritional_info?.totalNutrients?.FAT?.quantity ?? 7));
    const grams = Math.round(Number(info.serving_size ?? 150)) || 150;
    const scale = 100 / Math.max(1, grams);
    return {
      foodItemId: `lm-${imageId || Date.now()}-${idx}`,
      name,
      servingGrams: grams,
      leftoverGrams: 0,
      u: typeof box.center?.x === 'number' ? Math.max(0.08, Math.min(0.92, box.center.x)) : 0.25 + (idx % 3) * 0.25,
      v: typeof box.center?.y === 'number' ? Math.max(0.12, Math.min(0.88, box.center.y)) : 0.35 + Math.floor(idx / 3) * 0.28,
      per100g: {
        kcal: Math.round(kcal * scale),
        carbs: Number((carbs * scale).toFixed(1)),
        protein: Number((protein * scale).toFixed(1)),
        fat: Number((fat * scale).toFixed(1)),
      },
    };
  });

  return { logmeal_image_id: imageId, items };
}

function readRecordsSafe() {
  if (!fs.existsSync(RECORDS_PATH)) {
    return { schemaVersion: 1, updatedAt: new Date().toISOString(), meals: [], dailyWeights: {}, userProfile: {} };
  }
  return JSON.parse(fs.readFileSync(RECORDS_PATH, 'utf8'));
}

function writeRecordsAtomic(payload) {
  const tmpPath = `${RECORDS_PATH}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
  fs.renameSync(tmpPath, RECORDS_PATH);
}

function serveStatic(req, res, pathname) {
  const safePath = pathname === '/' ? '/index.html' : pathname;
  const normalized = path.posix.normalize(safePath);
  if (normalized.includes('..')) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  const rel = normalized.replace(/^\/+/, '');
  const fullPath = path.resolve(ROOT_DIR, rel);
  if (!fullPath.startsWith(path.resolve(ROOT_DIR))) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }

  const stat = fs.statSync(fullPath);
  const ext = path.extname(fullPath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const rangeHeader = req.headers.range;

  if (rangeHeader && stat.size > 0) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
    if (!match) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      res.end();
      return;
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(stat.size - 1, Number(match[2])) : stat.size - 1;
    if (start > end || start >= stat.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      res.end();
      return;
    }
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
      'Content-Type': mime,
    });
    fs.createReadStream(fullPath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': stat.size,
    'Accept-Ranges': 'bytes',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
  });
  fs.createReadStream(fullPath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = decodeURIComponent(url.pathname);
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1');

    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, platform: 'baro', mode: 'local-node' });
    }

    if (req.method === 'GET' && pathname === '/api/logmeal/status') {
      const rate = getRateState(ip);
      return sendJson(res, 200, {
        ok: true,
        mode: 'local-server',
        configured: {
          logmeal: Boolean(RUNTIME_KEYS.LOGMEAL_API_KEY),
          gemini: Boolean(RUNTIME_KEYS.GEMINI_API_KEY),
          mfds: Boolean(RUNTIME_KEYS.MFDS_API_KEY),
        },
        ...rate,
      });
    }

    if (pathname === '/api/records') {
      if (req.method === 'GET') {
        return sendJson(res, 200, readRecordsSafe());
      }
      if (req.method === 'POST') {
        const body = await readJsonBody(req);
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          return sendJson(res, 400, { ok: false, error: 'INVALID_RECORDS_PAYLOAD' });
        }
        const current = readRecordsSafe();
        const next = {
          ...current,
          ...body,
          schemaVersion: 1,
          updatedAt: new Date().toISOString(),
        };
        writeRecordsAtomic(next);
        return sendJson(res, 200, { ok: true, updatedAt: next.updatedAt });
      }
    }

    if (req.method === 'POST' && pathname === '/api/analyze') {
      const quota = consumeRateQuota(ip);
      if (!quota.allowed) {
        return sendJson(res, 429, {
          ok: false,
          error: 'RATE_LIMIT_EXCEEDED',
          message: '시간당 최대 10회 분석 한도에 도달했습니다.',
          ...quota,
        });
      }
      const body = await readJsonBody(req);
      if (!body?.image) {
        return sendJson(res, 400, { ok: false, error: 'MISSING_IMAGE', message: '분석할 음식 사진이 없습니다.', ...quota });
      }
      const { mimeType, buffer } = decodeBase64Image(body.image);
      const analysis = await runLogMealSegmentation(buffer, mimeType);
      return sendJson(res, 200, {
        ok: true,
        result_id: `nv-lm-${analysis.logmeal_image_id || Date.now()}`,
        provider: 'LogMeal API v2',
        ...quota,
        items: analysis.items,
      });
    }

    if (req.method === 'POST' && pathname === '/api/analyze-leftovers') {
      const body = await readJsonBody(req);
      if (!body?.leftover_image) {
        return sendJson(res, 400, { ok: false, error: 'MISSING_IMAGE', message: '잔반 사진이 없습니다.' });
      }
      const { mimeType, buffer } = decodeBase64Image(body.leftover_image);
      const rem = await runLogMealSegmentation(buffer, mimeType);
      const items = Array.isArray(body.items) ? body.items : [];
      const remTotalKcal = rem.items.reduce((s, it) => s + Math.round((it.per100g.kcal * it.servingGrams) / 100), 0);
      const initTotalKcal = items.reduce((s, it) => s + Math.round(((it.per100g?.kcal || 0) * (it.servingGrams || 0)) / 100), 0);
      const globalRatio = initTotalKcal > 0 ? Math.max(0, Math.min(0.95, remTotalKcal / initTotalKcal)) : 0;
      return sendJson(res, 200, {
        ok: true,
        provider: 'LogMeal API v2',
        items: items.map((it) => ({
          foodItemId: it.foodItemId,
          leftoverGrams: Math.round((Number(it.servingGrams) || 0) * globalRatio),
        })),
      });
    }

    if (req.method === 'POST' && pathname === '/api/translate-foods') {
      const body = await readJsonBody(req);
      const names = Array.isArray(body?.names) ? body.names : [];
      const dict = fs.existsSync(TRANSLATIONS_PATH) ? JSON.parse(fs.readFileSync(TRANSLATIONS_PATH, 'utf8')) : {};
      const translated = names.map((n) => dict[String(n).toLowerCase()] || n);
      return sendJson(res, 200, { ok: true, translated });
    }

    if (req.method === 'GET' && pathname === '/api/foods/search') {
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) return sendJson(res, 200, { ok: true, items: [] });
      if (!RUNTIME_KEYS.MFDS_API_KEY) {
        return sendJson(res, 503, { ok: false, error: 'MFDS_KEY_MISSING', items: [] });
      }
      const apiUrl = `https://apis.data.go.kr/1471000/FoodNtrCpntDbInfo03/getFoodNtrCpntDbInq03?serviceKey=${encodeURIComponent(RUNTIME_KEYS.MFDS_API_KEY)}&FOOD_NM_KR=${encodeURIComponent(q)}&numOfRows=8&type=json`;
      const resp = await fetch(apiUrl, { signal: AbortSignal.timeout(10000) });
      if (!resp.ok) return sendJson(res, 502, { ok: false, error: 'MFDS_FAILED', items: [] });
      const raw = await resp.json();
      const rows = raw?.body?.items || [];
      return sendJson(res, 200, {
        ok: true,
        items: rows.map((r, i) => ({
          id: `mfds-live-${i}`,
          name: r.FOOD_NM_KR || q,
          per100g: {
            kcal: Math.round(Number(r.AMT_NUM1) || 0),
            protein: Number(r.AMT_NUM3) || 0,
            fat: Number(r.AMT_NUM4) || 0,
            carbs: Number(r.AMT_NUM7) || 0,
          },
        })),
      });
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      return serveStatic(req, res, pathname);
    }

    sendJson(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED' });
  } catch (err) {
    const code = err?.statusCode || 500;
    sendJson(res, code, { ok: false, error: err?.message || 'SERVER_ERROR' });
  }
});

const port = parsePortArg();
server.listen(port, '127.0.0.1', () => {
  console.log(`BARO unified platform server listening on http://127.0.0.1:${port}/`);
});
