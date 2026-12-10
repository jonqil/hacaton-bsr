// Движок разбора своего видения на подставной модели: проверяется то, что делает код,
// а не качество ответов модели.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LABEL_RULE, LIMITS, PREMISE_RULE, STEPS, analyze, askLabels, askOutside } from '../tools/engine.mjs';

const VISION = 'Сервис помогает семье смотреть кино вместе. Подпиской легко делиться: в одном аккаунте пять профилей.';

// Подставная модель отвечает по тому, какие поля требует схема.
function fakeModel(overrides = {}) {
  const calls = [];
  const answers = {
    checks: { checks: [] },
    targetVision: { targetVision: [] },
    themeTone: { themeTone: [] },
    themeCompetitors: { themeCompetitors: [] },
    premises: { product: 'Кинозал', premises: [
      { text: 'Клиент делится подпиской с семьёй.', quote: 'Подпиской легко делиться', kind: 'need', critical: 3 },
      { text: 'Клиенту хватает пяти профилей.', quote: 'в одном аккаунте пять профилей', kind: 'ease', critical: 7 },
      { text: 'Клиент смотрит кино в дороге.', quote: 'этого в видении нет' },
    ] },
    mentions: { mentions: [
      { text: 'Делим подписку на всю семью, очень удобно, у каждого свой профиль.', author: 'Анна', date: '2026-01-10', source: 'Отзывы', url: 'https://example.org/1' },
      { text: 'Поделиться подпиской не вышло: второй телевизор выкидывает из аккаунта.', author: 'Пётр', date: '2026-02-11', source: 'Отзывы', url: 'https://example.org/2' },
      { text: 'Ещё раз: поделиться подпиской не вышло, пишу повторно.', author: 'Пётр', date: '2026-02-12', source: 'Отзывы', url: 'https://example.org/3' },
      { text: 'Текст без адреса страницы, его учитывать нельзя.', author: 'Олег', date: '', source: 'Форум', url: '' },
      { text: 'Подпиской делиться неудобно: каждый раз просит код из смс.', author: 'Ира', date: '2026-03-01', source: 'Отзывы', url: 'https://example.org/5' },
    ] },
    labels: { labels: [
      { mention: 1, premise: 'P1', stance: 'confirms', quote: 'Делим подписку на всю семью' },
      { mention: 2, premise: 'P1', stance: 'contradicts', quote: 'Поделиться подпиской не вышло' },
      { mention: 3, premise: 'P1', stance: 'contradicts', quote: 'поделиться подпиской не вышло' },
      { mention: 1, premise: 'P2', stance: 'confirms', quote: 'такого текста в упоминании нет' },
      { mention: 4, premise: 'P1', stance: 'contradicts', quote: 'Подпиской делиться неудобно' },
    ] },
    competitors: { competitors: [
      { name: 'Синема', product: 'Семейная подписка', url: 'https://example.com/family', offer: 'Семь профилей в подписке.', touches: [{ premise: 'P2', note: 'Профилей больше.' }] },
      { name: 'Без адреса', product: '', url: '', offer: 'Нет страницы.', touches: [] },
    ] },
    themes: { themes: [
      { title: 'Код из смс при входе', items: [
        { mention: 2, quote: 'второй телевизор выкидывает из аккаунта' },
        { mention: 3, quote: 'пишу повторно' },
        { mention: 4, quote: 'каждый раз просит код из смс' },
      ] },
    ] },
    hypotheses: { hypotheses: [
      { premise: 'P1', text: 'Клиентам мешают ограничения на устройства', action: 'Снять ограничение на число устройств', test: 'Опросить семьи с двумя телевизорами', basis: [1, 2] },
      { premise: 'P1', text: 'Лишняя гипотеза по той же предпосылке', action: 'Ничего не делать с этим', test: 'Никак не проверять это', basis: [1, 2] },
      { premise: 'P2', text: 'Гипотеза без цитат в опоре не проходит', action: 'Добавить профили в подписку', test: 'Спросить у клиентов в чате', basis: [] },
    ] },
    ...overrides,
  };
  const ask = async ({ schema, web, prompt, onActivity }) => {
    const kind = Object.keys(schema.properties).find((k) => k in answers && k !== 'product') ?? 'premises';
    calls.push({ kind, web: Boolean(web), prompt });
    if (web) onActivity?.({ tool: 'search', query: 'отзывы' });
    const answer = answers[kind];
    if (answer instanceof Error) throw answer;
    return { data: answer, model: 'test-model' };
  };
  return { ask, calls };
}

test('разбор: код отбрасывает недословное и считает людей, а не отзывы', async () => {
  const { ask, calls } = fakeModel();
  const events = [];
  const ex = await analyze({ vision: VISION }, { ask, onEvent: (e) => events.push(e), now: () => new Date('2026-12-08T10:00:00Z') });

  assert.equal(ex.title, 'Кинозал');
  assert.equal(ex.premises.length, 2, 'предпосылка без дословной опоры в видении отброшена');
  assert.equal(ex.summary.mentions, 4, 'упоминание без адреса страницы не учтено');
  const p1 = ex.premises.find((p) => p.id === 'P1');
  assert.equal(p1.confirms.length, 1);
  assert.equal(p1.contradicts.length, 2, 'два отзыва одного автора — один человек');
  assert.equal(p1.status, 'diverges');
  assert.equal(p1.contradicts[0].more, 1);
  const p2 = ex.premises.find((p) => p.id === 'P2');
  assert.equal(p2.confirms.length, 0, 'отметка с недословной цитатой в подсчёт не идёт');
  assert.equal(p2.competitors.length, 1);
  assert.equal(p2.status, 'nodata', 'конкурент статус не меняет');
  assert.deepEqual([p1.kind, p1.critical, p2.kind, p2.critical], ['need', 3, 'ease', null], 'критичность вне шкалы отбрасывается');
  assert.equal(ex.competitors.length, 1, 'конкурент без адреса страницы отброшен');
  assert.equal(ex.meta.live, true);
  assert.equal(ex.meta.model, 'test-model');
  assert.equal(ex.meta.mentionsMode, 'search');
  assert.equal(ex.hypotheses.length, 1, 'одна гипотеза на предпосылку, без цитат в опоре — не показывается');
  assert.deepEqual(ex.hypotheses[0].basis, [1, 2]);
  assert.equal(ex.hypotheses[0].people, 2);
  assert.ok(ex.problems.some((p) => p.includes('Гипотез без проверенной опоры')));
  assert.ok(ex.problems.some((p) => p.includes('не прошедших проверку дословности')));
  assert.ok(ex.problems.some((p) => p.includes('найденные поиском')));

  assert.equal(ex.outside.length, 0, 'тема от двух людей (два отзыва одного автора — один человек) не показывается');
  assert.equal(ex.summary.outside, 0);
  assert.ok(ex.problems.some((p) => p.includes('Тем вне видения')));

  assert.deepEqual(calls.map((c) => [c.kind, c.web]).sort(), [['checks', false], ['competitors', true], ['hypotheses', false], ['labels', false], ['mentions', true], ['premises', false], ['targetVision', false], ['themes', false]].sort());
  assert.ok(events.some((e) => e.step === 2 && e.activity?.startsWith('ищу')));
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => events.filter((e) => e.step === n && e.state === 'done').length > 0), [true, true, true, true, true, true]);
});

test('разбор: только поданная таблица — без поиска упоминаний', async () => {
  const { ask, calls } = fakeModel({ labels: { labels: [{ mention: 1, premise: 'P1', stance: 'confirms', quote: 'Делимся подпиской с родителями' }] } });
  const csv = 'текст,автор,дата\n"Делимся подпиской с родителями, всем хватает",Ира,01.03.2026\n';
  const ex = await analyze({ vision: VISION, product: 'Мой продукт', mentionsText: csv, mentionsMode: 'mine' }, { ask });
  assert.equal(ex.title, 'Мой продукт');
  assert.equal(ex.meta.mentionsMode, 'file');
  assert.equal(ex.summary.mentions, 1);
  assert.equal(ex.premises[0].confirms[0].date, '2026-03-01');
  assert.ok(!calls.some((c) => c.kind === 'mentions'), 'поиск упоминаний не запускался');
});

test('разбор: сбой поиска конкурентов не роняет разбор, ошибка входа — роняет', async () => {
  const soft = fakeModel({ competitors: new Error('страницы не открылись') });
  const ex = await analyze({ vision: VISION }, { ask: soft.ask });
  assert.equal(ex.competitors.length, 0);
  assert.ok(ex.problems.some((p) => p.startsWith('Сверка с конкурентами не выполнена')));

  const auth = fakeModel({ premises: Object.assign(new Error('нужен вход'), { code: 'auth' }) });
  await assert.rejects(() => analyze({ vision: VISION }, { ask: auth.ask }), /нужен вход/);
  await assert.rejects(() => analyze({ vision: '  ' }, { ask: auth.ask }), /Нет текста видения/);
});

test('разбор: без поиска и без файлов — предпосылки без данных, модель в сеть не ходит', async () => {
  const { ask, calls } = fakeModel();
  const ex = await analyze({ vision: VISION, mentionsMode: 'none', competitorsMode: 'none' }, { ask });
  assert.equal(ex.summary.mentions, 0);
  assert.equal(ex.competitors.length, 0);
  assert.ok(ex.premises.every((p) => p.status === 'nodata'));
  // Утверждения без данных: модель предлагает, как их проверить; в сеть не ходит.
  assert.deepEqual(calls.map((c) => c.kind), ['premises', 'checks']);
  assert.ok(calls.every((c) => !c.web));
  assert.equal(ex.meta.view, 'zones');
});

test('задания модели: предпосылка ничего не добавляет к видению, отметка — только ровно о ней', async () => {
  assert.match(PREMISE_RULE, /К видению ничего не добавляй/);
  assert.match(LABEL_RULE, /ровно о том, что утверждает предпосылка/);
  const { ask, calls } = fakeModel();
  await analyze({ vision: VISION, mentionsMode: 'search', competitorsMode: 'none' }, { ask });
  assert.ok(calls.find((c) => c.kind === 'premises').prompt.includes(PREMISE_RULE));
  assert.ok(calls.find((c) => c.kind === 'labels').prompt.includes(LABEL_RULE));
});

test('разметка готового примера: то же задание, порциями по пределу', async () => {
  const { ask, calls } = fakeModel();
  const mentions = Array.from({ length: LIMITS.batch + 3 }, (_, i) => ({ id: i + 1, text: `Упоминание номер ${i + 1} о подписке.` }));
  const seen = [];
  const { raw, model } = await askLabels([{ id: 'P1', text: 'Клиенту легко делиться подпиской.' }], mentions, { ask, onBatch: (done, all) => seen.push(`${done}/${all}`) });
  assert.equal(calls.length, 2);
  assert.deepEqual(seen, [`${LIMITS.batch}/${mentions.length}`, `${mentions.length}/${mentions.length}`]);
  assert.ok(calls.every((c) => c.kind === 'labels' && c.prompt.includes(LABEL_RULE)));
  assert.equal(raw.length, 10, 'ответ модели возвращается как есть: проверку делает сборка');
  assert.equal(model, 'test-model');
});

test('темы вне видения: порциями, уже найденные названия передаются дальше', async () => {
  assert.equal(STEPS.length, 7);
  const { ask, calls } = fakeModel();
  const mentions = Array.from({ length: LIMITS.batch + 1 }, (_, i) => ({ id: i + 1, text: `Упоминание номер ${i + 1}.` }));
  const example = { title: 'Кинозал', vision: VISION, premises: [{ id: 'P1', text: 'Клиенту легко делиться подпиской.' }] };
  const { raw } = await askOutside(example, mentions, { ask });
  assert.equal(calls.length, 2);
  assert.ok(!calls[0].prompt.includes('уже найденные'));
  assert.ok(calls[1].prompt.includes('«Код из смс при входе»'), 'во второй порции модель видит название из первой');
  assert.equal(raw.length, 2, 'ответ модели возвращается как есть: темы складывает и проверяет attachOutside');
});

test('конкурент: числа с разделителями разрядов и дословная фраза со страницы на её языке', async () => {
  const { offerOnPage, clean } = await import('../tools/make_competitors.mjs');
  const page = clean(`<p>${'Filler text. '.repeat(150)}</p><p>Your dot can run up to 4,000 tasks a month and works where you work.</p>`);
  assert.equal(offerOnPage({ offer: 'До 4000 задач в месяц', source: 'Your dot can run up to 4,000 tasks a month' }, page).ok, true);
  assert.equal(offerOnPage({ offer: 'До 5000 задач в месяц', source: 'Your dot can run up to 4,000 tasks a month' }, page).ok, false, 'числа нет на странице');
  assert.equal(offerOnPage({ offer: 'Агент работает там же, где вы', source: 'Your dot works everywhere you go all day long' }, page).ok, false, 'фразы нет на странице');
  assert.equal(offerOnPage({ offer: 'Агент работает там же, где вы', source: 'works where you work' }, page).ok, false, 'короткая фраза не в счёт, русские слова на английской странице не находятся');
});

test('конкурент: фраза со страницы находится при других кавычках, апострофах и сущностях', async () => {
  const { offerOnPage, clean } = await import('../tools/make_competitors.mjs');
  const page = clean(`<p>${'Filler text. '.repeat(150)}</p><p>Muse doesn&rsquo;t just answer “questions” — it actually does the work for you.</p>`);
  assert.equal(offerOnPage({ offer: 'Агент сам делает работу', source: 'Muse doesn\'t just answer "questions" - it actually does the work' }, page).ok, true);
});
