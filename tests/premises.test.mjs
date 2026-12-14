import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { statusByMentions, premiseStatus, buildExample, recommend, exampleToText, attachHypotheses, attachOutside, attachThemeHypotheses, measure, wordsBeyondVision, MIN_MENTIONS } from '../app/js/premises.js';

test('Статус предпосылки: пороги', () => {
  assert.equal(MIN_MENTIONS, 3);
  assert.equal(statusByMentions(1, 1), 'nodata');
  assert.equal(statusByMentions(4, 2), 'confirmed');
  assert.equal(statusByMentions(2, 4), 'diverges');
  assert.equal(statusByMentions(3, 2), 'question');
  assert.equal(statusByMentions(3, 0), 'confirmed');
  assert.equal(statusByMentions(0, 3), 'diverges');
});

test('Статус — только по словам клиентов: предложение конкурента его не меняет', () => {
  assert.equal(premiseStatus({ confirms: 6, contradicts: 1, touched: true }), 'confirmed');
  assert.equal(premiseStatus({ confirms: 0, contradicts: 0, touched: true }), 'nodata');
  assert.equal(premiseStatus({ confirms: 0, contradicts: 5, touched: true }), 'diverges');
  assert.equal(premiseStatus({ confirms: 6, contradicts: 1 }), 'confirmed');
});

test('Меры для осей: баланс, охват, порог достаточности; границы статусов на ±1/3', () => {
  assert.deepEqual(measure(3, 1, 10), { total: 4, enough: true, balance: 0.5, reach: 0.4 });
  assert.deepEqual(measure(0, 0, 10), { total: 0, enough: false, balance: null, reach: 0 });
  assert.equal(measure(1, 1, 0).reach, 0);
  assert.equal(measure(50, 0, 10).reach, 1);
  for (const [c, x] of [[2, 1], [4, 2], [1, 2], [2, 4], [3, 2], [2, 3], [5, 0], [0, 5]]) {
    const b = measure(c, x, 100).balance;
    const byBalance = b >= 1 / 3 - 1e-9 ? 'confirmed' : b <= -1 / 3 + 1e-9 ? 'diverges' : 'question';
    assert.equal(statusByMentions(c, x), byBalance, `${c} за, ${x} против`);
  }
});

const vision = { id: 't', title: 'Тест', vision: 'Клиент открывает счёт в приложении. Ставка понятна заранее. Поддержка отвечает сразу.' };
const premises = [
  { id: 'P1', text: 'Счёт открывают в приложении', quote: 'открывает счёт в приложении' },
  { id: 'P2', text: 'Ставка понятна заранее', quote: 'Ставка понятна заранее' },
  { id: 'P3', text: 'Поддержка отвечает сразу', quote: 'Поддержка отвечает сразу' },
  { id: 'P4', text: 'Клиенты любят подписку', quote: 'клиенты оформляют подписку' },
];
const mentions = [
  { id: 1, text: 'Открыл счёт в приложении за минуту, удобно.', author: 'Анна', date: '2026-01-10', source: 'Форум', url: 'https://example.org/1' },
  { id: 2, text: 'Снова открыл счёт в приложении, всё быстро.', author: 'анна ', date: '2026-02-10', source: 'Форум', url: 'https://example.org/2' },
  { id: 3, text: 'Открывала счёт в приложении, без офиса.', author: 'Вера', date: '2026-03-10', source: 'Отзывы', url: 'https://example.org/3' },
  { id: 4, text: 'Счёт открыл в приложении, но ставку узнал только потом.', author: '', date: '2026-04-10', source: 'Отзывы', url: 'javascript:alert(1)' },
  { id: 5, text: 'Ставка оказалась не той, что обещали в рекламе.', author: 'Глеб', date: '2026-05-10', source: 'Отзывы', url: 'https://example.org/5' },
  { id: 6, text: 'Про ставку ничего не было понятно до открытия.', author: 'Дина', date: '2026-06-10', source: 'Отзывы', url: 'https://example.org/6' },
];
const labels = [
  { mention: 1, premise: 'P1', stance: 'confirms', quote: 'Открыл счёт в приложении' },
  { mention: 2, premise: 'P1', stance: 'confirms', quote: 'открыл счёт в приложении' },
  { mention: 3, premise: 'P1', stance: 'confirms', quote: 'Открывала счёт в приложении' },
  { mention: 4, premise: 'P1', stance: 'confirms', quote: 'Счёт открыл в приложении' },
  { mention: 4, premise: 'P2', stance: 'contradicts', quote: 'ставку узнал только потом' },
  { mention: 5, premise: 'P2', stance: 'contradicts', quote: 'Ставка оказалась не той' },
  { mention: 6, premise: 'P2', stance: 'contradicts', quote: 'ничего не было понятно до открытия' },
  { mention: 6, premise: 'P2', stance: 'contradicts', quote: 'клиент жалуется на ставку' },
  { mention: 99, premise: 'P1', stance: 'confirms', quote: 'несуществующее упоминание' },
];
const competitors = [
  { name: 'Банк Б', product: 'Счёт', url: 'https://example.org/b', offer: 'Отвечает в чате за минуту.', touches: [{ premise: 'P3', note: 'обещает ответ за минуту' }] },
  { name: 'Банк В', product: 'Счёт', url: '', offer: 'Без адреса', touches: [{ premise: 'P1', note: 'x' }] },
];

test('Сборка примера: дословность, счёт без повторов автора, конкуренты, рекомендации', () => {
  const ex = buildExample({ vision, premises, mentions, labels, competitors });
  assert.deepEqual(ex.premises.map((p) => p.id), ['P1', 'P2', 'P3']);
  assert.ok(ex.problems.some((p) => /подписку/.test(p)));
  assert.ok(ex.problems.some((p) => /не прошедших проверку.*: 2/.test(p)));
  assert.ok(ex.problems.some((p) => /Банк В/.test(p)));

  const [p1, p2, p3] = ex.premises;
  // Анна написала дважды — считается один раз; упоминание без автора считается как обычное.
  assert.equal(p1.confirms.length, 3);
  assert.equal(p1.confirms.find((e) => e.author === 'Анна').more, 1);
  assert.equal(p1.status, 'confirmed');
  assert.equal(p2.contradicts.length, 3);
  assert.equal(p2.status, 'diverges');
  assert.equal(p3.status, 'nodata');
  assert.equal(p3.competitors[0].name, 'Банк Б');
  assert.equal(p1.confirms.find((e) => e.mention === 4).url, '');

  for (const p of ex.premises) {
    for (const e of [...p.confirms, ...p.contradicts]) assert.ok(e.text.includes(e.quote));
  }
  assert.deepEqual(ex.recommendations.map((r) => r.type), ['revise', 'verify', 'keep']);
  assert.match(ex.recommendations[1].reason, /Банк Б — обещает ответ за минуту/);
  assert.deepEqual(ex.summary.counts, { confirmed: 1, question: 0, diverges: 1, nodata: 1 });
  assert.equal(ex.summary.mentions, 6);
  assert.equal(ex.summary.people, 5, 'Анна написала дважды, упоминание без автора — отдельный человек');
  assert.deepEqual([p1.kind, p1.critical], [null, null]);
  assert.match(exampleToText(ex), /ПЕРЕСМОТРЕТЬ В ВИДЕНИИ: Ставка понятна заранее/);
});

test('Сдвиг во времени: статус по ранней и поздней половине расходится', () => {
  const ms = [];
  const ls = [];
  for (let i = 1; i <= 6; i++) {
    ms.push({ id: i, text: `Отзыв ${i}: открыл счёт в приложении, всё хорошо.`, author: `А${i}`, date: `2026-0${i}-01`, source: 'С', url: '' });
    ls.push({ mention: i, premise: 'P1', stance: i <= 3 ? 'confirms' : 'contradicts', quote: 'открыл счёт в приложении' });
  }
  const ex = buildExample({ vision, premises: premises.slice(0, 1), mentions: ms, labels: ls });
  assert.deepEqual({ from: ex.premises[0].shift.from, to: ex.premises[0].shift.to }, { from: 'confirmed', to: 'diverges' });
  assert.match(recommend(ex.premises)[0].reason, /сместилась/);
});

test('Только видение: все предпосылки без данных, рекомендация — собрать данные', () => {
  const ex = buildExample({ vision, premises: premises.slice(0, 3), mentions: [], labels: [] });
  assert.ok(ex.premises.every((p) => p.status === 'nodata'));
  assert.ok(ex.recommendations.every((r) => r.action === 'Собрать данные'));
});

test('Гипотеза показывается только с проверенной опорой от двух людей и только у спорной предпосылки', () => {
  const ex = buildExample({ vision, premises, mentions, labels, competitors });
  const good = { premise: 'P2', text: 'Клиентам нужна ставка до открытия счёта', action: 'Показать ставку на первом экране', test: 'Опросить новых клиентов после открытия', basis: [5, 6, 99] };
  const out = attachHypotheses(ex, [
    good,
    { ...good, text: 'Вторая гипотеза по той же предпосылке не берётся' },
    { ...good, premise: 'P1' }, // предпосылка держится — гипотезы нет
    { ...good, premise: 'P2', basis: [1] }, // упоминание не отмечено по этой предпосылке
    { ...good, premise: 'P3', basis: [] }, // спорная из-за конкурента, но цитат в опоре нет
    { ...good, premise: 'P9' },
    { premise: 'P2', text: 'кратко', action: '', test: '', basis: [5, 6] },
  ]);
  assert.equal(out.hypotheses.length, 1);
  assert.deepEqual(out.hypotheses[0], { premise: 'P2', text: good.text, action: good.action, test: good.test, basis: [5, 6], people: 2 });
  assert.ok(out.problems.some((p) => /Гипотез без проверенной опоры или не по форме: 6/.test(p)));
  assert.match(exampleToText(out), /Гипотеза \(трактовка модели, опора — 2 человека\): Клиентам нужна ставка/);
  assert.match(exampleToText(out), /Что сделать: Показать ставку на первом экране/);

  // Один человек в опоре: гипотеза не проходит, если предпосылку не задевает конкурент.
  assert.equal(attachHypotheses(ex, [{ ...good, basis: [5] }]).hypotheses.length, 0);
  assert.deepEqual(attachHypotheses(ex, undefined).hypotheses, []);
  // Текст предпосылки вместо кода — та же предпосылка.
  assert.equal(attachHypotheses(ex, [{ ...good, premise: 'Ставка понятна заранее' }]).hypotheses[0].premise, 'P2');
});

// Ошибка от 08.12.2026: к «покупке недвижимости» из видения в предпосылке было дописано «квартиру, комнату»,
// и конкурент с домом «расходился» с тем, чего видение не говорит. Проверка слов закрывает этот класс ошибок.
const MORTGAGE = 'Ипотека - это целевой заем на покупку недвижимости, который предоставляет банк. Сумма кредита от 300 000 руб до 100 000 000 руб. Срок кредитования до 30 лет. В качестве обеспечения используется залог приобретаемого или иного объекта недвижимости, залог прав требования, а также поручительство физических лиц';

test('Слова не из видения: дописанное в предпосылке находится, пересказ — нет', () => {
  assert.deepEqual(wordsBeyondVision('Клиент берёт ипотеку, чтобы купить жильё — готовую квартиру, комнату или квартиру в строящемся доме.', MORTGAGE, 'Ипотека'), ['купить', 'жилье', 'квартиру', 'комнату', 'строящемся', 'доме']);
  assert.deepEqual(wordsBeyondVision('Клиент берёт ипотеку на покупку недвижимости.', MORTGAGE, 'Ипотека'), []);
  assert.deepEqual(wordsBeyondVision('Клиенту подходит сумма кредита от 300 000 до 100 000 000 руб.', MORTGAGE, 'Ипотека'), []);
  assert.deepEqual(wordsBeyondVision('Клиенту подходит срок кредита до 25 лет.', MORTGAGE, 'Ипотека'), ['25'], 'число, которого нет в видении');
  assert.deepEqual(wordsBeyondVision('Клиенту нужно смотреть условия', 'даем возможность посмотреть условия по продуктам'), [], 'приставка не делает слово новым');
  assert.deepEqual(wordsBeyondVision('Клиент оплачивает покупки в ОККО', 'Здесь смотрят кино и оплачивают покупки', 'ОККО'), [], 'название продукта разрешено');
});

test('Сборка примера: о словах не из видения сообщается в замечаниях', () => {
  const build = (text) => buildExample({ vision: { id: 'm', title: 'Ипотека', vision: MORTGAGE }, premises: [{ id: 'P1', text, quote: 'целевой заем на покупку недвижимости' }], mentions: [], labels: [] });
  assert.equal(build('Клиент берёт ипотеку на покупку недвижимости.').problems.length, 0);
  const bad = build('Клиент берёт ипотеку на покупку квартиры или комнаты.');
  assert.equal(bad.problems.length, 1);
  assert.match(bad.problems[0], /квартиры, комнаты/);
  assert.equal(bad.premises.length, 1, 'предпосылка остаётся, но помечена');
});

test('Гипотеза, которая спорит с тем, чего нет в видении, не показывается', () => {
  const mentions = [1, 2, 3].map((id) => ({ id, text: `Оформили ипотеку на строительство дома, отзыв ${id}.`, author: `Автор ${id}`, date: '2026-01-0' + id, source: 'Отзывы', url: 'https://example.org/' + id }));
  const ex = buildExample({
    vision: { id: 'm', title: 'Ипотека', vision: MORTGAGE },
    premises: [{ id: 'P1', text: 'Клиент берёт ипотеку на покупку недвижимости.', quote: 'целевой заем на покупку недвижимости' }],
    mentions,
    labels: mentions.map((m) => ({ mention: m.id, premise: 'P1', stance: 'contradicts', quote: 'Оформили ипотеку на строительство дома' })),
  });
  const h = (text) => ({ premise: 'P1', text, action: 'Добавить в видение строительство дома', test: 'Посчитать долю заявок на строительство', basis: [1, 2, 3] });
  const strawman = attachHypotheses(ex, [h('Клиенты берут ипотеку на строительство дома, а не на готовое жильё')]);
  assert.equal(strawman.hypotheses.length, 0);
  assert.match(strawman.problems.at(-1), /спорят с тем, чего нет/);
  assert.equal(attachHypotheses(ex, [h('Клиенты берут ипотеку на строительство дома, а не только на покупку недвижимости')]).hypotheses.length, 1);
  assert.equal(attachHypotheses(ex, [h('Клиенты берут ипотеку и на строительство дома')]).hypotheses.length, 1);
});

test('Готовые примеры: в предпосылках нет слов, которых нет в видении', () => {
  const dir = new URL('../app/demo/radar/', import.meta.url);
  let checked = 0;
  const bad = [];
  for (const f of readdirSync(dir).filter((x) => x !== 'index.json' && x !== 'portfolio.json')) {
    const ex = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
    for (const p of ex.premises) {
      const extra = wordsBeyondVision(p.text, ex.vision, ex.title);
      if (extra.length) bad.push(`${ex.id} ${p.id}: ${extra.join(', ')}`);
      checked++;
    }
  }
  assert.ok(checked >= 60, `проверено предпосылок: ${checked}`);
  assert.deepEqual(bad, []);
});

test('Темы вне видения: дословные цитаты минимум трёх людей, название не из слов видения', () => {
  const texts = ['Каждый год требуют страховку на квартиру, иначе штраф.', 'Не загрузил полис вовремя — начислили неустойку.', 'Страховку залога продлеваю ежегодно, это дорого.', 'Опять про страховку: штраф пришёл повторно.', 'Купил квартиру, всё прошло спокойно.'];
  const mentions = texts.map((text, i) => ({ id: i + 1, text, author: i === 3 ? 'Автор 1' : `Автор ${i + 1}`, date: `2026-01-0${i + 1}`, source: 'Отзывы', url: `https://example.org/${i + 1}` }));
  const ex = buildExample({ vision: { id: 'm', title: 'Ипотека', vision: MORTGAGE }, premises: [{ id: 'P1', text: 'Клиент берёт ипотеку на покупку недвижимости.', quote: 'целевой заем на покупку недвижимости' }], mentions, labels: [] });
  const raw = [
    { title: 'Страховка залога и штрафы', items: [{ mention: 1, quote: 'требуют страховку на квартиру' }, { mention: 2, quote: 'начислили неустойку' }] },
    // та же тема из другой порции упоминаний: складывается с первой; четвёртое упоминание — повтор автора первого
    { title: 'страховка залога и штрафы.', items: [{ mention: 3, quote: 'Страховку залога продлеваю ежегодно' }, { mention: 4, quote: 'штраф пришёл повторно' }, { mention: 2, quote: 'Не загрузил полис' }, { mention: 5, quote: 'этого текста в упоминании нет' }] },
    { title: 'Покупка недвижимости', items: [{ mention: 1, quote: 'требуют страховку на квартиру' }, { mention: 3, quote: 'Страховку залога продлеваю ежегодно' }, { mention: 5, quote: 'Купил квартиру' }] },
    { title: 'Досрочное погашение', items: [{ mention: 5, quote: 'всё прошло спокойно' }, { mention: 2, quote: 'Не загрузил полис вовремя' }] },
  ];
  const out = attachOutside(ex, raw, mentions);
  assert.equal(out.outside.length, 1);
  assert.equal(out.summary.outside, 1);
  const [theme] = out.outside;
  assert.equal(theme.title, 'Страховка залога и штрафы');
  assert.equal(theme.people, 3, 'четыре упоминания, но два — одного автора');
  assert.deepEqual(theme.items.map((e) => e.mention), [1, 2, 3]);
  assert.equal(theme.items[0].more, 1);
  assert.ok(theme.items.every((e) => e.text.includes(e.quote) && e.url));
  assert.ok(out.problems.some((p) => p.includes('меньше чем от 3 человек')), 'тема от двух людей не показана');
  assert.ok(out.problems.some((p) => p.includes('словами самого видения')), 'тема из слов видения — не вне видения');
  assert.match(exampleToText(out), /ВНЕ ВИДЕНИЯ[\s\S]*Страховка залога и штрафы — 3 человека/);
  assert.equal(attachOutside(ex, [], mentions).outside.length, 0);
  // Однокоренное слово видения («при наличии интернета») не делает тему «своей» для видения.
  const three = [1, 2, 3].map((id) => ({ mention: id, quote: mentions[id - 1].text.slice(0, 20) }));
  const cash = buildExample({ vision: { id: 'd', title: 'Вклады', vision: 'Открыть вклад можно при наличии интернета.' }, premises: [{ id: 'P1', text: 'Клиент может открыть вклад.', quote: 'Открыть вклад можно' }], mentions, labels: [] });
  assert.equal(attachOutside(cash, [{ title: 'Получение наличных со вклада', items: three }], mentions).outside.length, 1);
  assert.equal(attachOutside(cash, [{ title: 'Наличие интернета', items: three }], mentions).outside.length, 0);
});

test('Гипотеза по теме вне видения: только у показанной темы, по форме, одна на тему', () => {
  const ex = { outside: [{ title: 'Страховка залога и штрафы', people: 3, items: [] }], problems: [] };
  const h = (theme, text = 'Клиентов штрафуют за просроченный полис') => ({ theme, text, action: 'Напоминать о сроке полиса заранее', test: 'Сравнить число штрафов до и после' });
  const out = attachThemeHypotheses(ex, [h('страховка залога и штрафы.'), h('Страховка залога и штрафы', 'Вторая гипотеза по той же теме'), h('Темы такой нет'), h('Страховка залога и штрафы', 'коротко')]);
  assert.equal(out.outside[0].hypothesis.action, 'Напоминать о сроке полиса заранее');
  assert.match(out.problems.at(-1), /Гипотез по темам вне видения.*: 3/);
  assert.equal(attachThemeHypotheses(ex, []).outside[0].hypothesis, null);
  assert.match(exampleToText({ title: 'Т', vision: 'В', recommendations: [], premises: [], ...out }), /Что сделать: Напоминать о сроке полиса заранее/);
});

test('Слова сверх видения: одно слово в разных формах — не лишнее, добавленное по смыслу — лишнее', () => {
  const same = [
    ['Клиент сможет и захочет пройти отборочные этапы', 'успешно прошедшим отборочные этапы'],
    ['Клиент готов заменить бумажные расчёты картой', 'карта служит инструментом замещения бумажных расчетов'],
    ['Клиент считает выгодным выбрать вклад', 'богатый выбор вкладов'],
    ['Клиент сможет и захочет оплачивать товары этой картой', 'карта для оплаты товаров'],
    ['Клиенту нужно снизить ставку', 'снижение ставки'],
    ['Клиент считает этот сервис лучшим, он будет им пользоваться', 'Лучший сервис'],
    ['Клиенту нужно, чтобы нейросеть писала код', 'нейросеть пишет код'],
    ['Клиенту нужно писать код', 'модель, которая пишет код'],
    ['Клиенту нужно, чтобы нейросеть рисовала картинки', 'нейросеть рисует картинки'],
    ['Клиенту нужно рисовать картинки', 'модель рисует картинки'],
    ['Клиент сможет и захочет использовать карту', 'клиент использует карту'],
    ['Клиенту нужно описать задачу', 'клиент опишет задачу'],
  ];
  for (const [premise, vision] of same) assert.deepEqual(wordsBeyondVision(premise, vision), [], premise);
  const added = [
    ['Клиент будет чаще пользоваться безналичными платежами', 'развития безналичных платежей', ['чаще']],
    ['Клиент может привлечь поручительство физических лиц', 'поручительство физических лиц', ['привлечь']],
    ['Клиент ценит экономию личного времени', 'Мы экономим личное время клиентов', ['ценит']],
    ['Клиенту удобно создавать профили', 'можно создать пять профилей', ['удобно']],
    ['Клиент получает доход', 'клиент может пройти этапы', ['доход']], // приставка другая — слово другое
    ['Клиенту нужно место', 'заменить расчеты', ['место']],
    ['Клиенту нужно подписать договор', 'клиент пишет заявление', ['подписать', 'договор']], // приставка другая — слово другое
    ['Клиенту нужна рисовая каша', 'модель рисует картинки', ['рисовая', 'каша']],
    ['Клиенту нужна основа', 'клиент пишет код', ['основа']],
  ];
  for (const [premise, vision, extra] of added) assert.deepEqual(wordsBeyondVision(premise, vision), extra, premise);
});

test('Слова сверх видения: строгий режим для названий тем чередований не склеивает', () => {
  assert.deepEqual(wordsBeyondVision('Снятие наличных', 'при наличии карты', '', { strict: true }), ['снятие', 'наличных']);
  assert.deepEqual(wordsBeyondVision('Замещение', 'заменить расчеты', '', { strict: true }), ['замещение']);
});
