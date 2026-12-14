// Раскладка радара с кольцами: проверяется расчёт, без браузера.

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { attachChecks, attachThemeCompetitors, attachThemeTone, zoneOf } from '../app/js/premises.js';
import { ZONE_R, layoutZones, moodOf, sizeOfPeople, zoneCounts, zoneItems } from '../app/js/zones.js';

const C = { x: 500, y: 320 };
const dir = new URL('../app/demo/radar/', import.meta.url);
const examples = readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'index.json' && f !== 'portfolio.json').map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')));

test('Кольцо темы: в видении — подтверждённое и непроверенное, спорное — «надо поменять»', () => {
  assert.deepEqual(['confirmed', 'nodata', 'question', 'diverges'].map(zoneOf), ['in', 'in', 'change', 'change']);
});

test('Размер точки растёт с числом людей и ограничен', () => {
  assert.equal(sizeOfPeople(0, 100), 9);
  assert.ok(sizeOfPeople(5, 100) < sizeOfPeople(20, 100));
  assert.equal(sizeOfPeople(90, 100), 24);
});

test('Раскладка: на всех готовых примерах точки стоят в своих кольцах и не накладываются', () => {
  assert.ok(examples.length >= 15);
  for (const ex of examples) {
    const at = [...layoutZones(ex, C).values()];
    assert.equal(at.length, ex.premises.length + (ex.outside ?? []).length, ex.id);
    const inner = { in: 0, change: ZONE_R.in, out: ZONE_R.change };
    for (const p of at) {
      const d = Math.hypot(p.x - C.x, p.y - C.y);
      assert.ok(d - p.r >= inner[p.zone] && d + p.r <= ZONE_R[p.zone], `${ex.id} ${p.key}: точка выходит из кольца «${p.zone}»`);
    }
    for (let i = 0; i < at.length; i += 1) {
      for (let j = i + 1; j < at.length; j += 1) {
        const gap = Math.hypot(at[i].x - at[j].x, at[i].y - at[j].y) - at[i].r - at[j].r;
        assert.ok(gap >= 6, `${ex.id}: ${at[i].key} и ${at[j].key} ближе 6 px (${gap.toFixed(1)})`);
      }
    }
  }
});

test('Раскладка при сборке: все предпосылки можно поставить в центр, темы — скрыть', () => {
  const ex = examples.find((e) => e.id === 'debitcards');
  const zones = new Map(zoneItems(ex).map((it) => [it.key, it.kind === 'premise' ? 'in' : 'hidden']));
  const at = [...layoutZones(ex, C, zones).values()];
  assert.equal(at.length, ex.premises.length);
  assert.ok(at.every((p) => p.zone === 'in' && Math.hypot(p.x - C.x, p.y - C.y) + p.r <= ZONE_R.in));
});

test('Счёт по группам сходится с числом тем', () => {
  for (const ex of examples) {
    const c = zoneCounts(ex);
    assert.equal(c.change + c.check + c.keep, ex.premises.length, ex.id);
    assert.equal(c.out, (ex.outside ?? []).length, ex.id);
  }
});

test('Тема у конкурента: только с дословной опорой в его предложении', () => {
  const ex = { competitors: [{ name: 'Банк А', product: 'Карта', url: 'https://example.org/a', offer: 'Кешбэк до 5% и бесплатное обслуживание.' }], outside: [{ title: 'Бонусы и кешбэк', people: 3, items: [] }], problems: [] };
  const out = attachThemeCompetitors(ex, [
    { theme: 'бонусы и кешбэк.', competitor: 1, quote: 'Кешбэк до 5%' },
    { theme: 'Бонусы и кешбэк', competitor: 1, quote: 'Кешбэк до 5%' },
    { theme: 'Бонусы и кешбэк', competitor: 1, quote: 'кэшбэк до 10% на всё' },
    { theme: 'Бонусы и кешбэк', competitor: 2, quote: 'Кешбэк до 5%' },
  ]);
  assert.equal(out.outside[0].competitors.length, 1);
  assert.equal(out.outside[0].competitors[0].quote, 'Кешбэк до 5%');
  assert.match(out.problems.at(-1), /без дословной опоры.*: 3/);
});

test('Способ проверки: только у предпосылки без данных, один на предпосылку', () => {
  const ex = { premises: [{ id: 'P1', status: 'nodata' }, { id: 'P2', status: 'confirmed' }], problems: [] };
  const out = attachChecks(ex, [
    { premise: 'P1', how: 'Опросить держателей карт о снятии наличных', ask: 'Как часто вы снимаете наличные?' },
    { premise: 'P1', how: 'Второй способ для той же предпосылки', ask: '' },
    { premise: 'P2', how: 'Способ для подтверждённой предпосылки', ask: '' },
  ]);
  assert.equal(out.premises[0].check.how, 'Опросить держателей карт о снятии наличных');
  assert.equal(out.premises[1].check, null);
  assert.match(out.problems.at(-1), /Способов проверки.*: 2/);
});

test('Сторона радара — конкуренты: темы, которые у них есть, стоят справа, остальные слева', () => {
  for (const ex of examples.filter((e) => e.competitors.length)) {
    for (const p of layoutZones(ex, C).values()) {
      if (p.rivals > 0) assert.ok(p.x - p.r >= C.x, `${ex.id} ${p.key}: тема с конкурентами не справа`);
      else assert.ok(p.x + p.r <= C.x, `${ex.id} ${p.key}: тема без конкурентов не слева`);
    }
  }
});

test('Высота на радаре — тон клиентов: где явно жалуются — ниже центра, где явно хвалят — выше', () => {
  assert.equal(moodOf(0, 0), null);
  assert.equal(moodOf(3, 1), 0.75);
  let checked = 0;
  for (const ex of examples) {
    for (const p of layoutZones(ex, C).values()) {
      if (p.mood === null) continue;
      checked += 1;
      if (p.mood >= 0.75) assert.ok(p.y > C.y, `${ex.id} ${p.key}: жалуются (${p.mood}), а точка не ниже центра`);
      if (p.mood <= 0.25) assert.ok(p.y < C.y, `${ex.id} ${p.key}: хвалят (${p.mood}), а точка не выше центра`);
    }
  }
  assert.ok(checked > 30);
});

test('Тон темы: отметка принимается только к показанной цитате и один раз, счёт — жалобы и похвалы', () => {
  const item = (n) => ({ mention: n, author: `а${n}`, quote: `цитата ${n}`, text: `цитата ${n}` });
  const ex = { problems: [], outside: [{ title: 'Тема', people: 3, items: [item(1), item(2), item(3)] }] };
  const out = attachThemeTone(ex, [
    { theme: 1, quote: 1, tone: 'complaint' }, { theme: 1, quote: 2, tone: 'praise' }, { theme: 1, quote: 3, tone: 'neutral' },
    { theme: 1, quote: 1, tone: 'praise' }, { theme: 2, quote: 1, tone: 'complaint' }, { theme: 1, quote: 9, tone: 'complaint' }, { theme: 1, quote: 2, tone: 'злится' },
  ]);
  assert.deepEqual(out.outside[0].tone, { complaints: 1, praises: 1 });
  assert.match(out.problems[0], /: 4\./);
  assert.equal(attachThemeTone(ex, []).outside[0].tone, null);
});

test('Точки не закрывают подписи колец наверху', () => {
  const off = { in: 34, change: 25, out: 23 }; // как в zonesLayer
  const half = { in: 52, change: 54, out: 50 };
  for (const ex of examples) {
    for (const p of layoutZones(ex, C).values()) {
      for (const z of Object.keys(off)) {
        const ly = C.y - ZONE_R[z] + off[z];
        // расстояние от центра точки до прямоугольника подписи меньше радиуса — точка её закрывает
        const dx = Math.max(C.x - half[z] - p.x, 0, p.x - (C.x + half[z]));
        const dy = Math.max(ly - 12 - p.y, 0, p.y - (ly + 4));
        const hit = Math.hypot(dx, dy) < p.r;
        assert.ok(!hit, `${ex.id} ${p.key}: точка закрывает подпись кольца «${z}»`);
      }
    }
  }
});

test('Полоски на плитках главной: счёт в индексе совпадает с радаром каждого примера', () => {
  const index = JSON.parse(readFileSync(new URL('index.json', dir), 'utf8'));
  assert.equal(index.length, examples.length);
  for (const e of index) {
    const ex = examples.find((x) => x.id === e.id);
    assert.deepEqual(e.zones, zoneCounts(ex), e.id);
    assert.equal(e.zones.keep + e.zones.change + e.zones.check, ex.premises.length, `${e.id}: предпосылки`);
    assert.equal(e.zones.out, (ex.outside ?? []).length, `${e.id}: темы вне видения`);
  }
});

test('Целевое видение: исходный текст и короткие вставки; входят все изменённые и новые предпосылки', async () => {
  const { attachTargetVision, targetRejections, betterTarget, exampleToText } = await import('../app/js/premises.js');
  const mark = (author) => ({ mention: 1, author, quote: 'цитата клиента' });
  const ex = {
    title: 'Карта', problems: [], competitors: [], recommendations: [], meta: {}, summary: { mentions: 0, people: 0, sources: {} },
    vision: 'Карту удобно оформить в разных каналах. Карта служит для оплаты покупок. Предоставлять клиентам сервисы по обслуживанию карты.',
    premises: [
      { id: 'P1', status: 'diverges', quote: 'удобно оформить в разных каналах', text: 'Клиент сможет и захочет оформить карту в разных каналах', confirms: [], contradicts: [mark('Анна'), mark('Борис'), mark('Вера')], competitors: [] },
      { id: 'P2', status: 'confirmed', quote: 'служит для оплаты покупок', text: 'Клиенту нужно оплачивать покупки картой', confirms: [], contradicts: [], competitors: [] },
    ],
    hypotheses: [
      { premise: 'P1', text: 'Клиенты бросают оформление из-за срывов доставки', action: 'Доставлять карту в обещанный срок' },
      { premise: 'P2', text: 'Гипотеза у подтверждённого', action: 'Не трогать' },
    ],
    outside: [
      { title: 'Начисление кэшбэка', people: 5, items: [mark('Глеб'), mark('Дина'), mark('Ева')], hypothesis: { text: 'Клиенты не получают кэшбэк в срок', action: 'Начислять обещанный кэшбэк за покупки' } },
      { title: 'Срыв доставки', people: 3, items: [mark('Анна'), mark('Борис'), mark('Жанна')], hypothesis: { text: 'Карту не привозят в срок', action: 'Доставлять карту в срок' } },
      { title: 'Без гипотезы', people: 9, items: [] },
    ],
  };
  const change = { kind: 'change', premise: 'P1', theme: 0, anchor: 'в разных каналах', text: 'и в обещанный срок', claim: 'Клиент сможет и захочет оформить карту в разных каналах и в обещанный срок' };
  const merge = { kind: 'merge', premise: 'P1', theme: 2, anchor: '', text: '', claim: 'Клиенту нужно получить карту в срок' };
  const add = { kind: 'add', premise: '', theme: 1, anchor: 'для оплаты покупок', text: ', за которые начисляется обещанный кэшбэк', claim: 'Клиенту нужно получать обещанный кэшбэк за покупки' };
  const link = { kind: 'link', premise: '', theme: 0, anchor: 'Предоставлять клиентам', text: 'Продукт предоставляет клиентам', claim: '' };
  const raw = [change, merge, add, link];

  const out = attachTargetVision(ex, raw);
  const shown = out.target.pieces.map((x) => `${x.lead ?? ''}${x.text}${x.trail ?? ''}`).join('');
  assert.equal(shown, 'Карту удобно оформить в разных каналах и в обещанный срок. Карта служит для оплаты покупок, за которые начисляется обещанный кэшбэк. Продукт предоставляет клиентам сервисы по обслуживанию карты.');
  // Без вставок и связок — дословно исходное видение.
  assert.equal(out.target.pieces.map((x) => (x.kind === 'keep' ? x.text : x.kind === 'link' ? x.was : '')).join(''), ex.vision);
  assert.deepEqual(out.target.sentences.map((x) => [x.kind, x.point]), [['change', 'p:P1'], ['add', 'out:0']]);
  assert.deepEqual(out.target.merged.map((x) => [x.point, x.into]), [['out:1', 'p:P1']], 'тема тех же людей слита с правкой предпосылки');
  assert.equal(out.target.sentences[0].claim, 'Клиент сможет и захочет оформить карту в разных каналах и в обещанный срок', 'изменённая предпосылка — прежняя формулировка и вставка');
  assert.deepEqual(out.target.missing, [], 'все изменённые и новые предпосылки вошли; тема без гипотезы не требуется');
  assert.match(exampleToText(out), /в разных каналах \[и в обещанный срок\]\. Карта служит для оплаты покупок, \[за которые начисляется обещанный кэшбэк\]\. Продукт предоставляет/);

  const why = (r) => targetRejections(ex, [change, r]).filter((x) => x.edit === r).map((x) => x.why).join(' ');
  assert.match(why({ ...change, premise: 'P2', anchor: 'для оплаты покупок' }), /не правится/, 'подтверждённая предпосылка не меняется');
  assert.match(why({ ...change }), /вторая вставка/, 'одна вставка на предпосылку');
  assert.match(targetRejections(ex, [{ ...change, anchor: 'для оплаты покупок' }])[0].why, /не в предложении с опорной частью/);
  assert.match(why({ ...add, anchor: 'такого фрагмента нет' }), /такого фрагмента в видении нет/);
  assert.match(why({ ...add, anchor: 'для оплат' }), /такого фрагмента в видении нет/, 'фрагмент не обрывает слово');
  assert.match(why({ ...add, text: 'и начислять обещанный кэшбэк за покупки, покупки, покупки, покупки, покупки, покупки картой' }), /длиннее 10 слов/);
  assert.match(why({ ...add, text: 'и страховку путешественника бесплатно навсегда' }), /слова, которых нет ни в видении, ни в гипотезе/);
  assert.match(why({ ...add, theme: 3 }), /нет гипотезы/);
  assert.match(why({ ...add, text: ', кэшбэк начисляется и в обещанный срок' }), /повторяет оборот/);
  assert.match(why({ ...merge, theme: 1 }), /о разном/, 'слияние — только при общих людях в цитатах');
  assert.match(targetRejections(ex, [merge])[0].why, /вставка по этой предпосылке не принята/);
  assert.match(why({ ...link, text: 'Банк бесплатно предоставляет клиентам' }), /смысловые слова/);
  assert.match(why({ ...link, text: 'Продукт клиентам' }), /убирает или переставляет/);

  // Не вошедшее перечисляется — для второго захода модели.
  assert.deepEqual(attachTargetVision(ex, [link]).target.missing.map((m) => m.point), ['p:P1', 'out:0', 'out:1']);
  assert.equal(targetRejections(ex, [change]).filter((x) => /обязательна/.test(x.why)).length, 2);
  assert.deepEqual(betterTarget(ex, [change], raw), raw, 'берётся заход, где вошло больше предпосылок');
  assert.deepEqual(betterTarget(ex, [change, add], [add, change]), [add, change], 'при равенстве — более поздний');

  // Тема без места в тексте — отдельным предложением в конец.
  const tail = attachTargetVision(ex, [change, { ...add, anchor: '', text: 'за покупки начисляется обещанный кэшбэк' }]);
  const shownTail = (t) => t.target.pieces.filter((x) => x.kind === 'add').map((x) => `${x.lead}${x.text}${x.trail ?? ''}`).join('');
  assert.equal(shownTail(tail), ' За покупки начисляется обещанный кэшбэк.');

  // Несколько тем без места — одно связное предложение: первая начинает его, следующие продолжают со строчной.
  const many = { ...ex, outside: [ex.outside[0], { ...ex.outside[0], title: 'Кэшбэк за покупки' }, { ...ex.outside[0], title: 'Обещанный кэшбэк' }, { ...ex.outside[0], title: 'Срок кэшбэка' }] };
  const t = (theme, text) => ({ kind: 'add', premise: '', theme, anchor: '', text, claim: 'Клиенту нужно получать обещанный кэшбэк' });
  const joined = attachTargetVision(many, [change, t(1, 'Клиент получает кэшбэк'), t(2, ', кэшбэк за покупки'), t(3, 'и обещанный кэшбэк картой')]);
  assert.equal(shownTail(joined), ' Клиент получает кэшбэк, кэшбэк за покупки и обещанный кэшбэк картой.');
  const split = targetRejections(many, [change, t(1, 'Клиент получает кэшбэк'), t(2, 'Кэшбэк начисляется за покупки'), t(3, 'Обещанный кэшбэк начисляется картой'), t(4, 'и в срок')]);
  assert.ok(split.some((x) => /отдельных предложений в конце больше 2/.test(x.why)), 'три отдельных предложения в конце не проходят');

  // Вставка, начатая с точки, открывает новое предложение хвоста; точка сокращения остаётся при слове.
  const dotted = attachTargetVision(many, [change, t(1, 'Клиент получает кэшбэк'), t(2, '. Кэшбэк начисляется за покупки'), t(3, 'и картой')]);
  assert.equal(shownTail(dotted), ' Клиент получает кэшбэк. Кэшбэк начисляется за покупки и картой.');
  const abbr = { ...ex, vision: 'Карту удобно оформить в разных каналах и т.д., а также в офисе. Карта служит для оплаты покупок.' };
  const ab = attachTargetVision(abbr, [{ ...change, anchor: 'в разных каналах и т.д.', text: ', в обещанный срок,' }]);
  assert.equal(ab.target.pieces.map((x) => `${x.lead ?? ''}${x.text}${x.trail ?? ''}`).join(''), 'Карту удобно оформить в разных каналах и т.д., в обещанный срок, а также в офисе. Карта служит для оплаты покупок.');

  // Склеенные предложения исходного текста: вставка на месте склейки закрывает предложение.
  const glue = { ...ex, vision: 'Карту удобно оформить в разных каналахКарта служит для оплаты покупок.' };
  const g = attachTargetVision(glue, [change]);
  assert.equal(g.target.pieces.map((x) => `${x.lead ?? ''}${x.text}${x.trail ?? ''}`).join(''), 'Карту удобно оформить в разных каналах и в обещанный срок. Карта служит для оплаты покупок.');
});
