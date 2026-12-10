// Сведение проверенной разметки в счётчики. Считаются люди, а не отзывы:
// несколько отзывов одного автора дают одного человека.

import { authorKey } from '../../app/js/text.js';
import { normDate } from '../../app/js/tables.js';
import { STANCES } from '../../app/js/labels.js';

const byDate = (a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.reviewId - b.reviewId;

function emptyGroup() {
  return { byPerson: new Map(), anon: [] };
}

function stanceGroups(create) {
  return Object.fromEntries(STANCES.map((stance) => [stance, create()]));
}

function addItem(group, item) {
  if (!item.key) { group.anon.push(item); return; }
  if (!group.byPerson.has(item.key)) group.byPerson.set(item.key, { key: item.key, author: item.author, items: [] });
  group.byPerson.get(item.key).items.push(item);
}

function finish(group) {
  const persons = [...group.byPerson.values()]
    .map((p) => ({ ...p, items: [...p.items].sort(byDate) }))
    .sort((a, b) => b.items.length - a.items.length || a.author.localeCompare(b.author, 'ru'));
  const anon = [...group.anon].sort(byDate);
  return {
    people: persons.length,
    reviews: persons.reduce((s, p) => s + p.items.length, 0) + anon.length,
    anonReviews: anon.length,
    persons,
    anon,
  };
}

export function countPeople(reviews) {
  const map = new Map();
  let anonymous = 0;
  for (const r of reviews) {
    const key = authorKey(r.author);
    if (!key) { anonymous++; continue; }
    if (!map.has(key)) map.set(key, { key, author: r.author, count: 0 });
    map.get(key).count++;
  }
  const repeats = [...map.values()].filter((p) => p.count > 1).sort((a, b) => b.count - a.count || a.author.localeCompare(b.author, 'ru'));
  return { unique: map.size, anonymous, reviews: reviews.length, repeats };
}

export function aggregate({ reviews, labels, vision = { assumptions: [] }, question = {}, minPeople = 5 }) {
  const byId = new Map(reviews.map((r) => [r.id, r]));
  const raw = stanceGroups(emptyGroup);
  const asm = new Map((vision.assumptions ?? []).map((a) => [a.id, { id: a.id, text: a.text, confirms: emptyGroup(), contradicts: emptyGroup() }]));
  const stepMap = new Map();
  const months = new Map();

  for (const l of labels) {
    const r = byId.get(l.id);
    if (!r) continue;
    const item = { reviewId: r.id, row: r.row, author: r.author, key: authorKey(r.author), date: r.date, url: r.url ?? '', quote: l.quote, step: l.step, stance: l.stance };
    if (l.relevant) {
      addItem(raw[l.stance], item);
      if (l.step) {
        if (!stepMap.has(l.step)) stepMap.set(l.step, stanceGroups(emptyGroup));
        addItem(stepMap.get(l.step)[l.stance], item);
      }
      if (r.date && item.key) {
        const month = r.date.slice(0, 7);
        if (!months.has(month)) months.set(month, stanceGroups(() => new Set()));
        months.get(month)[l.stance].add(item.key);
      }
    }
    for (const a of l.assumptions ?? []) {
      if (asm.has(a.id)) addItem(asm.get(a.id)[a.stance], { ...item, quote: a.quote });
    }
  }

  // Человек, который высказался и «за», и «против», не входит ни в одну из групп.
  const mixed = emptyGroup();
  for (const key of [...raw.for.byPerson.keys()]) {
    if (!raw.against.byPerson.has(key)) continue;
    const a = raw.for.byPerson.get(key);
    const b = raw.against.byPerson.get(key);
    mixed.byPerson.set(key, { key, author: a.author, items: [...a.items, ...b.items] });
    raw.for.byPerson.delete(key);
    raw.against.byPerson.delete(key);
  }

  const stance = {
    for: finish(raw.for),
    against: finish(raw.against),
    conditional_against: finish(raw.conditional_against),
    other_cause: finish(raw.other_cause),
    mixed: finish(mixed),
  };

  const relevantKeys = new Set();
  for (const g of Object.values(stance)) for (const p of g.persons) relevantKeys.add(p.key);
  const relevantPeople = relevantKeys.size;
  const counterexamplePeople = new Set(
    [stance.against, stance.conditional_against, stance.other_cause, stance.mixed].flatMap((g) => g.persons.map((p) => p.key)),
  ).size;

  const top = stance.for.persons[0];
  const loudest = top && top.items.length > 1
    ? { author: top.author, key: top.key, reviews: top.items.length, ofReviews: stance.for.reviews, share: top.items.length / stance.for.reviews, items: top.items }
    : null;

  let timeline = null;
  const moveDate = normDate(question.moveDate);
  if (moveDate) {
    const window = (includes) => {
      const dates = reviews.map((r) => r.date).filter((d) => d && includes(d)).sort();
      const persons = stance.for.persons
        .map((p) => ({ ...p, items: p.items.filter((i) => i.date && includes(i.date)) }))
        .filter((p) => p.items.length);
      return { count: dates.length, first: dates[0], last: dates.at(-1), persons };
    };
    const prior = window((d) => d < moveDate);
    const later = window((d) => d >= moveDate);
    timeline = { prior, later, before: prior.persons.length, after: later.persons.length };
  }

  // Смещение источника: доля отзывов с минимальной оценкой среди отзывов с оценкой.
  const rated = reviews.filter((r) => /^\d+([.,]\d+)?$/.test(r.rating ?? ''));
  const lowest = rated.filter((r) => Number(String(r.rating).replace(',', '.')) <= 1).length;
  const ratings = { rated: rated.length, lowest, lowestShare: rated.length ? lowest / rated.length : 0 };

  return {
    people: countPeople(reviews),
    ratings,
    stance,
    relevantPeople,
    counterexamplePeople,
    sufficient: relevantPeople >= minPeople,
    minPeople,
    loudest,
    timeline,
    months: [...months.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([month, s]) => ({
      month, ...Object.fromEntries(STANCES.map((stance) => [stance, s[stance].size])),
    })),
    assumptions: [...asm.values()].map((a) => ({ id: a.id, text: a.text, confirms: finish(a.confirms), contradicts: finish(a.contradicts) })),
    steps: [...stepMap.entries()].map(([step, g]) => ({
      step, ...Object.fromEntries(STANCES.map((stance) => [stance, finish(g[stance])])),
    })),
  };
}
