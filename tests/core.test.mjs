// Приёмочные проверки ядра на контрольном наборе с известным ответом.
// Разметка берётся из ключа: здесь проверяется код, а не модель.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseCsv, toCsv } from '../app/js/csv.js';
import { authorKey, plural } from '../app/js/text.js';
import { normDate, mapReviews, safeUrl } from '../app/js/tables.js';
import { validateLabels, quoteIsExact } from '../app/js/labels.js';
import { analyze, loadTables } from '../memo/js/pipeline.js';
import { memoToText } from '../memo/js/memo.js';
import { buildLabelTask, labelContext, labelTaskId, labelsForTask } from '../memo/js/prompt.js';

const data = join(dirname(fileURLToPath(import.meta.url)), '..', 'memo', 'data');
const read = (...p) => readFileSync(join(data, ...p), 'utf8');
const json = (...p) => JSON.parse(read(...p));

const vision = json('control', 'vision.json');
const question = json('control', 'question.json');
const key = json('control', 'key.json');
const E = key.expected;

const run = (labels = key.labels) => analyze({
  vision, question,
  reviewsCsv: read('control', 'reviews.csv'),
  metricsCsv: read('control', 'metrics.csv'),
  labels,
});

test('CSV: кавычки, перенос строки в ячейке, точка с запятой, BOM', () => {
  const src = '﻿автор;текст\n"Иван; П.";"первая строка\nвторая ""в кавычках"""\n;пусто\n';
  const p = parseCsv(src);
  assert.equal(p.delimiter, ';');
  assert.deepEqual(p.header, ['автор', 'текст']);
  assert.equal(p.rows.length, 2);
  assert.equal(p.rows[0]['автор'], 'Иван; П.');
  assert.equal(p.rows[0]['текст'], 'первая строка\nвторая "в кавычках"');
  const again = parseCsv(toCsv(p.header, p.rows, ','));
  assert.equal(again.rows[0]['текст'], p.rows[0]['текст']);
  assert.equal(p.rows[1].__line, 4);
  assert.throws(() => parseCsv('текст,автор\n"отзыв,автор'), /со строки 2/);
});

test('Текст: ключ автора, даты, формы слов', () => {
  assert.equal(authorKey('  ИРИНА  К. '), authorKey('Ирина К.'));
  assert.equal(authorKey('Семён П.'), authorKey('Семен П.'));
  assert.equal(authorKey('   '), null);
  // Подписи вместо имени — разные люди: ключа нет, каждый отзыв считается отдельно.
  for (const anon of ['Анонимный пользователь', 'Анонимно', 'Гость', 'Пользователь', 'Аноним', 'Anonymous']) assert.equal(authorKey(anon), null, anon);
  assert.notEqual(authorKey('Аноним7115329'), null);
  assert.notEqual(authorKey('user-512925878121'), null);
  assert.equal(normDate('05.11.2026'), '2026-11-05');
  assert.equal(normDate('2026-11-05T10:00'), '2026-11-05');
  assert.equal(normDate('вчера'), '');
  assert.equal(normDate('2026-02-31'), '');
  assert.deepEqual([1, 2, 5, 11, 21, 22].map((n) => plural(n, 'человек', 'человека', 'человек')),
    ['человек', 'человека', 'человек', 'человек', 'человек', 'человека']);
});

test('Таблица без столбца текста даёт понятную ошибку', () => {
  const r = mapReviews(parseCsv('a,b\n1,2\n'));
  assert.equal(r.reviews.length, 0);
  assert.match(r.problems[0], /Не найден столбец с текстом/);
});

test('Ссылка на исходный отзыв доходит до цитаты; небезопасная ссылка отбрасывается', () => {
  assert.equal(safeUrl('https://example.org/review/1/'), 'https://example.org/review/1/');
  assert.equal(safeUrl('javascript:alert(1)'), '');
  assert.equal(safeUrl('https://example.org/a b'), '');
  const csv = 'автор,дата,текст,ссылка\nА,2026-10-02,"Хочу оплату частями, без неё не куплю.",https://example.org/review/1/\n';
  const out = analyze({
    vision: { assumptions: [] }, question: { feature: 'оплата частями' }, reviewsCsv: csv,
    labels: [{ id: 1, relevant: true, stance: 'for', quote: 'Хочу оплату частями', step: null, assumptions: [] }],
  });
  const claim = out.memo.claims.find((c) => c.section === 'for' && c.evidence);
  assert.equal(claim.evidence[0].url, 'https://example.org/review/1/');
  assert.match(memoToText(out.memo), /https:\/\/example\.org\/review\/1\//);
});

test('Проверка 1: уникальные авторы совпадают с ключом', () => {
  const { agg, reviews } = run();
  assert.equal(reviews.length, E.reviews);
  assert.equal(agg.people.unique, E.uniqueAuthors);
  assert.equal(agg.people.anonymous, E.anonymousReviews);
  const repeats = Object.fromEntries(agg.people.repeats.map((p) => [p.author.trim(), p.count]));
  for (const [author, count] of Object.entries(E.repeats)) {
    const found = agg.people.repeats.find((p) => authorKey(p.author) === authorKey(author));
    assert.equal(found?.count, count, `повторы автора ${author}: ${JSON.stringify(repeats)}`);
  }
  assert.equal(agg.people.repeats.length, Object.keys(E.repeats).length);
});

test('Счёт людей по вопросу: шесть отзывов одного автора — один человек', () => {
  const { agg } = run();
  assert.equal(agg.stance.for.people, E.for.people);
  assert.equal(agg.stance.for.reviews, E.for.reviews);
  assert.equal(agg.stance.for.anonReviews, E.for.anonReviews);
  assert.equal(agg.stance.against.people, E.against.people);
  assert.equal(agg.stance.other_cause.people, E.other_cause.people);
  assert.equal(agg.stance.other_cause.reviews, E.other_cause.reviews);
  assert.equal(agg.stance.mixed.people, E.mixed.people);
  assert.equal(agg.relevantPeople, E.relevantPeople);
  assert.equal(authorKey(agg.loudest.author), authorKey(E.loudest.author));
  assert.equal(agg.loudest.reviews, E.loudest.reviews);
  assert.equal(agg.loudest.ofReviews, E.loudest.ofReviews);
  assert.equal(agg.timeline.before, E.timeline.before);
  assert.equal(agg.timeline.after, E.timeline.after);
});

test('Допущения видения: подтверждают и противоречат — по людям', () => {
  const { agg } = run();
  for (const [id, exp] of Object.entries(E.assumptions)) {
    const a = agg.assumptions.find((x) => x.id === id);
    assert.equal(a.confirms.people, exp.confirms, `${id} подтверждают`);
    assert.equal(a.contradicts.people, exp.contradicts, `${id} противоречат`);
  }
});

test('Допущение без единого отзыва попадает в пробелы, а не в подтверждённые', () => {
  const { memo } = run();
  const gaps = memo.sections.find((s) => s.key === 'gaps').claims;
  for (const id of E.untestedAssumptions) {
    assert.ok(gaps.some((c) => c.assumption === id && /отзывов нет/.test(c.text)), `нет пробела по ${id}`);
    assert.ok(!memo.claims.some((c) => c.assumption === id && c.kind === 'fact'));
  }
});

test('Метрики: провал найден на заложенном шаге и связан с отзывами', () => {
  const { funnel, agg, memo } = run();
  assert.equal(funnel.biggestFall.from, E.funnel.from);
  assert.equal(funnel.biggestFall.to, E.funnel.to);
  assert.equal(funnel.lowest.from, E.funnel.from);
  const s = agg.steps.find((x) => x.step === E.stepMentions.step);
  assert.equal(s.for.people, E.stepMentions.for);
  assert.equal(s.other_cause.people, E.stepMentions.other_cause);
  assert.equal(memo.link.status, E.link);
});

test('Проверка 2: у каждого утверждения по отзывам есть дословная цитата из названной строки', () => {
  const { memo, reviews, metrics } = run();
  const byId = new Map(reviews.map((r) => [r.id, r]));
  const ids = new Set(memo.claims.map((c) => c.id));
  let checkedQuotes = 0;
  for (const c of memo.claims) {
    if (c.source === 'reviews') {
      assert.ok(c.evidence?.length > 0, `нет цитат: ${c.text}`);
      for (const e of c.evidence) {
        const r = byId.get(e.reviewId);
        assert.ok(r, `нет строки ${e.reviewId}`);
        assert.equal(e.row, r.row);
        assert.ok(r.text.includes(e.quote), `цитата не из строки ${e.row}: ${e.quote}`);
        checkedQuotes++;
      }
      if (typeof c.people === 'number') {
        const distinct = new Set(c.evidence.map((e) => authorKey(e.author)).filter(Boolean)).size;
        assert.equal(distinct, c.people, `число людей не равно числу авторов в цитатах: ${c.text}`);
      }
    }
    if (c.source === 'metrics') {
      assert.ok(c.refs?.length > 0, `нет ссылок на метрики: ${c.text}`);
      for (const ref of c.refs) assert.ok(metrics.some((m) => m.row === ref.row && m.value === ref.value));
    }
    for (const b of c.basedOn ?? []) assert.ok(ids.has(b), `ссылка на несуществующее утверждение ${b}`);
  }
  assert.ok(checkedQuotes >= 60, `проверено цитат: ${checkedQuotes}`);
});

test('Проверка 4: противоречащие примеры попадают в записку', () => {
  const { memo } = run();
  const against = memo.sections.find((s) => s.key === 'against');
  const texts = against.claims.map((c) => c.text).join(' | ');
  assert.match(texts, /Назвали возможность ненужной или нежелательной — 3 человека/);
  assert.match(texts, /другую причину той же проблемы: 4 человека/);
  assert.match(texts, /Высказывались и за, и против: 1 человек/);
  assert.equal(memo.status, E.verdict);
  assert.ok(memo.sections.find((s) => s.key === 'gaps').claims.some((c) => /разбивка ухода/.test(c.text)));
});

test('Проверка 5: на урезанном наборе вывода нет', () => {
  const thinKey = json('control_thin', 'key.json');
  const out = analyze({ vision, question, reviewsCsv: read('control_thin', 'reviews.csv'), labels: thinKey.labels });
  assert.equal(out.reviews.length, thinKey.expected.reviews);
  assert.equal(out.agg.relevantPeople, thinKey.expected.relevantPeople);
  assert.equal(out.memo.status, 'insufficient');
  assert.equal(out.memo.sections.find((s) => s.key === 'hypothesis'), undefined);
  assert.match(out.memo.verdict.text, /Для решения данных пока мало/);
  assert.ok(out.memo.claims.some((c) => /нужны отзывы других авторов/.test(c.text)));
  assert.ok(out.memo.claims.some((c) => /Нет таблицы метрик/.test(c.text)));
});

test('Проверка 6 (раздельность): факт, трактовка и пробел помечены, вывод — всегда трактовка', () => {
  const { memo } = run();
  assert.equal(memo.verdict.kind, 'reading');
  for (const c of memo.claims) assert.ok(['recorded', 'fact', 'gap', 'reading'].includes(c.kind));
  for (const c of memo.sections.find((s) => s.key === 'hypothesis').claims) assert.equal(c.kind, 'reading');
  for (const c of memo.sections.find((s) => s.key === 'gaps').claims) assert.equal(c.kind, 'gap');
  const text = memoToText(memo);
  assert.match(text, /\[факт\]/);
  assert.match(text, /\[трактовка\]/);
  assert.match(text, /\[пробел\]/);
});

test('Источник, смещённый к жалобам, помечается пробелом; вывод называет другие причины', () => {
  const base = run();
  assert.match(base.memo.verdict.text, /Другую причину той же проблемы называют 4 человека/);
  assert.ok(!base.memo.claims.some((c) => /смещён к жалобам/.test(c.text)));
  const rows = Array.from({ length: 12 }, (_, i) => `Автор ${i},2026-10-0${(i % 9) + 1},${i < 8 ? 1 : 5},"Отзыв номер ${i} о работе магазина."`);
  const out = analyze({ vision: { assumptions: [] }, question: { feature: 'оплата частями' }, reviewsCsv: `автор,дата,оценка,текст\n${rows.join('\n')}\n`, labels: [] });
  assert.equal(out.agg.ratings.lowest, 8);
  assert.ok(out.memo.claims.some((c) => c.kind === 'gap' && /67% отзывов — с минимальной оценкой/.test(c.text)));
});

test('Вымышленные метрики помечены в каждом утверждении, которое на них стоит', () => {
  const plain = run();
  assert.ok(plain.memo.claims.every((c) => !c.synthetic));
  const out = analyze({
    vision, question, labels: key.labels, metricsSynthetic: true,
    reviewsCsv: read('control', 'reviews.csv'), metricsCsv: read('control', 'metrics.csv'),
  });
  const metric = out.memo.claims.filter((c) => c.source === 'metrics');
  assert.ok(metric.length >= 2);
  assert.ok(metric.every((c) => c.synthetic === true));
  assert.ok(out.memo.claims.filter((c) => c.source === 'reviews').every((c) => !c.synthetic));
  assert.ok(out.memo.claims.find((c) => c.section === 'hypothesis').synthetic);
  assert.match(memoToText(out.memo), /\[факт, метрики вымышлены\]/);
});

test('Выдуманная цитата отбрасывается и не попадает в подсчёт', () => {
  const labels = key.labels.map((l) => ({ ...l }));
  const target = labels.find((l) => l.stance === 'against');
  target.quote = 'рассрочка мне совершенно не нужна никогда';
  const { validation, agg, memo } = run(labels);
  assert.equal(validation.rejected.length, 1);
  assert.match(validation.rejected[0].reason, /дословно/);
  assert.equal(agg.stance.against.people, E.against.people - 1);
  assert.equal(validation.unresolved, 1);
  assert.ok(memo.claims.some((c) => /не прошедшими проверку, или без меток: 1/.test(c.text)));
});

test('Проверка меток: несуществующий номер, повтор, чужое допущение, пересказ вместо цитаты', () => {
  const reviews = [{ id: 1, row: 1, author: 'А', date: '', text: 'Хочу оплату частями, без неё не куплю.' }];
  const v = { assumptions: [{ id: 'A1', text: 'x' }] };
  const asm = { id: 'A1', stance: 'contradicts', quote: 'без неё не куплю' };
  const ok = { id: 1, relevant: true, stance: 'for', quote: 'Хочу оплату частями', step: null, assumptions: [asm] };
  const check = (labels) => validateLabels({ reviews, labels, vision: v });
  assert.equal(check([ok]).rejected.length, 0);
  assert.equal(check([ok]).valid[0].assumptions.length, 1);
  assert.equal(check([{ ...ok, id: 7 }]).rejected[0].part, 'label');
  assert.equal(check([ok, ok]).rejected[0].reason, 'повторная метка');
  assert.equal(check([{ ...ok, stance: null }]).rejected[0].part, 'question');
  assert.equal(check([{ ...ok, assumptions: [{ ...asm, id: 'Z9' }] }]).rejected[0].part, 'assumption');
  assert.equal(check([{ ...ok, assumptions: [asm, asm] }]).rejected[0].reason, 'допущение указано дважды');
  // Части независимы: пересказ вместо цитаты по вопросу не отменяет годное допущение, и наоборот.
  const badQuestion = check([{ ...ok, quote: 'просит рассрочку' }]);
  assert.equal(badQuestion.rejected.length, 1);
  assert.equal(badQuestion.valid[0].relevant, false);
  assert.equal(badQuestion.valid[0].assumptions.length, 1);
  const badAssumption = check([{ ...ok, assumptions: [{ ...asm, quote: 'не готов платить сразу' }] }]);
  assert.equal(badAssumption.valid[0].relevant, true);
  assert.equal(badAssumption.valid[0].assumptions.length, 0);
  assert.equal(check([]).missing.length, 1);
  assert.equal(check([{ ...ok, relevant: 'false', stance: null }]).processed, 0);
  assert.equal(check([{ ...ok, assumptions: {} }]).rejected[0].part, 'assumption');
  assert.equal(quoteIsExact('Хочу\nоплату частями', 'Хочу оплату частями'), false);
  assert.equal(quoteIsExact('Хочу оплату частями', 'частями'), false);
});

test('Отсутствие разметки не превращается в отсутствие аргументов', () => {
  const { memo, validation } = run([]);
  assert.equal(validation.processed, 0);
  assert.match(memo.verdict.text, /Вывод отложен/);
  assert.ok(!memo.claims.some((claim) => ['for', 'against'].includes(claim.section)));
  const partial = run([key.labels[0]]);
  assert.match(partial.memo.verdict.text, /Разобрана часть выборки/);
});

test('Воронка различает пропуск и ноль, исключает дубли и некорректные переходы', () => {
  const table = (rows) => loadTables({ reviewsCsv: '', metricsCsv: 'шаг,период,значение\n' + rows });
  for (const rows of [
    'Старт,2026-10,50\nФиниш,2026-10,',
    'Старт,2026-10,50\nФиниш,2026-10,20\nФиниш,2026-10,45',
    'Старт,2026-10,50\nФиниш,2026-10,70',
    'Старт,2026-10,50\nФиниш,2026-10,-1',
  ]) {
    const { funnel, problems } = table(rows);
    assert.equal(funnel.lowest, null);
    assert.ok(problems.some((message) => /строк/i.test(message)));
  }
  const { funnel } = table('Старт,2026-11,50\nФиниш,2026-11,0\nФиниш,2026-10,30\nСтарт,2026-10,50');
  assert.deepEqual(funnel.periods, ['2026-10', '2026-11']);
  assert.equal(funnel.lowest.rate, 0);
});

test('Альтернативная причина на соседнем шаге учтена, автор в сводном числе один', () => {
  const reviewsCsv = 'автор,текст\nА,Описание проблемы с продуктом\nБ,Описание проблемы с продуктом\nБ,Описание проблемы с продуктом\nБ,Описание проблемы с продуктом';
  const labels = [
    [1, 'for', 'Старт'], [2, 'other_cause', 'Финиш'], [3, 'for', null], [4, 'against', null],
  ].map(([id, stance, step]) => ({ id, stance, step, relevant: true, quote: 'Описание проблемы с продуктом' }));
  const out = analyze({ vision, question, reviewsCsv, labels, metricsCsv: 'шаг,период,значение\nСтарт,2026-10,50\nФиниш,2026-10,30' });
  assert.equal(out.memo.link.status, 'split');
  assert.equal(out.agg.stance.other_cause.people, 1);
  assert.equal(out.agg.stance.mixed.people, 1);
  assert.equal(out.agg.counterexamplePeople, 1);
});

test('Синтетическое демо по накоплениям: цитаты, повтор автора, контрпримеры и воронка', async () => {
  const demo = JSON.parse(readFileSync(new URL('../memo/data/savings-synthetic.json', import.meta.url), 'utf8'));
  const out = analyze({ ...demo, metricsSynthetic: demo.synthetic });
  assert.equal(out.reviews.length, 21);
  assert.equal(out.agg.people.unique, 17);
  assert.equal(out.agg.people.repeats.find((author) => author.author === 'Клиент 01').count, 3);
  assert.deepEqual(['for', 'against', 'conditional_against', 'other_cause', 'mixed'].map((s) => out.agg.stance[s].people), [6, 3, 1, 3, 1]);
  assert.equal(out.agg.stance.for.anonReviews, 1);
  assert.equal(out.validation.processed, out.reviews.length);
  assert.deepEqual(out.validation.rejected, []);
  assert.equal(out.memo.status, 'qualified');
  const condition = out.memo.claims.find((c) => c.linkTitle === 'Условное возражение');
  assert.equal(condition.evidence[0].row, 11);
  assert.match(condition.evidence[0].quote, /если ради неё снизят надбавку за покупки/);
  assert.ok(out.memo.verdict.basedOn.includes(condition.id));
  assert.ok(out.memo.verdict.text.includes(condition.evidence[0].quote.replace(/\.$/, '')));
  const hypothesis = out.memo.claims.find((c) => c.section === 'hypothesis');
  assert.match(hypothesis.text, /отдельный вариант с сохранением действующих условий/);
  assert.ok(hypothesis.basedOn.includes(condition.id));
  assert.equal(out.memo.link.status, 'split');
  assert.equal(out.funnel.biggestFall.rateFirst, 0.75);
  assert.equal(out.funnel.biggestFall.rateLast, 0.60);
  assert.ok(out.memo.claims.every((claim) => (claim.evidence ?? []).every((evidence) =>
    out.reviews.find((review) => review.id === evidence.reviewId)?.text.includes(evidence.quote))));
  assert.ok(out.memo.claims.some((claim) => claim.section === 'hypothesis' && claim.synthetic));

  const withoutObjections = demo.labels.map((label) => [9, 10, 11, 12].includes(label.id)
    ? { ...label, relevant: false, stance: null, quote: '' }
    : label);
  assert.equal(analyze({ ...demo, labels: withoutObjections }).memo.status, 'signal');

  const taskId = await labelTaskId(labelContext(demo));
  const task = buildLabelTask({ vision: demo.vision, question: demo.question, steps: out.funnel.steps, reviews: out.reviews, taskId });
  assert.match(task, /\[21\] С повышенной ставкой без подписки/);
  assert.match(task, /"labels":\[/);
  assert.doesNotMatch(task, /Клиент 01/);
});

const withdrawalDemo = JSON.parse(readFileSync(new URL('../memo/data/savings-withdrawal.json', import.meta.url), 'utf8'));

test('Новый набор по вкладу: люди, строки, ограниченная поддержка и оговорка в выводе', () => {
  const { agg, memo, funnel, validation, reviews, metrics } = analyze({ ...withdrawalDemo, metricsSynthetic: true });
  assert.equal(validation.processed, 12);
  assert.deepEqual(validation.rejected, []);
  assert.deepEqual([agg.people.unique, agg.people.anonymous, agg.relevantPeople], [9, 1, 7]);
  assert.deepEqual(agg.stance.for.persons.map((p) => p.author).sort(), ['Ася', 'Инна', 'Марат']);
  assert.deepEqual(agg.stance.for.persons.find((p) => p.author === 'Ася').items.map((i) => i.row), [2, 4]);
  assert.equal(agg.stance.for.anonReviews, 1);
  assert.deepEqual(['against', 'conditional_against', 'other_cause', 'mixed'].map((s) => agg.stance[s].people), [1, 1, 1, 1]);
  assert.equal(agg.counterexamplePeople, 4);
  assert.equal(memo.status, 'limited');
  assert.match(memo.verdict.text, /3 человека/);
  assert.match(memo.verdict.text, /данных пока мало/);
  assert.match(memo.verdict.text, /если из-за него снизят базовую ставку/);
  assert.doesNotMatch(memo.verdict.text, /[Зз]апроса.*не видно/);
  assert.equal(memo.link.status, 'split');
  assert.deepEqual(funnel.periods, ['2026-09', '2026-11']);
  assert.deepEqual([funnel.biggestFall.rateFirst, funnel.biggestFall.rateLast], [0.8, 0.6]);
  assert.deepEqual(funnel.biggestFall.refs.map((m) => m.row), [4, 5, 2, 3]);
  for (const claim of memo.claims) {
    for (const e of claim.evidence ?? []) assert.ok(reviews.find((r) => r.row === e.row && r.author === e.author)?.text.includes(e.quote));
    for (const ref of claim.refs ?? []) assert.deepEqual(ref, metrics.find((m) => m.row === ref.row));
  }
  const condition = memo.claims.find((c) => c.linkTitle === 'Условное возражение');
  assert.equal(condition.evidence[0].row, 7);
  assert.equal(condition.evidence[0].author, 'Лада');
  assert.ok(memo.claims.find((c) => c.section === 'hypothesis').basedOn.includes(condition.id));
});

test('Анонимная и смешанная поддержка сохраняются в записке даже без однозначных сторонников', () => {
  const labels = withdrawalDemo.labels.map((l) => l.id <= 4 ? { ...l, relevant: true, stance: 'other_cause' } : l);
  const { memo, agg } = analyze({ ...withdrawalDemo, labels });
  assert.equal(agg.stance.for.people, 0);
  assert.equal(memo.status, 'no_signal');
  assert.match(memo.verdict.text, /Смешанную позицию/);
  assert.match(memo.verdict.text, /1 обращение в поддержку без имени/);
  assert.ok(!memo.claims.some((c) => /никто явно не попросил/.test(c.text)));
});

test('JSON привязан к вопросу, видению, порядку отзывов и исходным таблицам', async () => {
  const d = withdrawalDemo;
  const identify = (input) => labelTaskId(labelContext(input));
  const id = await identify(d);
  const packet = { taskId: id, labels: d.labels };
  assert.match(id, /^v1-[\da-f]{64}$/);
  assert.equal(await identify({ ...d, reviewsCsv: '\uFEFF' + d.reviewsCsv }), id);
  assert.deepEqual(labelsForTask(JSON.parse(JSON.stringify(packet)), id), d.labels);
  for (const old of [d.labels, { labels: d.labels }, null]) {
    assert.throws(() => labelsForTask(old, id), /нет идентификатора задания/);
  }
  assert.throws(() => labelsForTask({ taskId: id }, id), /нет списка меток/);
  const altered = [
    ...['text', 'feature', 'problem', 'moveDate'].map((k) => ({ question: { ...d.question, [k]: 'другое' } })),
    ...['product', 'audience', 'job'].map((k) => ({ vision: { ...d.vision, [k]: 'другое' } })),
    { vision: { ...d.vision, assumptions: d.vision.assumptions.map((a) => ({ ...a, text: a.text + '?' })) } },
    { reviewsCsv: d.reviewsCsv.replace('Ася', 'Алия') },
    { reviewsCsv: d.reviewsCsv.replace('2026-09-04', '2026-09-05') },
    { reviewsCsv: d.reviewsCsv.replace('проценты', 'рубли') },
    { reviewsCsv: d.reviewsCsv.split('\n').reverse().join('\n') },
    { metricsCsv: d.metricsCsv.replace('120', '100') }, { metricsCsv: '' },
  ];
  for (const changes of altered) {
    const changedId = await identify({ ...d, ...changes });
    assert.throws(() => labelsForTask(packet, changedId), /к другому вопросу, видению или набору/);
  }
  const tables = loadTables(d);
  const task = buildLabelTask({ ...d, reviews: tables.reviews, steps: tables.funnel.steps, taskId: id });
  assert.ok(task.includes(`"taskId":"${id}"`));
  assert.match(task, /conditional_against/);
});

test('Текстовые, пустые, несуществующие и разномасштабные периоды останавливают расчёт с номером строки', () => {
  const table = (first, last) => loadTables({ reviewsCsv: '', metricsCsv: `шаг,период,значение\nНачало,${last},200\nКонец,${last},120\nНачало,${first},200\nКонец,${first},160` });
  for (const p of ['ноябрь', '09', '', '2026-13', '2026-02-29', '2025-W53', '2026-W00']) {
    assert.throws(() => table('2026-09', p), /Строка 2.*Период.*2026-09/);
  }
  assert.throws(() => table('2026-09-01', '2026-11'), /Строка 4.*один тип периодов/);
  for (const [first, last] of [['2026-09', '2026-11'], ['2024-02-29', '2024-03-01'], ['2026-W53', '2027-W01']]) {
    const { funnel } = table(first, last);
    assert.deepEqual(funnel.periods, [first, last]);
    assert.equal(funnel.lowest.period, last);
    assert.equal(Math.round(100 * funnel.biggestFall.delta), -20);
  }
});

test('Записка сверки в docs/ собрана из текущего кода и совпадает с ключом', async () => {
  const { memoMarkdown, MEMO_FILE } = await import('../tools/make_memo.mjs');
  const md = memoMarkdown();
  assert.equal(readFileSync(MEMO_FILE, 'utf8'), md, 'docs/записка_сверка.md устарела: node tools/make_memo.mjs');
  assert.match(md, /Данные вымышлены/);
  for (const line of md.split('\n').filter((l) => /^\| (Отзывов|Уникальных|«За»|Противоречащие|Высказались)/.test(l))) {
    const [, , got, want] = line.split('|').map((x) => x.trim());
    assert.equal(got, want, line);
  }
});
