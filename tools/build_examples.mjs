// Собирает примеры для радара предпосылок из data/examples/<id>/ в app/demo/radar/.
// Запуск: node tools/build_examples.mjs
//
// В папке примера: vision.json, premises.json, mentions.json, labels.json, competitors.json.
// Статусы и рекомендации считает код; здесь же отбрасывается всё, что не прошло проверку дословности.
// Либо в папке лежит run.json — результат разбора, выполненного самим сервисом (tools/engine.mjs):
// он уже посчитан тем же кодом, здесь только перепроверяется дословность и он копируется как есть.

import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BEYOND_NOTE, KINDS, STATUSES, attachChecks, attachHypotheses, attachOutside, attachThemeCompetitors, attachThemeTone, attachTargetVision, attachThemeHypotheses, beyondNote, buildExample, premiseStatus, recommend, wordsBeyondVision } from '../app/js/premises.js';
import { zoneCounts } from '../app/js/zones.js';
import { portfolio } from '../app/js/portfolio.js';
import { authorKey, normText } from '../app/js/text.js';

// Сохранённый разбор хранит число людей, посчитанное при разборе. Раньше подписи вместо имени
// («Анонимный пользователь», «Гость») склеивались в одного человека. Полного списка упоминаний в run.json нет,
// поэтому поправка — по отмеченным упоминаниям: каждый анонимный отзыв сверх первого с той же подписью — ещё человек.
const anonymousExtra = (run) => {
  const by = new Map();
  const marks = [...run.premises.flatMap((p) => [...(p.confirms ?? []), ...(p.contradicts ?? [])]), ...(run.outside ?? []).flatMap((t) => t.items ?? [])];
  for (const m of marks) {
    const raw = normText(m.author ?? '').toLowerCase().replace(/ё/g, 'е');
    if (!raw || authorKey(m.author) !== null) continue;
    if (!by.has(raw)) by.set(raw, new Set());
    by.get(raw).add(m.mention);
  }
  return [...by.values()].reduce((n, ids) => n + ids.size - 1, 0);
};

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'app', 'demo', 'radar');
mkdirSync(out, { recursive: true });

// Порядок показа и то, как получены данные. «file» — таблица подана; «search» — найдено в открытых источниках.
const SETS = [
  { id: 'deposits', mentions: 'file', competitors: 'search', note: '200 отзывов собраны с Банки.ру одной таблицей.' },
  { id: 'mortgage', mentions: 'file', competitors: 'search', note: '100 отзывов собраны с Банки.ру одной таблицей.' },
  { id: 'okko', mentions: 'search', competitors: 'search', note: 'Упоминания и конкуренты найдены поиском.' },
  { id: 'sberpay', mentions: 'search', competitors: 'search', note: 'Упоминания и конкуренты найдены поиском.' },
  { id: 'sberhealth', mentions: 'search', competitors: 'search', note: 'Упоминания и конкуренты найдены поиском.' },
  { id: 'sberprime', run: true },
  // Разобраны самим сервисом 08.12.2026: отзывы Банки.ру поданы таблицей либо упоминания найдены поиском.
  ...['debitcards', 'creditcards', 'credit', 'brokerage', 'invest', 'pfm', 'salutetv', 'salute', 'school21'].map((id) => ({ id, run: true })),
].map((s) => ({ ...s, view: 'zones' })); // все готовые примеры — на радаре с кольцами

// Тип и критичность предпосылки из traits.json (оценка модели). Предпосылка находится по коду или по тексту.
function withTraits(premises, traits) {
  return premises.map((p) => {
    const t = (traits ?? []).find((x) => x?.premise === p.id) ?? (traits ?? []).find((x) => normText(x?.premise) === normText(p.text));
    return { ...p, kind: KINDS.includes(t?.kind) ? t.kind : (p.kind ?? null), critical: [1, 2, 3].includes(t?.critical) ? t.critical : (p.critical ?? null) };
  });
}

// Сохранённый разбор: каждая цитата — подстрока своего упоминания, каждая опора — подстрока видения.
function checkRun(ex) {
  const vision = normText(ex.vision);
  const bad = [];
  for (const p of ex.premises) {
    if (!vision.includes(p.quote)) bad.push(`опора ${p.id} не найдена в видении`);
    for (const e of [...p.confirms, ...p.contradicts]) if (!e.text.includes(e.quote)) bad.push(`цитата в ${p.id} не найдена в упоминании ${e.mention}`);
  }
  for (const t of ex.outside ?? []) for (const e of t.items) if (!e.text.includes(e.quote)) bad.push(`цитата темы «${t.title}» не найдена в упоминании ${e.mention}`);
  return bad;
}
// В опубликованном примере подписи «кто выполнил разбор» и названия модели нет (решение пользователя 10.12).
const published = (ex) => { const { who, model, ...meta } = ex.meta ?? {}; return { ...ex, meta }; };
const WHO = 'Упоминания и предложения конкурентов собраны при разработке и 08.12.2026 сверены со страницами-источниками. Предпосылки записаны по тексту видения: слова, которых в нём нет, отсекает код. Отметки, тип, критичность и гипотезы — модель Claude Opus 5.5 по заданию сервиса. Статусы и рекомендации посчитаны кодом.';

// Данные нового радара: конкуренты по темам вне видения и способ проверки непроверенных предпосылок.
// view: 'zones' — пример открывается новым радаром с кольцами «есть в видении / надо поменять / нет в видении».
function withExtras(ex, read, set) {
  const out = attachTargetVision(attachChecks(attachThemeTone(attachThemeCompetitors(ex, read('theme_competitors.json', [])), read('theme_tone.json', [])), read('checks.json', [])), read('target_vision.json', []));
  return set.view ? { ...out, meta: { ...out.meta, view: set.view } } : out;
}

const index = [];
const themesNow = [];
for (const s of SETS) {
  const dir = join(root, 'data', 'examples', s.id);
  const read = (name, fallback) => (existsSync(join(dir, name)) ? JSON.parse(readFileSync(join(dir, name), 'utf8')) : fallback);
  // Пример с сохранённым разбором (run.json) собирается из него, даже если раньше собирался из файлов.
  if (s.run || existsSync(join(dir, 'run.json'))) {
    const run = read('run.json', null);
    if (!run) { console.log(`${s.id}: пропущен, нет run.json`); continue; }
    const bad = checkRun(run);
    if (bad.length) { console.log(`${s.id}: пропущен, не прошёл проверку дословности: ${bad.join('; ')}`); continue; }
    // Статусы, рекомендации и счёт по статусам пересчитываются действующим правилом.
    const premisesNow = withTraits(run.premises, read('traits.json', [])).map((p) => ({ ...p, status: premiseStatus({ confirms: p.confirms.length, contradicts: p.contradicts.length }) }));
    const counts = Object.fromEntries(STATUSES.map((st) => [st, premisesNow.filter((p) => p.status === st).length]));
    // Замечания о словах не из видения пересчитываются действующей проверкой.
    const beyond = premisesNow.map((p) => [p.text, wordsBeyondVision(p.text, run.vision, run.title)]).filter(([, w]) => w.length).map(([t, w]) => beyondNote(t, w));
    const problemsNow = [...run.problems.filter((t) => !t.startsWith(BEYOND_NOTE)), ...beyond];
    const current = { ...run, premises: premisesNow, recommendations: recommend(premisesNow), summary: { ...run.summary, people: run.summary.people + anonymousExtra(run), counts, outside: (run.outside ?? []).length }, problems: problemsNow, hypotheses: [], outside: run.outside ?? [] };
    const ready = withExtras(attachThemeHypotheses(attachHypotheses(current, read('hypotheses.json', [])), read('theme_hypotheses.json', [])), read, s);
    writeFileSync(join(out, `${s.id}.json`), JSON.stringify(published(ready)));
    index.push({ id: run.id, title: run.title, premises: run.summary.premises, mentions: run.summary.mentions, competitors: run.summary.competitors, counts, zones: zoneCounts(ready) });
    themesNow.push(...ready.outside.map((t) => ({ id: run.id, product: run.title, theme: t.title, people: t.people })));
    const k = counts;
    console.log(`${s.id}: сохранённый разбор; предпосылок ${run.summary.premises} (подтв. ${k.confirmed}, вопрос ${k.question}, расх. ${k.diverges}, нет данных ${k.nodata}); упоминаний ${run.summary.mentions}, отметок ${run.summary.marks}, конкурентов ${run.summary.competitors}`);
    console.log(`   гипотез с проверенной опорой: ${ready.hypotheses.length}; тем вне видения: ${ready.outside.length}`);
    for (const p of ready.problems) console.log(`   ! ${p}`);
    continue;
  }
  const vision = read('vision.json', null);
  const premises = read('premises.json', null);
  if (!vision || !premises) { console.log(`${s.id}: пропущен, нет видения или предпосылок`); continue; }
  const built = buildExample({
    vision,
    premises: withTraits(premises, read('traits.json', [])),
    mentions: read('mentions.json', []),
    labels: read('labels.json', []),
    competitors: read('competitors.json', []),
    meta: { mentionsMode: s.mentions, competitorsMode: s.competitors, note: s.note, who: WHO },
  });
  // Гипотезы — ответ модели из hypotheses.json; остаются только те, чья опора проверена.
  // Темы вне видения — ответ модели из outside.json; остаются только проверенные кодом.
  const ex = withExtras(attachThemeHypotheses(attachOutside(attachHypotheses(built, read('hypotheses.json', [])), read('outside.json', []), read('mentions.json', [])), read('theme_hypotheses.json', [])), read, s);
  writeFileSync(join(out, `${s.id}.json`), JSON.stringify(published(ex)));
  index.push({ id: ex.id, title: ex.title, premises: ex.summary.premises, mentions: ex.summary.mentions, competitors: ex.summary.competitors, counts: ex.summary.counts, zones: zoneCounts(ex) });
  themesNow.push(...ex.outside.map((t) => ({ id: ex.id, product: ex.title, theme: t.title, people: t.people })));
  const c = ex.summary.counts;
  console.log(`${s.id}: предпосылок ${ex.summary.premises} (подтв. ${c.confirmed}, вопрос ${c.question}, расх. ${c.diverges}, нет данных ${c.nodata}); упоминаний ${ex.summary.mentions}, отметок ${ex.summary.marks}, конкурентов ${ex.summary.competitors}`);
  console.log(`   гипотез с проверенной опорой: ${ex.hypotheses.length}; тем вне видения: ${ex.outside.length}${ex.outside.length ? ` (${ex.outside.map((t) => `${t.title} — ${t.people}`).join('; ')})` : ''}`);
  for (const p of ex.problems) console.log(`   ! ${p}`);
}
writeFileSync(join(out, 'index.json'), JSON.stringify(index, null, 1) + '\n');

// Сводка по всем разборам для главной: расстояние видения от клиентов и общие темы вне видения.
// Группы тем — ответ модели из data/common_themes.json (tools/make_common_themes.mjs); здесь остаются проверенные.
const commonFile = join(root, 'data', 'common_themes.json');
const summary = portfolio(index, themesNow, existsSync(commonFile) ? JSON.parse(readFileSync(commonFile, 'utf8')) : null);
writeFileSync(join(out, 'portfolio.json'), JSON.stringify(summary, null, 1) + '\n');
console.log(`сводка: продуктов ${summary.products.length}; общих тем ${summary.common.length}${summary.rejected.length ? `; отброшено групп ${summary.rejected.length}: ${summary.rejected.join(', ')}` : ''}`);
