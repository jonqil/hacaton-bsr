// Локальный сервер для папки app/ и разбора своего видения. Без зависимостей.
// Запуск: node tools/serve.mjs [порт, по умолчанию 4173] [файл поставщика модели]
//
// /api/* — движок разбора (tools/engine.mjs) через Claude Code под входом пользователя.
// Сервер слушает только 127.0.0.1 и принимает запросы на разбор только со своих страниц.

import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LIMITS, STEPS, analyze } from './engine.mjs';

// Поставщик модели — один файл с askModel, authStatus, MODEL и PROVIDER. По умолчанию Claude Code;
// для проверки интерфейса без модели: node tools/serve.mjs 4174 tests/fake_provider.mjs
const providerFile = process.argv[3] ?? process.env.RADAR_PROVIDER;
const { MODEL, PROVIDER, askModel, authStatus } = await import(providerFile ? pathToFileURL(resolve(providerFile)).href : './model_claude_code.mjs');

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'app');
const port = Number(process.argv[2] ?? process.env.PORT ?? 4173);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};
const HOSTS = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);

// ---------- Разборы ----------

const jobs = new Map();
let active = null;

function publicJob(job) {
  return { id: job.id, state: job.state, startedAt: job.startedAt, finishedAt: job.finishedAt, steps: job.steps, partial: job.partial, error: job.error, errorCode: job.errorCode, result: job.result };
}

function startJob(input) {
  const job = {
    id: randomUUID(),
    state: 'running',
    startedAt: Date.now(),
    finishedAt: null,
    steps: STEPS.map((title) => ({ title, state: 'wait', res: '', activity: [] })),
    partial: { trail: [] },
    error: '',
    errorCode: '',
    result: null,
    abort: new AbortController(),
  };
  jobs.set(job.id, job);
  active = job;
  const onEvent = ({ step, state, res, activity, trace, partial }) => {
    const s = job.steps[step - 1];
    if (state) s.state = state;
    if (res !== undefined) s.res = res;
    if (activity) s.activity = [...s.activity, activity].slice(-6);
    // След поиска: какие запросы задавались и какие сайты читались, без повторов.
    if (trace?.text && job.partial.trail.length < 80 && !job.partial.trail.some((t) => t.kind === trace.kind && t.text === trace.text)) job.partial.trail.push({ step, ...trace });
    if (partial) Object.assign(job.partial, partial);
  };
  analyze(input, { ask: askModel, provider: PROVIDER, onEvent, signal: job.abort.signal })
    .then((example) => { job.result = example; job.state = 'done'; })
    .catch((e) => { job.state = e.code === 'cancelled' ? 'cancelled' : 'error'; job.error = e.message; job.errorCode = e.code ?? ''; })
    .finally(() => {
      job.finishedAt = Date.now();
      for (const s of job.steps) if (s.state === 'run') s.state = job.state === 'done' ? 'done' : 'error';
      if (active === job) active = null;
      // В памяти остаются последние пять разборов.
      for (const id of [...jobs.keys()].slice(0, -5)) jobs.delete(id);
    });
  return job;
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readBody(req, limit = 1_000_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('Запрос больше 1 МБ.')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function api(req, res, path) {
  // Только свои страницы: адрес узла и источник запроса должны быть локальными.
  if (!HOSTS.has(req.headers.host ?? '')) return send(res, 403, { error: 'Чужой узел.' });
  if (req.method === 'POST') {
    let origin = '';
    try { origin = new URL(req.headers.origin ?? '').host; } catch { /* нет источника */ }
    if (!HOSTS.has(origin) || !/^application\/json/.test(req.headers['content-type'] ?? '')) return send(res, 403, { error: 'Запрос не со страницы прототипа.' });
  }

  if (req.method === 'GET' && path === '/api/status') {
    const auth = await authStatus();
    return send(res, 200, { provider: PROVIDER, model: MODEL, installed: auth.installed, loggedIn: auth.loggedIn, busy: Boolean(active), limits: LIMITS });
  }
  if (req.method === 'POST' && path === '/api/analyze') {
    if (active) return send(res, 409, { error: 'Уже идёт другой разбор. Дождитесь его или остановите.', id: active.id });
    let input;
    try { input = JSON.parse(await readBody(req)); } catch (e) { return send(res, 400, { error: e.message }); }
    if (typeof input?.vision !== 'string' || !input.vision.trim()) return send(res, 400, { error: 'Нет текста видения.' });
    if (input.vision.length > LIMITS.vision) return send(res, 400, { error: `Видение длиннее ${LIMITS.vision} знаков.` });
    const auth = await authStatus();
    if (!auth.loggedIn) return send(res, 503, { error: 'Claude Code не авторизован. Выполните в терминале: claude auth login', code: 'auth' });
    return send(res, 202, { id: startJob(input).id });
  }
  const m = path.match(/^\/api\/jobs\/([0-9a-f-]{36})(\/cancel)?$/);
  if (m) {
    const job = jobs.get(m[1]);
    if (!job) return send(res, 404, { error: 'Разбор не найден: сервер перезапускался или разбор вытеснен новыми.' });
    if (m[2] && req.method === 'POST') { job.abort.abort(); return send(res, 200, { ok: true }); }
    if (!m[2] && req.method === 'GET') return send(res, 200, publicJob(job));
  }
  return send(res, 404, { error: 'Нет такого адреса.' });
}

// ---------- Файлы ----------

createServer(async (req, res) => {
  try {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (urlPath.startsWith('/api/')) { await api(req, res, urlPath); return; }
    let file = normalize(join(root, urlPath));
    if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end('Forbidden'); return; }
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch {
    if (!res.headersSent) res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Не найдено');
  }
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}`));
