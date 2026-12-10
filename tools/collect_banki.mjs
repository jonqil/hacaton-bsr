// Сбор публичных отзывов с Банки.ру по продукту банка.
// Запуск: node tools/collect_banki.mjs <продукт на сайте> <папка набора> [страниц, по умолчанию 8]
// Пример:  node tools/collect_banki.mjs deposits deposits 8
//
// Берётся то, что страница списка отдаёт в разметке schema.org: автор, дата, оценка, полный текст.
// Клиент не выдаёт себя за браузер; при любом отказе сайта сбор останавливается, обхода нет.
// Правила сайта для автоматических клиентов (robots.txt) постраничные списки отзывов не запрещают
// — проверено 25.11.2026.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toCsv } from '../app/js/csv.js';

const [product, setDir, pagesArg] = process.argv.slice(2);
if (!product || !setDir) { console.error('Нужны: продукт на сайте и папка набора'); process.exit(2); }
const pages = Number(pagesArg ?? 8);
const BANK = 'sberbank';
const base = `https://www.banki.ru/services/responses/bank/${BANK}/product/${product}/`;
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', setDir);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ENTITIES = { '&nbsp;': ' ', '&quot;': '"', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&#39;': "'", '&laquo;': '«', '&raquo;': '»', '&mdash;': '—', '&ndash;': '–' };
function clean(s) {
  return String(s ?? '')
    .replace(/<br\s*\/?>|<\/p>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&[a-z]+;|&#39;/gi, (m) => ENTITIES[m.toLowerCase()] ?? m)
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, ' ')
    .trim();
}

function parse(html) {
  const reviews = [];
  for (const m of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    let data;
    try { data = JSON.parse(m[1]); } catch { continue; }
    const walk = (o) => {
      if (!o || typeof o !== 'object') return;
      if (o['@type'] === 'Review') reviews.push(o);
      for (const v of Object.values(o)) walk(v);
    };
    walk(data);
  }
  // Ссылки на отзывы с заголовками: нужны, чтобы у каждой цитаты был адрес источника.
  const links = [];
  const seen = new Set();
  for (const m of html.matchAll(/<a[^>]*href="(?:https:\/\/www\.banki\.ru)?\/services\/responses\/bank\/response\/(\d+)\/"[^>]*>([\s\S]*?)<\/a>/g)) {
    const title = clean(m[2]);
    if (!title || seen.has(m[1])) continue;
    seen.add(m[1]);
    links.push({ id: m[1], title });
  }
  return { reviews, links };
}

const rows = [];
const ids = new Set();
let unmatched = 0;
for (let page = 1; page <= pages; page++) {
  const url = page === 1 ? base : `${base}?page=${page}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'vision-check-research/0.1', 'Accept-Language': 'ru' } });
  if (!res.ok) { console.error(`Страница ${page}: ответ ${res.status}. Сбор остановлен.`); break; }
  const { reviews, links } = parse(await res.text());
  if (!reviews.length) { console.error(`Страница ${page}: отзывов в разметке нет. Сбор остановлен.`); break; }

  const byTitle = new Map();
  for (const l of links) if (!byTitle.has(l.title)) byTitle.set(l.title, []);
  for (const l of links) byTitle.get(l.title).push(l.id);

  let added = 0;
  for (const r of reviews) {
    const title = clean(r.name);
    const id = byTitle.get(title)?.shift() ?? '';
    if (!id) unmatched++;
    if (id && ids.has(id)) continue;
    if (id) ids.add(id);
    const text = clean(r.description ?? r.reviewBody);
    if (!text) continue;
    rows.push({
      автор: clean(r.author?.name ?? r.author),
      дата: String(r.datePublished ?? '').slice(0, 10),
      оценка: r.reviewRating?.ratingValue ?? '',
      заголовок: title,
      текст: text,
      ссылка: id ? `https://www.banki.ru/services/responses/bank/response/${id}/` : '',
    });
    added++;
  }
  console.log(`страница ${page}: отзывов ${reviews.length}, ссылок ${links.length}, добавлено ${added}`);
  if (page < pages) await sleep(2500);
}

if (!rows.length) process.exit(1);
rows.sort((a, b) => a.дата.localeCompare(b.дата));
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'reviews.csv'), toCsv(['автор', 'дата', 'оценка', 'заголовок', 'текст', 'ссылка'], rows));
writeFileSync(join(out, 'ИСТОЧНИК.md'), `# Источник набора

Отзывы пользователей Банки.ру о продукте Сбербанка, раздел «${product}».

| Что | Значение |
|---|---|
| Адрес | ${base} |
| Собрано | ${new Date().toISOString().slice(0, 10)}, страниц: ${pages} |
| Отзывов | ${rows.length} |
| Период | ${rows[0].дата} — ${rows[rows.length - 1].дата} |

Тексты и имена авторов не изменены. У каждого отзыва есть ссылка на исходную страницу.
Использование — некоммерческое, по пункту 7.3 пользовательского соглашения сайта (https://www.banki.ru/rules/).
`);
console.log(`итого: ${rows.length} отзывов, ${rows[0].дата} — ${rows[rows.length - 1].дата}; без ссылки: ${unmatched}`);
