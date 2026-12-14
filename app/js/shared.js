// Общее для вариантов интерфейса «Живой разбор» и «Пульт»: загрузка готовых примеров,
// разметка видения, вырезка цитаты из упоминания. Счёт и статусы здесь не пересчитываются:
// всё берётся из собранного примера (tools/build_examples.mjs).

import { STATUS_TITLE, STATUSES, exampleToText } from './premises.js';
import { normText, plural } from './text.js';

export { STATUS_TITLE, STATUSES, normText, plural };

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const ruDate = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso ?? '') ? `${iso.slice(8)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');
export const mentionsWord = (n) => `${n} ${plural(n, 'упоминание', 'упоминания', 'упоминаний')}`;
export const premisesWord = (n) => plural(n, 'предпосылка', 'предпосылки', 'предпосылок');
export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const pad2 = (n) => String(n).padStart(2, '0');

export async function loadIndex() {
  const res = await fetch('demo/radar/index.json');
  if (!res.ok) throw new Error(`ответ ${res.status}`);
  const list = await res.json();
  return Array.isArray(list) ? list : [];
}

// Сводка по всем готовым разборам (tools/build_examples.mjs → portfolio.json).
export async function loadPortfolio() {
  const res = await fetch('demo/radar/portfolio.json');
  if (!res.ok) throw new Error(`ответ ${res.status}`);
  return res.json();
}

export async function loadExample(id) {
  const res = await fetch(`demo/radar/${encodeURIComponent(id)}.json`);
  if (!res.ok) throw new Error(`ответ ${res.status}`);
  return res.json();
}

// Порядок показа: сначала то, что требует решения.
const HEAT = { diverges: 0, question: 1, nodata: 2, confirmed: 3 };
export function byHeat(ex) {
  return ex.premises.map((p, i) => ({ p, n: i + 1 })).sort((a, b) => HEAT[a.p.status] - HEAT[b.p.status] || a.n - b.n);
}

export const recOf = (ex, p) => ex.recommendations.find((r) => r.premise === p.id);

export function summaryLine(ex) {
  const c = ex.summary.counts;
  const n = ex.summary.premises;
  const tail = c.nodata ? ` По ${c.nodata} нет данных.` : '';
  return `Из ${n} ${plural(n, 'предпосылки', 'предпосылок', 'предпосылок')} видения ${plural(c.confirmed, 'подтверждается', 'подтверждаются', 'подтверждаются')} ${c.confirmed}, под вопросом ${c.question}, расходится ${c.diverges}.${tail}`;
}

// Видение с подсвеченными опорами предпосылок. Опора — дословная подстрока видения.
export function markedVision(ex) {
  const text = normText(ex.vision);
  const spans = ex.premises
    .map((p, i) => ({ at: text.indexOf(p.quote), end: text.indexOf(p.quote) + p.quote.length, n: i + 1, id: p.id, status: p.status }))
    .filter((s) => s.at >= 0)
    .sort((a, b) => a.at - b.at);
  // Перекрывающиеся опоры сливаются в одну подсветку с номерами всех своих предпосылок;
  // цвет и переход по клику — по той из них, что сильнее расходится.
  const merged = [];
  for (const s of spans) {
    const last = merged.at(-1);
    if (last && s.at < last.end) { last.end = Math.max(last.end, s.end); last.parts.push(s); } else merged.push({ at: s.at, end: s.end, parts: [s] });
  }
  let out = '';
  let pos = 0;
  for (const m of merged) {
    const lead = [...m.parts].sort((a, b) => HEAT[a.status] - HEAT[b.status] || a.n - b.n)[0];
    out += `${esc(text.slice(pos, m.at))}<mark class="anchor ${lead.status}" data-p="${esc(lead.id)}" data-ps="${esc(m.parts.map((s) => s.id).join(' '))}">${esc(text.slice(m.at, m.end))}<sup>${m.parts.map((s) => s.n).join(', ')}</sup></mark>`;
    pos = m.end;
  }
  return out + esc(text.slice(pos));
}

// Цитата внутри текста упоминания: дословный фрагмент выделен, вокруг — контекст.
export function snippet(e, around = 140) {
  const at = e.text.indexOf(e.quote);
  if (at < 0) return '<span class="dim">Цитата не найдена в тексте источника и не показывается.</span>';
  const from = Math.max(0, at - around);
  const to = Math.min(e.text.length, at + e.quote.length + around);
  return `<span class="dim">${from > 0 ? '…' : ''}${esc(e.text.slice(from, at))}</span><mark>${esc(e.quote)}</mark><span class="dim">${esc(e.text.slice(at + e.quote.length, to))}${to < e.text.length ? '…' : ''}</span>`;
}

export function evidenceMeta(e) {
  const meta = [e.source, e.author || 'без автора', ruDate(e.date)].filter(Boolean).map(esc).join(' · ');
  const src = e.url ? ` · <a class="src-link" href="${esc(e.url)}" target="_blank" rel="noopener noreferrer">источник ↗</a>` : '';
  const more = e.more ? ` · и ещё ${e.more} от этого автора` : '';
  return `${meta}${more}${src}`;
}

// Одно упоминание — один знак: есть ли среди отметок «опровергает», только «подтверждает» или отметок в подсчёте нет.
export function mentionKinds(ex) {
  const kind = new Map();
  for (const p of ex.premises) {
    for (const e of p.confirms) if (!kind.has(e.mention)) kind.set(e.mention, 'pro');
    for (const e of p.contradicts) kind.set(e.mention, 'con');
  }
  return Array.from({ length: ex.summary.mentions }, (_, i) => kind.get(i + 1) ?? 'none');
}

export function howObtained(ex) {
  const say = (mode, what) => ({ file: `${what}: подана таблица.`, both: `${what}: подана таблица, добавлен поиск в открытых источниках.` }[mode] ?? `${what}: найдены поиском в открытых источниках.`);
  const rivals = ex.competitors.length ? say(ex.meta.competitorsMode, 'Продукты конкурентов') : 'Описаний продуктов конкурентов в примере нет.';
  return `${say(ex.meta.mentionsMode, 'Упоминания')} ${rivals}`;
}

export function downloadText(ex) {
  const url = URL.createObjectURL(new Blob([exampleToText(ex)], { type: 'text/plain;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'рекомендации.txt' });
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// Форма своего видения: модель в прототипе не подключена, параметры только принимаются.
export function ownVisionNotice(form) {
  if (!normText(form.vision)) return 'Вставьте текст видения: без него разбор не запускается.';
  const say = (kind) => {
    const file = form[`${kind}File`];
    if (!file) return 'будут найдены поиском';
    return form[`${kind}Mode`] === 'mine' ? `только из файла «${esc(file)}»` : `из файла «${esc(file)}» и поиском`;
  };
  return `Разбор своего видения пока не запускается: модель в прототипе не подключена. Параметры приняты: упоминания клиентов — ${say('mentions')}; продукты конкурентов — ${say('competitors')}. Пока откройте готовый пример.`;
}
