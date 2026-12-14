// Сводка по всем готовым разборам: где видение дальше всего от клиентов и какие темы вне видения
// повторяются у разных продуктов. Расстояние считает код по кольцам радара. Группы общих тем
// предлагает модель (трактовка); здесь проверяется, что каждая тема группы есть в разборе своего
// продукта, тема входит не больше чем в одну группу и в группе не меньше двух продуктов.

import { normText } from './text.js';

export const MIN_GROUP_PRODUCTS = 2;
export const MAX_GROUP_TITLE_WORDS = 6;

// Доля тем радара, которые надо поменять или добавить, среди всех тем радара.
export function distanceOf(zones = {}) {
  const all = (zones.keep ?? 0) + (zones.change ?? 0) + (zones.out ?? 0) + (zones.check ?? 0);
  const edits = (zones.change ?? 0) + (zones.out ?? 0);
  return { edits, all, share: all ? +(edits / all).toFixed(3) : 0 };
}

// themes — темы, которые видела модель: [{ n, id, theme }], n — номер в задании.
// current — темы готовых разборов сейчас: [{ id, product, theme, people }].
// raw — ответ модели: [{ title, members: [номера] }].
export function commonThemes(themes, current, raw) {
  const now = new Map(current.map((t) => [`${t.id}|${t.theme}`, t]));
  const byN = new Map(themes.map((t) => [t.n, t]));
  const used = new Set();
  const groups = [];
  const rejected = [];
  for (const g of raw ?? []) {
    const title = normText(g.title);
    const items = [];
    for (const n of new Set(g.members ?? [])) {
      const seen = byN.get(n);
      const t = seen && now.get(`${seen.id}|${seen.theme}`);
      if (!t || used.has(`${t.id}|${t.theme}`)) continue;
      items.push(t);
    }
    const products = new Set(items.map((t) => t.id)).size;
    if (!title || title.split(/\s+/).length > MAX_GROUP_TITLE_WORDS || products < MIN_GROUP_PRODUCTS) {
      rejected.push(title || '(без названия)');
      continue;
    }
    items.forEach((t) => used.add(`${t.id}|${t.theme}`));
    groups.push({ title, products, people: items.reduce((s, t) => s + t.people, 0), items: items.map(({ id, product, theme, people }) => ({ id, product, theme, people })) });
  }
  return { groups: groups.sort((a, b) => b.products - a.products || b.people - a.people), rejected };
}

export function portfolio(index, current, saved) {
  const products = index.map((e) => ({ id: e.id, title: e.title, zones: e.zones, ...distanceOf(e.zones) }))
    .sort((a, b) => b.share - a.share || b.edits - a.edits);
  const common = saved ? commonThemes(saved.themes ?? [], current, saved.groups ?? []) : { groups: [], rejected: [] };
  return { products, common: common.groups, rejected: common.rejected };
}
