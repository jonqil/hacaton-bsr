// Конкуренты для готового примера: модель ищет похожие продукты в сети, программа открывает каждую
// страницу и оставляет предложение, только если страница открылась и на ней есть числа и слова предложения.
// Запуск: [NAMED="Компания — продукт; …"] node tools/make_competitors.mjs <id> [слово-исключение …]
//   NAMED — продукты, названные пользователем: модель включает их обязательно, в том числе зарубежные.
//   ADD=1 — дополнить прежних конкурентов подтверждёнными новыми (по названию компании без повторов), а не заменить.
//   слово-исключение — часть названия компании, которую нельзя брать (сам продукт, например «Сбер»);
//   первое такое слово передаётся модели как компания продукта.
// Прежние конкуренты заменяются, только если новых подтверждённых не меньше, чем было.
// Для примера с run.json конкуренты записываются в него, иначе — в competitors.json. Затем пересборка примеров.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { askCompetitors } from './engine.mjs';
import { askModel } from './model_claude_code.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [id, ...exclude] = process.argv.slice(2);

export const clean = (s) => String(s).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;|&#160;|&thinsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&(rsquo|lsquo|apos);/g, "'").replace(/&(rdquo|ldquo|laquo|raquo|quot);/g, '"').replace(/&(mdash|ndash);/g, '-').replace(/&amp;/g, '&')
  .replace(/[’‘`]/g, "'").replace(/[“”«»„]/g, '"').replace(/[–—]/g, '-').replace(/ё/g, 'е').replace(/[\s   ]+/g, ' ').toLowerCase();

// Страница предложения: открывается ли и есть ли на ней то, что записано в offer.
export async function checkOffer(c) {
  let page = '';
  try {
    const res = await fetch(c.url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; source-check)', 'accept-language': 'ru' }, signal: AbortSignal.timeout(25000) });
    page = clean(await res.text());
    if (!res.ok) return { ok: false, why: `страница ответила ${res.status}` };
  } catch (e) { return { ok: false, why: `страница не открылась (${e.cause?.code || e.name})` }; }
  return offerOnPage(c, page);
}

// Есть ли предложение на тексте страницы (page — после clean). Числа сверяются без разделителей разрядов
// («4,000» = «4000»). Дословная фраза source со страницы на её языке подтверждает и зарубежную страницу;
// без неё — доля слов offer на странице.
export function offerOnPage(c, page) {
  if (page.length < 1500) return { ok: false, why: 'на странице почти нет текста' };
  const digits = page.replace(/(\d)[\s,.](?=\d{3}(?!\d))/g, '$1').replace(/ /g, '');
  const nums = [...new Set((String(c.offer).match(/\d[\d\s.,]*\d|\d/g) ?? []).map((n) => n.replace(/\s/g, '').replace(/[.,]$/, '')))];
  const missing = nums.filter((n) => !digits.includes(n) && !digits.includes(n.replace(',', '.')) && !digits.includes(n.replace(/[.,](?=\d{3}$)/, '')));
  if (missing.length) return { ok: false, why: `на странице нет чисел из предложения: ${missing.join(', ')}` };
  const source = clean(c.source ?? '').trim();
  if (source.length >= 30) {
    return page.includes(source) ? { ok: true, why: `чисел ${nums.length} из ${nums.length}, фраза со страницы найдена` } : { ok: false, why: `фразы со страницы на странице нет: «${String(c.source).slice(0, 120)}»` };
  }
  const words = [...new Set(clean(c.offer).match(/[a-zа-я]{7,}/g) ?? [])];
  const hit = words.filter((w) => page.includes(w.slice(0, Math.max(5, w.length - 3)))).length;
  if (words.length && hit / words.length < 0.5 && nums.length < 2) return { ok: false, why: `на странице найдено слов предложения ${hit} из ${words.length}` };
  return { ok: true, why: `чисел ${nums.length} из ${nums.length}, слов ${hit} из ${words.length}` };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!id) { console.log('Нужен код примера: node tools/make_competitors.mjs <id> [слово-исключение …]'); process.exit(1); }
  const dir = join(root, 'data', 'examples', id);
  const example = JSON.parse(readFileSync(join(root, 'app', 'demo', 'radar', `${id}.json`), 'utf8'));
  const owner = exclude[0];
  const { raw, model } = await askCompetitors({ ...example, title: owner ? `${example.title} — продукт компании ${owner}` : example.title }, { ask: askModel, named: String(process.env.NAMED ?? '').split(';').map((x) => x.trim()).filter(Boolean) });
  console.log(`${id}: модель ${model || '—'} назвала конкурентов: ${raw.length}`);
  const kept = [];
  for (const c of raw) {
    const name = String(c.name ?? '').trim();
    const banned = exclude.find((w) => name.toLowerCase().includes(w.toLowerCase()));
    const check = banned ? { ok: false, why: `это сам продукт или его компания («${banned}»)` } : await checkOffer(c);
    console.log(`  ${check.ok ? 'оставлен' : 'убран  '} ${name} — ${c.product ?? ''} | ${check.why} | ${c.url}`);
    if (check.ok) kept.push(c);
  }
  const runFile = join(dir, 'run.json');
  if (process.env.ADD && existsSync(runFile)) {
    // Дополнение: прежние конкуренты с их привязкой к предпосылкам остаются, новые добавляются.
    const run = JSON.parse(readFileSync(runFile, 'utf8'));
    const have = new Set(run.competitors.map((c) => c.name.toLowerCase()));
    const fresh = kept.filter((c) => !have.has(String(c.name).trim().toLowerCase()));
    const rows = fresh.map((c) => ({ name: String(c.name).trim(), product: String(c.product ?? '').trim(), url: c.url, offer: String(c.offer).replace(/\s+/g, ' ').trim(), ...(c.source ? { source: String(c.source).trim() } : {}) }));
    run.competitors.push(...rows);
    for (const p of run.premises) {
      p.competitors = [...(p.competitors ?? []), ...fresh.flatMap((c, i) => (c.touches ?? []).filter((t) => t.premise === p.id).map((t) => ({ ...rows[i], note: String(t.note ?? '').replace(/\s+/g, ' ').trim() })))];
    }
    run.summary.competitors = run.competitors.length;
    writeFileSync(runFile, `${JSON.stringify(run, null, 1)}\n`);
    console.log(`${id}: добавлено конкурентов ${rows.length}, всего ${run.competitors.length}`);
    process.exit(0);
  }
  if (kept.length < example.competitors.length) {
    console.log(`${id}: подтверждено ${kept.length} из ${raw.length} — меньше, чем было (${example.competitors.length}); прежние конкуренты оставлены`);
    process.exit(0);
  }
  if (existsSync(runFile)) {
    // Сохранённый разбор: тот же вид, что даёт buildExample, — список конкурентов и привязка к предпосылкам.
    const run = JSON.parse(readFileSync(runFile, 'utf8'));
    const rows = kept.map((c) => ({ name: String(c.name).trim(), product: String(c.product ?? '').trim(), url: c.url, offer: String(c.offer).replace(/\s+/g, ' ').trim(), ...(c.source ? { source: String(c.source).trim() } : {}) }));
    run.competitors = rows;
    for (const p of run.premises) {
      p.competitors = kept.flatMap((c, i) => (c.touches ?? []).filter((t) => t.premise === p.id).map((t) => ({ ...rows[i], note: String(t.note ?? '').replace(/\s+/g, ' ').trim() })));
    }
    run.summary.competitors = rows.length;
    writeFileSync(runFile, `${JSON.stringify(run, null, 1)}\n`);
  } else {
    writeFileSync(join(dir, 'competitors.json'), `[\n${kept.map((c) => ` ${JSON.stringify(c)}`).join(',\n')}\n]\n`);
  }
  console.log(`${id}: сохранено конкурентов ${kept.length} из ${raw.length} (было ${example.competitors.length})`);
}
