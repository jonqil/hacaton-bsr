// Единственная точка обращения к модели. Поставщик здесь — Claude Code без окна (`claude -p`)
// под входом пользователя в Claude Code, без ключа API. Движок (tools/engine.mjs) знает только
// askModel(); чтобы сменить поставщика, достаточно заменить этот файл.
//
// Что разрешено запущенной модели: либо ничего, либо только чтение сети (WebSearch, WebFetch).
// Файлы и команды ей недоступны; всё, что требует подтверждения, отклоняется автоматически.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

export const MODEL = process.env.RADAR_MODEL || 'claude-opus-5-5';
export const PROVIDER = 'Claude Code';

function binary() {
  const candidates = [process.env.CLAUDE_BIN, join(homedir(), '.local/bin/claude'), '/usr/local/bin/claude', '/opt/homebrew/bin/claude'].filter(Boolean);
  return candidates.find((p) => existsSync(p)) ?? 'claude';
}

// Окружение дочернего процесса: без переменных чужой сессии Claude Code (если сервер запущен из неё)
// и без ключей API — модель работает только по входу пользователя в Claude Code.
function childEnv() {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/^(CLAUDE|ANTHROPIC)/.test(k)) continue;
    env[k] = v;
  }
  return env;
}

function workdir() {
  const dir = join(tmpdir(), 'radar-engine');
  mkdirSync(dir, { recursive: true });
  return dir;
}

function run(args, { input = '', timeoutMs = 60000, signal, onLine } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(binary(), args, { cwd: workdir(), env: childEnv(), stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (e) { reject(new Error(`Claude Code не запустился: ${e.message}`)); return; }
    let out = '';
    let err = '';
    let pending = '';
    let done = false;
    const finish = (fn, value) => { if (done) return; done = true; clearTimeout(timer); signal?.removeEventListener('abort', onAbort); fn(value); };
    const timer = setTimeout(() => { child.kill('SIGTERM'); finish(reject, new Error(`Модель не ответила за ${Math.round(timeoutMs / 1000)} с.`)); }, timeoutMs);
    const onAbort = () => { child.kill('SIGTERM'); finish(reject, Object.assign(new Error('Разбор остановлен.'), { code: 'cancelled' })); };
    if (signal?.aborted) { onAbort(); return; }
    signal?.addEventListener('abort', onAbort);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      out += chunk;
      if (!onLine) return;
      pending += chunk;
      const lines = pending.split('\n');
      pending = lines.pop();
      for (const line of lines) if (line.trim()) onLine(line);
    });
    child.stderr.on('data', (chunk) => { err += chunk; });
    child.on('error', (e) => finish(reject, new Error(e.code === 'ENOENT' ? 'Claude Code не найден на этой машине.' : `Claude Code не запустился: ${e.message}`)));
    child.on('close', (code) => { if (onLine && pending.trim()) onLine(pending); finish(resolve, { code, out, err }); });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

export async function authStatus() {
  try {
    const { out } = await run(['auth', 'status'], { timeoutMs: 15000 });
    const data = JSON.parse(out);
    return { installed: true, loggedIn: Boolean(data.loggedIn) };
  } catch (e) {
    return { installed: !/не найден/.test(e.message), loggedIn: false, error: e.message };
  }
}

function parseJson(text) {
  const s = String(text ?? '').replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '');
  const from = s.indexOf('{');
  const to = s.lastIndexOf('}');
  if (from < 0 || to <= from) throw new Error('Модель вернула ответ не по схеме.');
  return JSON.parse(s.slice(from, to + 1));
}

const explain = (message) => (/authenticat|oauth|log ?in|not logged/i.test(message)
  ? Object.assign(new Error('Claude Code не авторизован. Выполните в терминале: claude auth login'), { code: 'auth' })
  : new Error(`Модель вернула ошибку: ${String(message).slice(0, 300)}`));

// Один вопрос модели. schema — JSON Schema ответа; web — разрешить ли чтение сети.
// onActivity получает то, что модель делает в сети: { tool, query } или { tool, url }.
export async function askModel({ system, prompt, schema, web = false, timeoutMs = 600000, signal, onActivity }) {
  const tools = web ? 'WebSearch,WebFetch' : '';
  const args = [
    '-p', '--model', MODEL, '--output-format', 'stream-json', '--verbose',
    '--system-prompt', system, '--json-schema', JSON.stringify(schema),
    '--setting-sources', 'project', '--strict-mcp-config', '--disable-slash-commands',
    '--no-session-persistence', '--no-chrome', '--permission-prompts', 'none',
    '--tools', tools, ...(web ? ['--allowedTools', tools] : []),
  ];
  let final = null;
  const onLine = (line) => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.type === 'result') { final = msg; return; }
    if (msg.type !== 'assistant' || !onActivity) return;
    for (const block of msg.message?.content ?? []) {
      if (block.type !== 'tool_use') continue;
      if (block.name === 'WebSearch') onActivity({ tool: 'search', query: String(block.input?.query ?? '') });
      if (block.name === 'WebFetch') onActivity({ tool: 'fetch', url: String(block.input?.url ?? '') });
    }
  };
  const { code, err } = await run(args, { input: prompt, timeoutMs, signal, onLine });
  if (!final) throw explain(err || `процесс завершился с кодом ${code}`);
  if (final.is_error) throw explain(final.result);
  const data = final.structured_output ?? parseJson(final.result);
  return { data, model: Object.keys(final.modelUsage ?? {})[0] ?? MODEL };
}
