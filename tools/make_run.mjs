// Готовый пример, разобранный самим сервисом: полный разбор видения на настоящей модели с поиском
// сохраняется в data/examples/<id>/run.json (плюс hypotheses.json и traits.json — ответ того же разбора).
// Запуск: node tools/make_run.mjs <id>                — видение и название берутся из прежнего run.json
//         node tools/make_run.mjs <id> --from <файл>  — сохранить уже выполненный разбор (результат analyze)
//         node tools/make_run.mjs <id> --new "<название в перечне видений>" "<название примера>" [таблица упоминаний.csv]
//           — новый пример: видение из data/_исходники/видения_b2c.json; с таблицей упоминания не ищутся, берутся первые 100 строк
//           последним словом search — к таблице добавляются упоминания, найденные поиском на других площадках
//         node tools/make_run.mjs <id> --again "<название для поиска>" [таблица упоминаний.csv]
//           — повторный разбор готового примера: видение, название и уточнение — из прежнего run.json или vision.json;
//           к таблице добавляются найденные поиском упоминания. Переменные: ROWS — сколько строк таблицы взять (100),
//           FOUND — сколько упоминаний искать в сети (30).
// Конкуренты проверяются по своим страницам (checkOffer); неподтверждённые и сам продукт («Сбер») не сохраняются.
// После — пересборка примеров: node tools/build_examples.mjs

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseCsv, toCsv } from '../app/js/csv.js';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze } from './engine.mjs';
import { PROVIDER, askModel } from './model_claude_code.mjs';
import { checkOffer } from './make_competitors.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [id, flag, file, title, csv, also] = process.argv.slice(2);
if (!id) { console.log('Нужен код примера: node tools/make_run.mjs <id> [--from <файл>]'); process.exit(1); }
const dir = join(root, 'data', 'examples', id);
const prev = existsSync(join(dir, 'run.json')) ? JSON.parse(readFileSync(join(dir, 'run.json'), 'utf8')) : null;

const ROWS = Number(process.env.ROWS) || 100;
let run;
let keep = null; // название и уточнение прежнего примера: при повторном разборе не меняются
if (flag === '--again') {
  const old = prev ?? (existsSync(join(dir, 'vision.json')) ? JSON.parse(readFileSync(join(dir, 'vision.json'), 'utf8')) : null);
  if (!old?.vision) { console.log(`${id}: нет прежнего run.json или vision.json — неоткуда взять видение`); process.exit(1); }
  keep = { title: old.title, subtitle: old.meta?.subtitle };
  const table = title ? parseCsv(readFileSync(title, 'utf8')) : null;
  const mentionsText = table ? toCsv(table.header, table.rows.slice(0, ROWS)) : '';
  run = await analyze({ vision: old.vision, product: file || old.title, mentionsText, mentionsMode: 'search', competitorsMode: 'search' }, {
    ask: askModel,
    provider: PROVIDER,
    onEvent: (e) => { if (e.state || e.res) console.log(`${id} шаг ${e.step}: ${e.state ?? ''} ${e.res ?? ''}`); },
  });
  run.title = keep.title;
} else if (flag === '--from') {
  run = JSON.parse(readFileSync(file, 'utf8'));
} else if (flag === '--new') {
  const list = JSON.parse(readFileSync(join(root, 'data', '_исходники', 'видения_b2c.json'), 'utf8'));
  const item = list.find((x) => x.name === file);
  if (!item) { console.log(`${id}: в перечне нет видения «${file}»`); process.exit(1); }
  mkdirSync(dir, { recursive: true });
  // Таблица: заголовок и первые 100 отзывов (отзыв может занимать несколько строк — режем по записям).
  const table = csv ? parseCsv(readFileSync(csv, 'utf8')) : null;
  const mentionsText = table ? toCsv(table.header, table.rows.slice(0, ROWS)) : '';
  run = await analyze({ vision: item.vision, product: title || item.name, mentionsText, mentionsMode: csv && also !== 'search' ? 'mine' : 'search', competitorsMode: 'search' }, {
    ask: askModel,
    provider: PROVIDER,
    onEvent: (e) => { if (e.state || e.res) console.log(`${id} шаг ${e.step}: ${e.state ?? ''} ${e.res ?? ''}`); },
  });
} else {
  if (!prev) { console.log(`${id}: нет прежнего run.json — неоткуда взять видение и название`); process.exit(1); }
  run = await analyze({ vision: prev.vision, product: prev.title, mentionsMode: 'search', competitorsMode: 'search' }, {
    ask: askModel,
    provider: PROVIDER,
    onEvent: (e) => { if (e.state || e.res) console.log(`шаг ${e.step}: ${e.state ?? ''} ${e.res ?? ''}`); },
  });
}

// Разбор, где модель не ответила (лимит, сбой), не сохраняется: он затёр бы прежний хорошим не заменив.
const broken = (run.problems ?? []).filter((p) => /Модель вернула ошибку|не ответила|limit/i.test(p));
if (broken.length) {
  console.log(`${id}: не сохранён — модель не выполнила шаги:\n  ${broken.join('\n  ')}`);
  process.exit(1);
}

// Конкуренты разбора — только с подтверждённой страницей и не сам продукт.
if (flag !== '--from') {
  const ok = [];
  for (const c of run.competitors) {
    const own = /сбер/i.test(c.name);
    const check = own ? { ok: false, why: 'это сам продукт или его компания' } : await checkOffer(c);
    console.log(`${id}   ${check.ok ? 'конкурент оставлен' : 'конкурент убран  '} ${c.name} — ${c.product ?? ''} | ${check.why}`);
    if (check.ok) ok.push(c);
  }
  const keepUrl = new Set(ok.map((c) => `${c.name}|${c.url}`));
  run.competitors = ok;
  for (const p of run.premises) p.competitors = (p.competitors ?? []).filter((c) => keepUrl.has(`${c.name}|${c.url}`));
  run.summary.competitors = ok.length;
}

const day = new Date(run.meta.at).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
const { live, ...meta } = run.meta;
const { hypotheses = [], ...rest } = run;
const saved = {
  ...rest,
  id,
  meta: {
    ...meta,
    ...(keep?.subtitle ? { subtitle: keep.subtitle } : {}),
    note: `Разбор выполнен самим сервисом ${day} и сохранён как пример.`,
  },
};
writeFileSync(join(dir, 'run.json'), `${JSON.stringify(saved, null, 1)}\n`);
writeFileSync(join(dir, 'hypotheses.json'), `${JSON.stringify(hypotheses.map(({ premise, text, action, test, basis }) => ({ premise, text, action, test, basis })), null, 1)}\n`);
writeFileSync(join(dir, 'traits.json'), `${JSON.stringify(run.premises.map((p) => ({ premise: p.id, kind: p.kind, critical: p.critical })), null, 1)}\n`);
const s = run.summary;
console.log(`${id}: сохранён разбор за ${meta.seconds} с — предпосылок ${s.premises}, упоминаний ${s.mentions}, отметок ${s.marks}, конкурентов ${s.competitors}, гипотез ${hypotheses.length}, тем вне видения ${(run.outside ?? []).length}`);
