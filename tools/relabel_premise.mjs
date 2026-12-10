// Переразметка одной предпосылки готового примера после смены её формулировки.
// Запуск: node tools/relabel_premise.mjs <id> <код предпосылки> <таблица.csv> [строк=100], затем пересборка примеров.
// Размечаются упоминания из поданной таблицы (те же строки и номера, что в разборе). Упоминания, найденные
// поиском, в сохранённом разборе целиком не хранятся: их прежние отметки по этой предпосылке остаются.
// Дословность цитат и счёт без повторов автора — buildExample, как в разборе.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from '../app/js/csv.js';
import { mapReviews } from '../app/js/tables.js';
import { buildExample } from '../app/js/premises.js';
import { askLabels } from './engine.mjs';
import { askModel } from './model_claude_code.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [id, pid, csv, rowsArg] = process.argv.slice(2);
if (!id || !pid || !csv) { console.log('Нужно: node tools/relabel_premise.mjs <id> <код предпосылки> <таблица.csv> [строк]'); process.exit(1); }
const N = Number(rowsArg) || 100;
const file = join(root, 'data', 'examples', id, 'run.json');
const run = JSON.parse(readFileSync(file, 'utf8'));
const p = run.premises.find((x) => x.id === pid);
if (!p) { console.log(`${id}: нет предпосылки ${pid}`); process.exit(1); }

const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const { reviews } = mapReviews(parseCsv(readFileSync(csv, 'utf8')));
const mentions = reviews.slice(0, N).map((r, i) => ({ id: i + 1, text: r.text, author: r.author, date: r.date, source: host(r.url) || 'Поданная таблица', url: r.url }));

// Номера должны совпасть с разбором: прежняя отметка из таблицы указывает на ту же строку.
const known = run.premises.flatMap((x) => [...x.confirms, ...x.contradicts]).filter((m) => m.mention <= N);
const off = known.filter((m) => mentions[m.mention - 1]?.url !== m.url);
if (!known.length || off.length) { console.log(`${id}: номера строк таблицы не совпадают с разбором (проверено ${known.length}, расхождений ${off.length}) — не размечаю`); process.exit(1); }

const { raw, model } = await askLabels([{ id: p.id, text: p.text, quote: p.quote }], mentions, { ask: askModel, onBatch: (done, all) => console.log(`${id} ${pid}: размечено ${done} из ${all}`) });
const built = buildExample({ vision: { title: run.title, vision: run.vision }, premises: [{ id: p.id, text: p.text, quote: p.quote, kind: p.kind, critical: p.critical }], mentions, labels: raw });
const fresh = built.premises[0];
const before = { confirms: p.confirms.length, contradicts: p.contradicts.length };
for (const stance of ['confirms', 'contradicts']) p[stance] = [...fresh[stance], ...p[stance].filter((m) => m.mention > N)];
const delta = p.confirms.length + p.contradicts.length - before.confirms - before.contradicts;
if (run.summary?.marks != null) run.summary.marks += delta;
if (run.meta?.labels != null) run.meta.labels += delta;
writeFileSync(file, `${JSON.stringify(run, null, 1)}\n`);
console.log(`${id} ${pid}: «${p.text}» — отметок от модели ${raw.length} (${model || '—'}); за ${before.confirms} → ${p.confirms.length}, против ${before.contradicts} → ${p.contradicts.length}`);
for (const m of [...p.confirms.map((x) => ['за', x]), ...p.contradicts.map((x) => ['против', x])]) console.log(`   ${m[0]} [${m[1].mention}] ${m[1].quote.slice(0, 140)}`);
