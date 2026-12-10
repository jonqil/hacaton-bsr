// Клиент движка разбора своего видения: адреса /api локального сервера (tools/serve.mjs).
// На статическом хостинге этих адресов нет — тогда engineStatus() говорит, что движок недоступен,
// и интерфейс показывает только готовые разборы.

import { esc, pad2 } from './shared.js';

export async function engineStatus() {
  try {
    const res = await fetch('api/status', { cache: 'no-store' });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return { available: false };
    return { available: true, ...(await res.json()) };
  } catch {
    return { available: false };
  }
}

export const engineReady = (st) => Boolean(st?.available && st.installed && st.loggedIn);

export function engineLine(st) {
  if (!st) return 'Проверяется подключение модели';
  if (!st.available) return 'Модель не подключена: работают готовые разборы';
  if (!st.installed) return 'Модель не найдена на этой машине: работают готовые разборы';
  if (!st.loggedIn) return 'Модель не авторизована: войдите в неё в терминале';
  return 'Модель подключена';
}

async function call(path, options) {
  const res = await fetch(path, { cache: 'no-store', ...options });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `ответ сервера ${res.status}`), { code: data.code });
  return data;
}

export const payloadFrom = (form) => ({
  vision: form.vision,
  product: form.product ?? '',
  mentionsText: form.mentionsText ?? '',
  mentionsMode: form.mentionsMode,
  competitorsText: form.competitorsText ?? '',
  competitorsMode: form.competitorsMode,
});

export async function startJob(form) {
  const data = await call('api/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payloadFrom(form)) });
  return data.id;
}

export const getJob = (id) => call(`api/jobs/${encodeURIComponent(id)}`);
export const cancelJob = (id) => call(`api/jobs/${encodeURIComponent(id)}/cancel`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });

// Опрос разбора раз в секунду, пока он идёт. Возвращает функцию остановки опроса.
export function watchJob(id, onUpdate, interval = 1000) {
  let stopped = false;
  (async () => {
    while (!stopped) {
      let job;
      try { job = await getJob(id); } catch (e) { if (!stopped) onUpdate({ id, state: 'error', error: e.message, steps: [], partial: {} }); return; }
      if (stopped) return;
      onUpdate(job);
      if (job.state !== 'running') return;
      await new Promise((resolve) => { setTimeout(resolve, interval); });
    }
  })();
  return () => { stopped = true; };
}

export function elapsed(job) {
  const s = Math.max(0, Math.round(((job.finishedAt ?? Date.now()) - (job.startedAt ?? Date.now())) / 1000));
  return `${Math.floor(s / 60)}:${pad2(s % 60)}`;
}

const STEP_CLASS = { wait: '', run: ' now', done: ' done', skip: ' done', error: ' done failed' };
const STEP_VIA = { wait: 'ожидает', run: '', done: '', skip: 'пропущено', error: 'не выполнено' };

// Шаги идущего разбора: то же оформление, что у шагов готового разбора.
export function jobStepsHtml(job) {
  return `<ol class="steps">${(job.steps ?? []).map((s, i) => `
    <li class="step${STEP_CLASS[s.state] ?? ''}" data-step="${i + 1}">
      <span class="mono n">${pad2(i + 1)}</span>
      <span class="step-body"><b>${esc(s.title)}</b><span class="via">${esc(s.state === 'run' ? (s.activity?.at(-1) ?? 'модель работает') : STEP_VIA[s.state] ?? '')}</span><span class="res">${esc(s.res ?? '')}</span></span>
    </li>`).join('')}</ol>`;
}

export async function readFileText(file, limit = 400000) {
  const text = await file.text();
  return text.slice(0, limit);
}
