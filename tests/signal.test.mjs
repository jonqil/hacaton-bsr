import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dynamicsOf, editsOrder, platformsOf, premiseThen, themeImportance, themeThen } from '../app/js/signal.js';
import { commonThemes, distanceOf } from '../app/js/portfolio.js';

const m = (n, author, date, url = 'https://www.banki.ru/r/1') => ({ mention: n, author, date, url, quote: 'q', text: 'q' });

test('Площадка — домен ссылки: разные написания Банки.ру — одна площадка', () => {
  const list = [m(1, 'a', '2026-01-01', 'https://www.banki.ru/r/1'), m(2, 'b', '2026-01-01', 'https://banki.ru/r/2'), m(3, 'c', '2026-01-01', 'https://otzovik.com/x')];
  assert.equal(platformsOf(list), 2);
});

test('Динамика: сравнение есть, только если и до среза, и после писали не меньше 10 человек', () => {
  const old = Array.from({ length: 10 }, (_, i) => m(i + 1, `o${i}`, '2026-01-10'));
  const fresh = Array.from({ length: 10 }, (_, i) => m(i + 20, `n${i}`, '2026-11-10'));
  const ex = (confirms, contradicts = []) => ({ meta: { at: '2026-12-09T10:00:00Z' }, premises: [{ id: 'P1', status: 'confirmed', confirms, contradicts }], outside: [] });
  assert.equal(dynamicsOf(ex([...old, ...fresh])).ok, true);
  assert.equal(dynamicsOf(ex(fresh)).reason, 'fewold');
  assert.equal(dynamicsOf(ex(old)).reason, 'fewnew');
  assert.equal(dynamicsOf({ meta: {}, premises: [], outside: [] }).reason, 'nodates');
  // Один автор с несколькими отзывами — один человек.
  const same = Array.from({ length: 12 }, (_, i) => m(i + 1, 'один', '2026-01-10'));
  assert.equal(dynamicsOf(ex([...same, ...fresh])).before, 1);
});

test('Полгода назад: статус по отзывам до среза тем же правилом, тема — по числу людей', () => {
  const cut = Date.parse('2026-06-09T00:00:00Z');
  const p = { confirms: [m(1, 'a', '2026-01-01'), m(2, 'b', '2026-02-01'), m(3, 'c', '2026-11-01')], contradicts: [m(4, 'd', '2026-01-05'), m(5, 'e', '2026-11-02'), m(6, 'f', '2026-11-03'), m(7, 'g', '2026-11-04')] };
  assert.equal(premiseThen(p, cut), 'confirmed'); // до среза: за 2, против 1 — подтверждающих вдвое больше
  assert.equal(p.confirms.length + p.contradicts.length, 7); // сейчас: за 3, против 4 — под вопросом
  assert.equal(premiseThen({ confirms: [m(1, 'a', '2026-11-01')], contradicts: [] }, cut), 'nodata');
  assert.deepEqual(themeThen({ items: [m(1, 'a', '2026-01-01'), m(2, 'b', '2026-02-01'), m(3, 'c', '2026-11-01')] }, cut), { people: 2, shown: false });
});

test('Порядок правок: важность, затем «оспаривают» раньше темы вне видения и «разделились», затем число людей', () => {
  const ex = {
    summary: { people: 100 },
    premises: [
      { id: 'P1', status: 'question', critical: 3, confirms: [m(1, 'a')], contradicts: [m(2, 'b')] },
      { id: 'P2', status: 'diverges', critical: 3, confirms: [], contradicts: [m(3, 'c')] },
      { id: 'P3', status: 'diverges', critical: 1, confirms: [], contradicts: [m(4, 'd')] },
      { id: 'P4', status: 'confirmed', critical: 3, confirms: [m(5, 'e')], contradicts: [] },
    ],
    outside: [{ title: 'Т1', people: 12, items: [] }, { title: 'Т2', people: 6, items: [] }, { title: 'Т3', people: 3, items: [] }],
  };
  assert.deepEqual(editsOrder(ex).map((o) => o.key), ['p:P2', 'out:0', 'p:P1', 'out:1', 'p:P3', 'out:2']);
  assert.deepEqual([themeImportance(10, 100), themeImportance(5, 100), themeImportance(4, 100)], [3, 2, 1]);
});

test('Сводка: доля тем радара, которые надо поменять или добавить', () => {
  assert.deepEqual(distanceOf({ keep: 2, change: 2, out: 6, check: 1 }), { edits: 8, all: 11, share: 0.727 });
  assert.deepEqual(distanceOf({}), { edits: 0, all: 0, share: 0 });
});

test('Общие темы: группа остаётся, только если в ней темы минимум двух продуктов и каждая есть в разборе', () => {
  const themes = [{ n: 1, id: 'a', theme: 'Блокировки' }, { n: 2, id: 'b', theme: 'Блокировка карт' }, { n: 3, id: 'a', theme: 'Кешбэк' }, { n: 4, id: 'c', theme: 'Удалённая тема' }];
  const current = [{ id: 'a', product: 'А', theme: 'Блокировки', people: 5 }, { id: 'b', product: 'Б', theme: 'Блокировка карт', people: 7 }, { id: 'a', product: 'А', theme: 'Кешбэк', people: 3 }];
  const out = commonThemes(themes, current, [
    { title: 'Блокировки счетов', members: [1, 2] },
    { title: 'Повтор той же темы', members: [2, 3] }, // тема 2 уже в группе — остаётся один продукт
    { title: 'Нет в разборе', members: [3, 4] }, // тема 4 исчезла из разборов
  ]);
  assert.deepEqual(out.groups.map((g) => [g.title, g.products, g.people]), [['Блокировки счетов', 2, 12]]);
  assert.deepEqual(out.rejected, ['Повтор той же темы', 'Нет в разборе']);
});

test('Сводка готовых примеров: каждая тема общей группы есть в разборе своего продукта', () => {
  const dir = new URL('../app/demo/radar/', import.meta.url);
  const pf = JSON.parse(readFileSync(new URL('portfolio.json', dir), 'utf8'));
  assert.ok(pf.products.length >= 15);
  for (const g of pf.common) {
    assert.ok(new Set(g.items.map((t) => t.id)).size >= 2, g.title);
    for (const t of g.items) {
      const ex = JSON.parse(readFileSync(new URL(`${t.id}.json`, dir), 'utf8'));
      const theme = ex.outside.find((o) => o.title === t.theme);
      assert.ok(theme, `${g.title}: ${t.theme}`);
      assert.equal(theme.people, t.people);
    }
  }
});
