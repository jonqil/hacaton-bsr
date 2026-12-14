// Сила сигнала, динамика по датам отзывов и порядок правок — для карточек гипотез.
// Людей, площадки и даты считает код. Важность предпосылки — оценка модели (critical, трактовка),
// важность темы вне видения — доля людей разбора, которые о ней пишут. Без DOM: проверяют автотесты.

import { normText, authorKey } from './text.js';
import { statusByMentions } from './premises.js';

export const peopleOf = (list) => new Set(list.map((e) => authorKey(e.author) ?? `#${e.mention}`)).size;

// Площадка — домен ссылки на отзыв: «banki.ru», «Банки.ру» и «Banki.ru» — одна площадка.
export function hostOf(e) {
  try { return new URL(e.url).hostname.replace(/^www\./, ''); } catch { return normText(e.source ?? '').toLowerCase(); }
}
export const platformsOf = (list) => new Set(list.map(hostOf).filter(Boolean)).size;

// ---------- Динамика: что показала бы та же сверка полгода назад ----------
// Срез — дата разбора минус полгода. Сравнение есть, только если и до среза, и после него писали
// не меньше MIN_SIDE_PEOPLE человек; иначе сравнивать не с чем или радар описывает прошлое.
export const HALF_YEAR_DAYS = 183;
export const MIN_SIDE_PEOPLE = 10;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const day = (iso) => Date.parse(`${iso}T00:00:00Z`);
const marksOf = (ex) => [...ex.premises.flatMap((p) => [...p.confirms, ...p.contradicts]), ...(ex.outside ?? []).flatMap((t) => t.items)];
const before = (cut) => (m) => ISO.test(m.date ?? '') && day(m.date) <= cut;

export function dynamicsOf(ex) {
  const at = Date.parse(ex.meta?.at ?? '');
  const dated = marksOf(ex).filter((m) => ISO.test(m.date ?? ''));
  if (!Number.isFinite(at) || !dated.length) return { ok: false, reason: 'nodates', before: 0, after: 0 };
  const cut = at - HALF_YEAR_DAYS * 864e5;
  const old = before(cut);
  const nOld = peopleOf(dated.filter(old));
  const nNew = peopleOf(dated.filter((m) => !old(m)));
  const reason = nOld < MIN_SIDE_PEOPLE ? 'fewold' : nNew < MIN_SIDE_PEOPLE ? 'fewnew' : '';
  return { ok: !reason, reason, cut, cutDate: new Date(cut).toISOString().slice(0, 10), before: nOld, after: nNew };
}

// Статус предпосылки по отзывам, написанным до среза, — то же правило, что у текущего статуса.
export function premiseThen(p, cut) {
  const old = before(cut);
  return statusByMentions(p.confirms.filter(old).length, p.contradicts.filter(old).length);
}

// Тема вне видения до среза: сколько людей о ней писало и прошла бы она порог показа.
export function themeThen(t, cut, minPeople = 3) {
  const people = peopleOf(t.items.filter(before(cut)));
  return { people, shown: people >= minPeople };
}

// ---------- Порядок правок: важность × слабость опоры ----------
// Кандидаты — что надо поменять (предпосылки, которые клиенты оспаривают или по которым мнения разделились)
// и что добавить (темы вне видения). Сначала важное; при равной важности — где клиенты расходятся
// с видением сильнее, затем — о чём пишут больше людей.
export const IMPORTANCE_TITLE = { 3: 'важно для видения', 2: 'средняя важность', 1: 'низкая важность' };
// Высокая — пишут не меньше 10% людей разбора и не меньше 10 человек, средняя — 5% и 5 человек:
// в маленьком разборе три человека из тридцати — ещё не «часто».
export const THEME_SHARE = { high: [0.1, 10], mid: [0.05, 5] };
export const themeImportance = (people, total) => {
  const share = total ? people / total : 0;
  const at = ([part, min]) => share >= part && people >= min;
  return at(THEME_SHARE.high) ? 3 : at(THEME_SHARE.mid) ? 2 : 1;
};
const RANK = { diverges: 0, out: 1, question: 2 };

export function editsOrder(ex) {
  const total = ex.summary?.people ?? 0;
  const premises = ex.premises.filter((p) => p.status === 'diverges' || p.status === 'question').map((p) => ({
    key: `p:${p.id}`, kind: 'premise', id: p.id, status: p.status,
    importance: [1, 2, 3].includes(p.critical) ? p.critical : 2,
    rank: RANK[p.status], people: peopleOf([...p.confirms, ...p.contradicts]),
  }));
  const themes = (ex.outside ?? []).map((t, j) => ({
    key: `out:${j}`, kind: 'theme', id: String(j), status: 'out',
    importance: themeImportance(t.people, total), rank: RANK.out, people: t.people,
    share: total ? t.people / total : 0,
  }));
  return [...premises, ...themes].sort((a, b) => b.importance - a.importance || a.rank - b.rank || b.people - a.people);
}
