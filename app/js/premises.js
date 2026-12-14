// Предпосылки видения: статус по упоминаниям клиентов и предложениям конкурентов,
// рекомендации по статусу. Всё здесь — правила в коде; модель только находит и размечает.
// Исключение — гипотезы: формулировку даёт модель, а код показывает гипотезу, только если её опора —
// проверенные цитаты этой предпосылки (attachHypotheses). Гипотеза всегда помечается как трактовка.
//
// Вход:
//   vision:      { title, vision }
//   premises:    [{ id, text, quote }]            quote — дословный фрагмент видения
//   mentions:    [{ id, text, author, date, source, url }]
//   labels:      [{ mention, premise, stance, quote }]   stance: 'confirms' | 'contradicts'
//   competitors: [{ name, product, url, offer, touches: [{ premise, note }] }]

import { authorKey, normText, plural } from './text.js';

export const STATUSES = ['confirmed', 'question', 'diverges', 'nodata'];
export const STATUS_TITLE = { confirmed: 'Подтверждается', question: 'Под вопросом', diverges: 'Расходится', nodata: 'Нет данных' };
export const MIN_MENTIONS = 3;
export const MIN_QUOTE = 8;

const mentionsWord = (n) => `${n} ${plural(n, 'упоминание', 'упоминания', 'упоминаний')}`;
const safeUrl = (s) => (/^https?:\/\/[^\s"'<>]+$/i.test(normText(s)) ? normText(s) : '');

// Статус только по упоминаниям клиентов.
export function statusByMentions(confirms, contradicts) {
  if (confirms + contradicts < MIN_MENTIONS) return 'nodata';
  if (confirms >= 2 * contradicts) return 'confirmed';
  if (contradicts >= 2 * confirms) return 'diverges';
  return 'question';
}

// Статус — только по словам клиентов. Предложение конкурента статус не меняет:
// давление конкурентов — отдельное измерение (число предложений, задевающих предпосылку).
export function premiseStatus({ confirms, contradicts }) {
  return statusByMentions(confirms, contradicts);
}

// Типы предпосылок (секторы радара) и критичность для видения назначает модель — это трактовка.
export const KINDS = ['need', 'ease', 'value'];
export const KIND_TITLE = { need: 'Потребность', ease: 'Удобство', value: 'Ценность' };
export const CRITICAL_TITLE = { 1: 'низкая', 2: 'средняя', 3: 'высокая' };

// Меры предпосылки для осей. Баланс: +1 — все за, −1 — все против; границы статусов на ±1/3.
// Охват: доля людей, затронувших тему, от всех людей в собранных упоминаниях.
export function measure(confirms, contradicts, people) {
  const total = confirms + contradicts;
  return {
    total,
    enough: total >= MIN_MENTIONS,
    balance: total ? (confirms - contradicts) / total : null,
    reach: people > 0 ? Math.min(1, total / people) : 0,
  };
}

// Несколько упоминаний одного автора по одной предпосылке и позиции считаются один раз.
function dedupe(items) {
  const byAuthor = new Map();
  const out = [];
  for (const it of [...items].sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.mention - b.mention)) {
    const key = authorKey(it.author);
    if (key && byAuthor.has(key)) { byAuthor.get(key).more += 1; continue; }
    const row = { ...it, more: 0 };
    if (key) byAuthor.set(key, row);
    out.push(row);
  }
  return out;
}

// Слова предпосылки, которых нет в видении. Предпосылка пересказывает видение как утверждение о клиенте
// и ничего к нему не добавляет: ни предметов, ни условий, ни противопоставлений. Сверка — по началу слова,
// чтобы «покупку» и «покупки» считались одним словом. Разрешены служебные слова, название продукта
// и слова рамки, которыми утверждение о продукте превращается в утверждение о клиенте.
// Рамка — по типу предпосылки (PREMISE_FRAMES): «Клиенту нужно …», «Клиент сможет и захочет …»,
// «Клиент считает выгодным …». Оценок вне рамки («ценит», «полезны», «удобно») в предпосылке нет.
export const PREMISE_FRAMES = { need: 'Клиенту нужно', ease: 'Клиент сможет и захочет', value: 'Клиент считает выгодным' };
const LINK_WORDS = ['клиент', 'берет', 'может', 'сможет', 'находит', 'получает', 'считает', 'нужен', 'нужна', 'нужны', 'нужно', 'важен', 'важна', 'важны', 'важно', 'готов', 'хочет', 'захочет', 'чтобы', 'подходит', 'отдает', 'пользуется', 'выгодным', 'выгодной', 'выгодными', 'выгодно'];
const VERB_PREFIXES = ['пере', 'при', 'про', 'раз', 'рас', 'по', 'за', 'вы', 'на', 'до', 'от', 'из', 'о', 'у', 'с'];
const SMALL_WORDS = new Set(['или', 'либо', 'его', 'ее', 'их', 'для', 'под', 'над', 'при', 'про', 'без', 'как', 'что', 'это', 'где', 'есть', 'свой', 'своя', 'свое', 'свои', 'своим', 'своих', 'через', 'если', 'чем', 'так', 'уже', 'еще', 'все', 'тот', 'эта', 'эти', 'она', 'они', 'оно', 'нет', 'был', 'быть', 'только', 'лишь', 'просто',
  'будет', 'будут', 'этот', 'этого', 'этой', 'этом', 'эту', 'этим', 'этими', 'этих', 'ему', 'ей', 'им', 'ими', 'него', 'нее', 'них', 'себе', 'себя', 'который', 'которая', 'которое', 'которые', 'которых', 'также', 'тоже']);
// Корни с чередованием: одно слово в разных формах, которое по началу слова не узнать.
// Приставка должна совпадать: «пройти» и «прошедший» — одно, «пройти» и «доход» — разное.
const GO_PREFIXES = ['пере', 'при', 'про', 'вы', 'до', 'за', 'на', 'по', 'у'];
const TAKE_PREFIXES = ['вы', 'на', 'от', 'под', 'при', 'за', 'у'];
const WRITE_PREFIXES = ['', 'пере', 'под', 'при', 'про', 'рас', 'вы', 'до', 'за', 'на', 'от', 'в', 'о', 'с'];
const ALTERNATIONS = [
  ...GO_PREFIXES.map((x) => [`${x}йти`, `${x}йд`, `${x}шедш`, `${x}шел`, `${x}шл`, `${x}ход`, `${x}хожд`]),
  ...TAKE_PREFIXES.map((x) => [`${x}бра`, `${x}бер`, `${x}бир`, `${x}бор`]),
  ...WRITE_PREFIXES.map((x) => [`${x}писа`, `${x}пиш`]),
  ['замен', 'замещ', 'замест'], ['сниз', 'сниж'], ['предлож', 'предлаг'], ['защит', 'защищ'], ['повыс', 'повыш'], ['сократ', 'сокращ'], ['освобо', 'освобожд'],
];
const rootGroup = (w) => ALTERNATIONS.findIndex((g) => g.some((x) => w.startsWith(x)));
const wordsOf = (s) => normText(s).toLowerCase().replace(/ё/g, 'е').match(/[a-zа-я]+|\d+/g) ?? [];
const commonStart = (a, b) => { let n = 0; while (n < a.length && n < b.length && a[n] === b[n]) n++; return n; };
// Без приставки: «посмотреть» и «смотреть», «оплаты» и «платить» — одно слово.
const bare = (w) => { const p = VERB_PREFIXES.find((x) => w.startsWith(x) && w.length - x.length >= 5); return p ? w.slice(p.length) : w; };
// Глаголы на «-овать / -евать»: в настоящем времени основа на «-у / -ю» («рисовать» — «рисует», «использовать» — «использует»).
// Только глагольные формы («-овать», «-овал», «-овавший», «-ованный», «-ование»): прилагательное «рисовая» с «рисует» не склеивается.
const presentStem = (w) => w.replace(/^([а-я]{2,}?)(ова|ева)(?=ть|л|вш|нн|ни|в$)/, (m, stem, suffix) => stem + (suffix === 'ова' ? 'у' : 'ю'));
// strict — только формы одного слова («вклада» и «вклады»), без однокоренных: для названий тем,
// где «наличных» не должно совпасть с «наличии» из видения.
function sameWord(a, b, strict = false) {
  if (a === b) return true;
  if (/\d/.test(a) || /\d/.test(b)) return false;
  const n = commonStart(a, b);
  if (strict) return n >= Math.max(3, Math.min(a.length, b.length) - 1);
  if (n >= 5 || n >= Math.max(3, Math.min(a.length, b.length) - 2)) return true;
  const g = rootGroup(a);
  if (g >= 0 && g === rootGroup(b)) return true;
  const [pa, pb] = [presentStem(a), presentStem(b)];
  if ((pa !== a || pb !== b) && commonStart(pa, pb) >= Math.max(4, Math.min(pa.length, pb.length) - 2)) return true;
  return [[bare(a), b], [a, bare(b)], [bare(a), bare(b)]].some(([x, y]) => (x !== a || y !== b) && commonStart(x, y) >= 4);
}
export function wordsBeyondVision(text, vision, title = '', { strict = false } = {}) {
  const known = [...wordsOf(vision), ...wordsOf(title), ...(strict ? [] : LINK_WORDS)];
  const out = [];
  for (const w of wordsOf(text)) {
    if ((w.length < 3 && !/\d/.test(w)) || SMALL_WORDS.has(w) || out.includes(w)) continue;
    if (!known.some((k) => sameWord(w, k, strict))) out.push(w);
  }
  return out;
}

export const BEYOND_NOTE = 'В предпосылке «';
export const beyondNote = (text, words) => `${BEYOND_NOTE}${text}» есть слова, которых нет в видении: ${words.join(', ')}. Это добавлено при формулировке, не видением.`;

export function buildExample({ vision, premises, mentions, labels, competitors = [], meta = {} }) {
  const problems = [];
  const visionText = normText(vision.vision);

  const okPremises = [];
  for (const p of premises ?? []) {
    const quote = normText(p?.quote);
    const text = normText(p?.text);
    // В видении опорой может быть и одно слово («удобный»), поэтому порог длины здесь ниже, чем у цитат клиентов.
    if (!text || quote.length < 4 || !visionText.includes(quote)) {
      problems.push(`Предпосылка «${text || p?.id}» отброшена: нет дословной опоры в видении.`);
      continue;
    }
    const beyond = wordsBeyondVision(text, visionText, vision.title);
    if (beyond.length) problems.push(beyondNote(text, beyond));
    okPremises.push({ id: p.id, text, quote, kind: KINDS.includes(p.kind) ? p.kind : null, critical: [1, 2, 3].includes(p.critical) ? p.critical : null });
  }
  const premiseIds = new Set(okPremises.map((p) => p.id));

  const byMention = new Map((mentions ?? []).map((m) => [m.id, { ...m, text: normText(m.text), url: safeUrl(m.url) }]));
  const marks = new Map(okPremises.map((p) => [p.id, { confirms: [], contradicts: [] }]));
  let rejected = 0;
  for (const l of labels ?? []) {
    const m = byMention.get(l?.mention);
    const quote = normText(l?.quote);
    if (!m || !premiseIds.has(l.premise) || !['confirms', 'contradicts'].includes(l.stance)
      || quote.length < MIN_QUOTE || !m.text.includes(quote)) { rejected++; continue; }
    marks.get(l.premise)[l.stance].push({
      mention: m.id, author: normText(m.author), date: m.date || '', source: normText(m.source), url: m.url, quote, text: m.text,
    });
  }
  if (rejected) problems.push(`Отметок, не прошедших проверку дословности или формата: ${rejected}. В подсчёт они не вошли.`);

  const touches = new Map(okPremises.map((p) => [p.id, []]));
  const okCompetitors = [];
  for (const c of competitors ?? []) {
    const url = safeUrl(c?.url);
    if (!normText(c?.name) || !url) { problems.push(`Конкурент «${normText(c?.name) || 'без названия'}» отброшен: нет адреса публичной страницы.`); continue; }
    const row = { name: normText(c.name), product: normText(c.product), url, offer: normText(c.offer) };
    okCompetitors.push(row);
    for (const t of c.touches ?? []) {
      if (touches.has(t?.premise)) touches.get(t.premise).push({ ...row, note: normText(t.note) });
    }
  }

  // Сдвиг во времени: статус по ранней и поздней половине датированных упоминаний.
  const dated = [...byMention.values()].map((m) => m.date).filter(Boolean).sort();
  const middle = dated.length >= 2 * MIN_MENTIONS ? dated[Math.floor(dated.length / 2)] : null;

  const outPremises = okPremises.map((p) => {
    const confirms = dedupe(marks.get(p.id).confirms);
    const contradicts = dedupe(marks.get(p.id).contradicts);
    const comp = touches.get(p.id);
    const status = premiseStatus({ confirms: confirms.length, contradicts: contradicts.length });
    let shift = null;
    if (middle) {
      const half = (list, early) => list.filter((x) => x.date && (x.date < middle) === early).length;
      const before = statusByMentions(half(confirms, true), half(contradicts, true));
      const after = statusByMentions(half(confirms, false), half(contradicts, false));
      if (before !== 'nodata' && after !== 'nodata' && before !== after) shift = { from: before, to: after, date: middle };
    }
    return { ...p, status, confirms, contradicts, competitors: comp, shift };
  });

  const counts = Object.fromEntries(STATUSES.map((s) => [s, outPremises.filter((p) => p.status === s).length]));
  const sources = {};
  for (const m of byMention.values()) sources[m.source || 'без источника'] = (sources[m.source || 'без источника'] || 0) + 1;

  return {
    id: vision.id,
    title: vision.title,
    vision: vision.vision,
    meta,
    premises: outPremises,
    competitors: okCompetitors,
    recommendations: recommend(outPremises),
    summary: { premises: outPremises.length, counts, mentions: byMention.size, people: new Set([...byMention.values()].map((m) => authorKey(m.author) ?? `#${m.id}`)).size, sources, competitors: okCompetitors.length, marks: outPremises.reduce((s, p) => s + p.confirms.length + p.contradicts.length, 0) },
    problems,
  };
}

// Рекомендации собираются по шаблонам из статуса: пересмотреть, проверить, оставить.
export function recommend(premises) {
  const out = [];
  for (const p of premises) {
    const c = p.confirms.length;
    const x = p.contradicts.length;
    const rival = p.competitors[0];
    const rivalText = rival ? ` Её задевает предложение конкурента: ${rival.name}${rival.note ? ` — ${rival.note}` : ''}` : '';
    const tail = rivalText && !/[.!?]$/.test(rivalText) ? '.' : '';
    let type;
    let action;
    let reason;
    if (p.status === 'diverges') {
      type = 'revise';
      action = 'Пересмотреть в видении';
      reason = `Клиенты чаще опровергают, чем подтверждают: опровергают — ${mentionsWord(x)}, подтверждают — ${mentionsWord(c)}.${rivalText}${tail}`;
    } else if (p.status === 'confirmed') {
      type = 'keep';
      action = 'Оставить как есть';
      reason = `Клиенты подтверждают: ${mentionsWord(c)} против ${x}.${rivalText}${tail}`;
    } else if (p.status === 'nodata') {
      type = 'verify';
      action = 'Собрать данные';
      reason = `Упоминаний клиентов по этой теме меньше ${MIN_MENTIONS}: проверить нечем. Нужны обращения или опрос.${rivalText}${tail}`;
    } else {
      type = 'verify';
      action = 'Проверить дополнительно';
      reason = c + x < MIN_MENTIONS
        ? `Упоминаний клиентов мало (${c + x}), вывод по ним не делается.${rivalText}${tail}`
        : `Мнения клиентов разделились: подтверждают — ${mentionsWord(c)}, опровергают — ${mentionsWord(x)}.${rivalText}${tail}`;
    }
    if (p.shift) reason += ` Со временем сместилась: было «${STATUS_TITLE[p.shift.from].toLowerCase()}», стало «${STATUS_TITLE[p.shift.to].toLowerCase()}».`;
    out.push({ premise: p.id, type, action, reason });
  }
  const order = { revise: 0, verify: 1, keep: 2 };
  return out.sort((a, b) => order[a.type] - order[b.type]);
}

// Гипотеза возможна у спорной предпосылки и у той, которую задевает предложение конкурента.
export const HYPOTHESIS_FOR = ['diverges', 'question'];
export const needsHypothesis = (p) => HYPOTHESIS_FOR.includes(p.status) || p.competitors.length > 0;

// raw: [{ premise, text, action, test, basis: [номера упоминаний] }] — ответ модели.
// Гипотеза принимается, если опора — отмеченные по этой предпосылке упоминания минимум двух людей
// (или одного, когда предпосылку задевает предложение конкурента). На предпосылку — одна гипотеза.
export function attachHypotheses(example, raw) {
  const hypotheses = [];
  let rejected = 0;
  let strawmen = 0;
  for (const h of raw ?? []) {
    // Модель иногда возвращает вместо кода предпосылки её текст — это та же предпосылка.
    const p = example.premises.find((q) => q.id === h?.premise) ?? example.premises.find((q) => normText(q.text) === normText(h?.premise));
    const text = normText(h?.text);
    const action = normText(h?.action);
    const test = normText(h?.test);
    if (!p || !needsHypothesis(p) || hypotheses.some((x) => x.premise === p.id) || text.length < 10 || action.length < 10 || test.length < 10) { rejected++; continue; }
    const byMention = new Map([...p.contradicts, ...p.confirms].map((e) => [e.mention, e]));
    const basis = [...new Set((Array.isArray(h.basis) ? h.basis : []).filter((id) => byMention.has(id)))];
    const people = new Set(basis.map((id) => authorKey(byMention.get(id).author) ?? `#${id}`)).size;
    if (people < 2 && !(people === 1 && p.competitors.length)) { rejected++; continue; }
    // «…, а не X»: гипотеза спорит с X. X должен быть сказан в видении или предпосылке, иначе это спор с выдуманным.
    const versus = text.match(/(?:^|[\s,])а не\s+([^,.;:—–()]+)/i)?.[1] ?? '';
    if (wordsBeyondVision(versus, `${example.vision} ${p.text}`, example.title).length) { strawmen++; continue; }
    hypotheses.push({ premise: p.id, text: text.slice(0, 300), action: action.slice(0, 300), test: test.slice(0, 300), basis, people });
  }
  const problems = [...example.problems];
  if (rejected) problems.push(`Гипотез без проверенной опоры или не по форме: ${rejected}. Они не показаны.`);
  if (strawmen) problems.push(`Гипотез, которые спорят с тем, чего нет ни в видении, ни в предпосылке: ${strawmen}. Они не показаны.`);
  return { ...example, hypotheses, problems };
}

// Темы вне видения: о чём клиенты говорят, а видение молчит. Тему называет модель; код оставляет только те,
// у которых в названии есть слова не из видения, а дословные цитаты — минимум от трёх людей.
// Одноимённые темы из разных порций упоминаний складываются.
export const MIN_THEME_PEOPLE = 3;
export const MAX_THEMES = 6;
export function attachOutside(example, raw, mentions) {
  const byMention = new Map((mentions ?? []).map((m) => [m.id, { ...m, text: normText(m.text), url: safeUrl(m.url) }]));
  const merged = new Map();
  for (const t of raw ?? []) {
    const title = normText(t?.title).replace(/[.!?:;]+$/, '');
    if (!title) continue;
    const key = title.toLowerCase().replace(/ё/g, 'е');
    if (!merged.has(key)) merged.set(key, { title, items: [] });
    merged.get(key).items.push(...(Array.isArray(t.items) ? t.items : []));
  }
  const themes = [];
  let inside = 0;
  let thin = 0;
  for (const { title, items } of merged.values()) {
    if (title.length < 3 || title.length > 80 || !wordsBeyondVision(title, `${example.vision} ${example.premises.map((p) => p.text).join(' ')}`, example.title, { strict: true }).length) { inside++; continue; }
    const seen = new Set();
    const ok = [];
    for (const it of items) {
      const m = byMention.get(it?.mention);
      const quote = normText(it?.quote);
      if (!m || seen.has(m.id) || quote.length < MIN_QUOTE || !m.text.includes(quote)) continue;
      seen.add(m.id);
      ok.push({ mention: m.id, author: normText(m.author), date: m.date || '', source: normText(m.source), url: m.url, quote, text: m.text });
    }
    const list = dedupe(ok);
    if (list.length < MIN_THEME_PEOPLE) { thin++; continue; }
    themes.push({ title, people: list.length, items: list });
  }
  themes.sort((a, b) => b.people - a.people || a.title.localeCompare(b.title, 'ru'));
  const outside = themes.slice(0, MAX_THEMES);
  const problems = [...example.problems];
  if (thin) problems.push(`Тем вне видения, у которых проверенные цитаты меньше чем от ${MIN_THEME_PEOPLE} человек: ${thin}. Они не показаны.`);
  if (inside) problems.push(`Тем, названных словами самого видения или без названия: ${inside}. Они не показаны как темы вне видения.`);
  return { ...example, outside, summary: { ...example.summary, outside: outside.length }, problems };
}

// Кольца радара: где тема стоит относительно видения. В видении — подтверждённое и непроверенное,
// «надо поменять» — то, где клиенты говорят другое или мнения разделились; темы вне видения — третье кольцо.
export const zoneOf = (status) => (status === 'confirmed' || status === 'nodata' ? 'in' : 'change');

// Есть ли тема вне видения у конкурентов: отмечает модель, код оставляет отметку, только если опорная фраза
// дословно входит в текст предложения этого конкурента. Конкурент задаётся номером в списке.
export function attachThemeCompetitors(example, raw) {
  const key = (s) => normText(s).toLowerCase().replace(/ё/g, 'е').replace(/[.!?:;]+$/, '');
  const outside = (example.outside ?? []).map((t) => ({ ...t, competitors: [] }));
  let rejected = 0;
  for (const r of raw ?? []) {
    const t = outside.find((x) => key(x.title) === key(r?.theme));
    const c = example.competitors[Number(r?.competitor) - 1];
    const quote = normText(r?.quote);
    if (!t || !c || quote.length < 6 || !normText(c.offer).includes(quote) || t.competitors.some((k) => k.url === c.url && k.name === c.name)) { rejected++; continue; }
    t.competitors.push({ name: c.name, product: c.product, url: c.url, offer: c.offer, quote });
  }
  const problems = rejected ? [...example.problems, `Отметок «тема есть у конкурента» без дословной опоры в его предложении: ${rejected}. Они не показаны.`] : example.problems;
  return { ...example, outside, problems };
}

// Тон клиентов по теме вне видения: жалоба или похвала по каждой цитате — оценка модели.
// Код принимает отметку, только если она относится к показанной цитате показанной темы, одна на цитату;
// счёт — по людям (цитаты темы уже сведены к одной на человека).
const TONES = new Set(['complaint', 'praise', 'neutral']);
export function attachThemeTone(example, raw) {
  const outside = (example.outside ?? []).map((t) => ({ ...t, items: t.items.map((it) => ({ ...it, tone: null })), tone: null }));
  let rejected = 0;
  for (const r of raw ?? []) {
    const t = outside[Number(r?.theme) - 1];
    const it = t?.items[Number(r?.quote) - 1];
    if (!it || it.tone || !TONES.has(r?.tone)) { rejected++; continue; }
    it.tone = r.tone;
  }
  for (const t of outside) {
    const complaints = t.items.filter((it) => it.tone === 'complaint').length;
    const praises = t.items.filter((it) => it.tone === 'praise').length;
    if (complaints + praises > 0) t.tone = { complaints, praises };
  }
  const problems = rejected ? [...example.problems, `Отметок тона не к показанной цитате или повторных: ${rejected}. Они не учтены.`] : example.problems;
  return { ...example, outside, problems };
}

// Целевое видение — исходный текст видения и короткие вставки в него (решение пользователя 10.12).
// Исходные слова не убираются и не переставляются. Одна вставка — одна предпосылка: изменённая
// («надо поменять», change) или новая (тема вне видения, add). Вставка встаёт сразу после дословного
// фрагмента видения (anchor) — в предложение, к которому относится; без anchor новая тема идёт отдельным
// предложением в конец. Тема, которая говорит о том же, что правка предпосылки (те же люди в цитатах),
// сливается с ней (merge). Связка (link) добавляет подлежащее предложению без него: новых смысловых слов нет.
// Модель пишет вставки и связки, код собирает текст и проверяет каждую: место, длину, слова сверх видения
// и гипотезы; одна вставка на точку. Все изменённые и новые предпосылки должны войти — не вошедшие
// перечисляются (target.missing) и возвращаются модели на второй заход.
export const MAX_INSERT_WORDS = 10;
export const MAX_CLAIM_WORDS = 14;
const MAX_LINK_ADDED = 3;
// Связки, без которых правку не сформулировать; новых фактов не несут.
const EDIT_WORDS = new Set(['видеть', 'видит', 'виден', 'видна', 'видно', 'видны', 'знает', 'понимает',
  'например', 'который', 'которая', 'которое', 'которые', 'которых', 'котором', 'числе', 'также', 'является', 'являются',
  'него', 'неё', 'нее', 'ему', 'своей', 'свой', 'своего', 'свою', 'свои', 'своих', 'этом', 'этого', 'этой', 'том', 'которого', 'которой',
  'включая', 'если', 'когда', 'или', 'при', 'дает', 'даёт', 'давать', 'понятный', 'понятная', 'понятно', 'понятные', 'понимать']);
// Слова связки: подлежащее и модальный глагол; ещё разрешены слова названия продукта.
const LINK_ONLY = ['клиент', 'клиенты', 'продукт', 'сервис', 'может', 'могут', 'позволяет'];
// Слова сверх видения и гипотезы: служебные и формы слов не в счёт; до двух прочих слов без цифр допускаются;
// больше или любое число — новый факт, правка не проходит.
const beyondEdit = (text, base, title) => {
  const extra = wordsBeyondVision(text, base, title).filter((w) => !EDIT_WORDS.has(w));
  return extra.length <= 2 && !extra.some((w) => /\d/.test(w)) ? [] : extra;
};
const hypOfPremise = (example, p) => p.hypothesis ?? (example.hypotheses ?? []).find((h) => h.premise === p.id);
const peopleOf = (marks) => new Set((marks ?? []).map((m) => authorKey(m.author) ?? `#${m.mention}`));
const isWordChar = (ch) => /[a-zа-яё0-9]/i.test(ch ?? '');
// Склейка предложений в исходном тексте: строчная русская буква и сразу заглавная, без точки и пробела.
const glued = (a, b) => /[а-яё]/.test(a ?? '') && /[A-ZА-ЯЁ]/.test(b ?? '');
export const MAX_TAIL_SENTENCES = 2;
// Границы предложений: [начало, конец), конец — после знака.
function sentenceBounds(text) {
  const out = [];
  let start = 0;
  for (const m of text.matchAll(/[.!?]+(?=\s|$)/g)) { out.push([start, m.index + m[0].length]); start = m.index + m[0].length; }
  if (start < text.length) out.push([start, text.length]);
  return out;
}
const threeWords = (text) => { const w = wordsOf(text); return w.slice(0, Math.max(0, w.length - 2)).map((_, i) => w.slice(i, i + 3).join(' ')); };
// Где в видении стоит фрагмент: первое вхождение, которое не обрывает слов.
function placeOf(vision, fragment) {
  for (let at = vision.indexOf(fragment); at >= 0; at = vision.indexOf(fragment, at + 1)) {
    const end = at + fragment.length;
    const startOk = !isWordChar(vision[at - 1]) || glued(vision[at - 1], vision[at]);
    const endOk = !isWordChar(vision[end]) || glued(vision[end - 1], vision[end]);
    if (startOk && endOk) return at;
  }
  return -1;
}

// Что должно войти в целевое видение: предпосылки «надо поменять» с гипотезой и опорной частью в тексте
// и все темы вне видения с гипотезой.
export function targetSlots(example) {
  const vision = normText(example.vision);
  const change = example.premises.filter((p) => zoneOf(p.status) === 'change' && hypOfPremise(example, p) && p.quote && vision.includes(normText(p.quote)));
  const themes = (example.outside ?? []).map((t, j) => ({ t, j })).filter(({ t }) => t.hypothesis);
  return { change, themes };
}

function targetCheck(example, r) {
  const vision = normText(example.vision);
  const slots = targetSlots(example);
  const kind = r?.kind;
  const anchor = normText(r?.anchor).replace(/[.!?]+$/, '').trim();
  const text = normText(r?.text);
  const claim = normText(r?.claim);
  const at = anchor ? placeOf(vision, anchor) : -1;

  if (kind === 'link') {
    if (!anchor || at < 0) return { why: 'связка: такого фрагмента в видении нет — anchor должен быть дословным' };
    const was = wordsOf(anchor);
    const added = [];
    let i = 0;
    for (const w of wordsOf(text)) { if (i < was.length && sameWord(w, was[i])) i++; else added.push(w); }
    if (i < was.length) return { why: 'связка убирает или переставляет исходные слова' };
    const allowed = [...LINK_ONLY, ...wordsOf(example.title)];
    const bad = added.filter((w) => w.length >= 3 && !SMALL_WORDS.has(w) && !allowed.some((k) => sameWord(w, k)));
    if (!added.length) return { why: 'связка ничего не добавляет' };
    if (bad.length || added.length > MAX_LINK_ADDED) return { why: `связка добавляет смысловые слова: ${(bad.length ? bad : added).join(', ')}` };
    return { item: { kind: 'link', at, was: anchor, text } };
  }

  if (kind === 'merge') {
    const slot = slots.themes.find((x) => x.j === Number(r?.theme) - 1);
    const p = slots.change.find((x) => x.id === r?.premise);
    if (!slot || !p) return { why: 'слияние: нет такой темы или такой предпосылки «надо поменять»' };
    const a = peopleOf(slot.t.items);
    const b = peopleOf([...(p.confirms ?? []), ...(p.contradicts ?? [])]);
    const shared = [...a].filter((x) => b.has(x)).length;
    if (shared < Math.max(2, Math.ceil(Math.min(a.size, b.size) / 2))) return { why: `слияние: общих людей в цитатах темы и предпосылки ${shared} — они о разном, нужна отдельная вставка` };
    return { item: { kind: 'merge', point: `out:${slot.j}`, theme: slot.j, into: `p:${p.id}`, premise: p.id, claim: claim || slot.t.title, shared } };
  }

  if (kind !== 'change' && kind !== 'add') return { why: 'не по форме' };
  if (!text) return { why: 'пустая вставка' };
  const words = wordsOf(text).length;
  if (words > MAX_INSERT_WORDS) return { why: `вставка длиннее ${MAX_INSERT_WORDS} слов: ${words}` };
  if (anchor && at < 0) return { why: 'такого фрагмента в видении нет — anchor должен быть дословным и не обрывать слов' };
  let pos = anchor ? at + anchor.length : -1;
  // Точка сокращения («и т.д., а также…») остаётся при слове: вставка идёт после неё.
  if (pos >= 0 && /^\.(,|\s+[a-zа-яё(])/.test(vision.slice(pos, pos + 4))) pos += 1;

  if (kind === 'change') {
    const p = slots.change.find((x) => x.id === r?.premise);
    if (!p) return { why: 'эта предпосылка не правится: она не «надо поменять» или у неё нет гипотезы' };
    if (!anchor) return { why: 'для изменённой предпосылки нужен anchor — место вставки в её предложении' };
    const h = hypOfPremise(example, p);
    const extra = beyondEdit(`${text} ${claim}`, `${vision} ${p.text} ${h.text} ${h.action}`, example.title);
    if (extra.length) return { why: `слова, которых нет ни в видении, ни в гипотезе: ${extra.join(', ')}` };
    // Вставка — в том же предложении, что опорная часть предпосылки.
    const quote = normText(p.quote);
    const q = vision.indexOf(quote);
    const bounds = sentenceBounds(vision);
    const first = bounds.find(([s, e]) => q >= s && q < e) ?? [0, vision.length];
    const last = bounds.find(([s, e]) => q + quote.length - 1 >= s && q + quote.length - 1 < e) ?? [0, vision.length];
    if (pos < first[0] || pos > last[1]) return { why: 'вставка стоит не в предложении с опорной частью этой предпосылки' };
    if (wordsOf(claim).length > wordsOf(p.text).length + MAX_INSERT_WORDS + 2) return { why: 'предпосылка (claim) слишком длинная: это прежняя формулировка плюс вставка, без пояснений' };
    // Новая формулировка — прежняя предпосылка и та же вставка: видно ровно то, что поменялось.
    return { item: { kind: 'change', point: `p:${p.id}`, premise: p.id, pos, text, claim: withInsert(p.text, text) } };
  }

  const slot = slots.themes.find((x) => x.j === Number(r?.theme) - 1);
  if (!slot) return { why: 'такой темы нет или у неё нет гипотезы' };
  const { t, j } = slot;
  const extra = beyondEdit(`${text} ${claim}`, `${vision} ${t.title} ${t.hypothesis.text} ${t.hypothesis.action}`, example.title);
  if (extra.length) return { why: `слова, которых нет ни в видении, ни в гипотезе: ${extra.join(', ')}` };
  if (!claim) return { why: 'нет предпосылки к вставке (claim)' };
  if (wordsOf(claim).length > MAX_CLAIM_WORDS) return { why: `предпосылка (claim) длиннее ${MAX_CLAIM_WORDS} слов: рамка и суть вставки, без «если» и пояснений` };
  return { item: { kind: 'add', point: `out:${j}`, theme: j, pos, text, claim } };
}

// Предпосылка с вставкой: «Клиенту нужно X» + «, а при блокировке — Y» → «Клиенту нужно X, а при блокировке — Y».
function withInsert(base, text) {
  const m = normText(text).match(/^([,;:]|—|–)?\s*([\s\S]*)$/);
  const lead = !m[1] ? ' ' : (/[—–]/.test(m[1]) ? ` ${m[1]} ` : `${m[1]} `);
  return `${normText(base).replace(/[.\s]+$/, '')}${lead}${m[2].replace(/[.,;\s]+$/, '')}`;
}
// Вставка в тексте: lead — знак и пробел перед ней (вне выделения), text — сама вставка.
function insertPiece(x, nextChar) {
  const m = x.text.match(/^([,;:.]|—|–)?\s*([\s\S]*)$/);
  const mark = m[1] ?? '';
  let body = m[2].replace(/[.;]+$/, '');
  if (/[.,;:!?]/.test(nextChar ?? '')) body = body.replace(/,+$/, '');
  const lead = mark === '' ? ' ' : (/[—–]/.test(mark) ? ` ${mark} ` : `${mark} `);
  const trail = /,$/.test(body) ? ',' : '';
  const { pos, ...rest } = x;
  return { ...rest, lead, text: body.replace(/,+$/, '').trim(), trail };
}

// Сборка и проверка: что принято, что отклонено и почему, что не вошло.
function buildTarget(example, raw) {
  const vision = normText(example.vision);
  const rejected = [];
  const used = new Set();
  const seen = new Set();
  let inserts = [];
  let links = [];
  const merges = [];
  for (const r of raw ?? []) {
    const { item, why } = targetCheck(example, r);
    if (!item) { rejected.push({ edit: r, why }); continue; }
    if (item.kind === 'link') { links.push({ ...item, edit: r }); continue; }
    if (used.has(item.point)) { rejected.push({ edit: r, why: 'вторая вставка для той же предпосылки' }); continue; }
    // Один и тот же оборот в двух вставках — повтор: вторая не проходит.
    const grams = threeWords(item.text ?? '');
    if (grams.some((g) => seen.has(g))) { rejected.push({ edit: r, why: 'вставка повторяет оборот другой вставки — скажи это один раз' }); continue; }
    grams.forEach((g) => seen.add(g));
    used.add(item.point);
    (item.kind === 'merge' ? merges : inserts).push({ ...item, edit: r });
  }
  // Связки не пересекаются между собой; связка, внутрь которой попадает вставка, снимается.
  links.sort((a, b) => a.at - b.at);
  const okLinks = [];
  for (const l of links) {
    const end = l.at + l.was.length;
    const prev = okLinks[okLinks.length - 1];
    const overlaps = prev && l.at < prev.at + prev.was.length;
    const cut = inserts.some((x) => x.pos > l.at && x.pos < end);
    if (overlaps || cut) { rejected.push({ edit: l.edit, why: overlaps ? 'связка пересекается с другой связкой' : 'внутрь связки попадает вставка' }); continue; }
    okLinks.push(l);
  }
  // Слияние держится, только если вставка по его предпосылке принята.
  const okMerges = [];
  for (const m of merges) {
    if (inserts.some((x) => x.point === m.into)) okMerges.push(m);
    else { rejected.push({ edit: m.edit, why: 'слияние: вставка по этой предпосылке не принята — теме нужна своя вставка' }); used.delete(m.point); }
  }

  // Текст: исходное видение, вставки — после своих фрагментов, связки — на месте фрагмента.
  const placed = inserts.filter((x) => x.pos >= 0);
  const tail = inserts.filter((x) => x.pos < 0);
  const ops = [
    ...placed.map((x) => ({ at: x.pos, order: 0, ins: x })),
    ...okLinks.map((l) => ({ at: l.at, order: 1, link: l })),
  ].sort((a, b) => a.at - b.at || a.order - b.order);
  const pieces = [];
  let cur = 0;
  const keep = (to) => { if (to > cur) { pieces.push({ kind: 'keep', point: '', text: vision.slice(cur, to) }); cur = to; } };
  ops.forEach((op, i) => {
    keep(op.at);
    if (op.link) { pieces.push({ kind: 'link', point: '', was: op.link.was, text: op.link.text }); cur = op.at + op.link.was.length; return; }
    const next = ops[i + 1];
    const { edit, ...ins } = op.ins;
    const more = next?.ins && next.at === op.at;
    const piece = insertPiece(ins, more ? ' ' : vision[op.at]);
    if (!more && glued(vision[op.at - 1], vision[op.at])) piece.trail = '. ';
    pieces.push(piece);
  });
  keep(vision.length);
  // Темы без места в тексте — в конце: вставка с заглавной буквы начинает предложение, со строчной продолжает его.
  let last = null;
  let started = 0;
  tail.forEach((x, i) => {
    const { edit, ...ins } = x;
    const piece = insertPiece(ins, ' ');
    const starts = !last || piece.lead.startsWith('.') || /^[A-ZА-ЯЁ]/.test(piece.text);
    if (starts) {
      if (started >= MAX_TAIL_SENTENCES) { rejected.push({ edit, why: `отдельных предложений в конце больше ${MAX_TAIL_SENTENCES} — продолжи предыдущее со строчной буквы через запятую или союз` }); used.delete(piece.point); return; }
      started++;
      if (last) last.trail = '.';
      piece.lead = `${!last && !/[.!?]$/.test(vision) ? '.' : ''} `; // точку между предложениями хвоста ставит trail предыдущего
      piece.text = piece.text.charAt(0).toUpperCase() + piece.text.slice(1);
    }
    pieces.push(piece);
    last = piece;
  });
  if (last) last.trail = '.';

  const sentences = pieces.filter((x) => x.kind === 'change' || x.kind === 'add');
  const merged = okMerges.map(({ edit, ...m }) => m);
  const have = new Set([...sentences.map((x) => x.point), ...merged.map((x) => x.point)]);
  const slots = targetSlots(example);
  const missing = [
    ...slots.change.filter((p) => !have.has(`p:${p.id}`)).map((p) => ({ point: `p:${p.id}`, name: p.id })),
    ...slots.themes.filter(({ j }) => !have.has(`out:${j}`)).map(({ t, j }) => ({ point: `out:${j}`, name: `Т${j + 1} «${t.title}»` })),
  ];
  return { target: { pieces: sentences.length ? pieces : [], sentences, merged, missing }, rejected };
}

export function attachTargetVision(example, raw) {
  const { target, rejected } = buildTarget(example, raw);
  const problems = [...example.problems];
  if (rejected.length) problems.push(`Вставок и связок целевого видения, не прошедших проверку: ${rejected.length}. Они не показаны.`);
  if ((raw ?? []).length && target.missing.length) problems.push(`В целевое видение не вошли предпосылки: ${target.missing.map((m) => m.name).join(', ')} — нет вставки, прошедшей проверку.`);
  return { ...example, target, problems };
}

// Почему вставка не прошла и чего не хватает: для второго захода модели и для отладки.
export function targetRejections(example, raw) {
  const { target, rejected } = buildTarget(example, raw);
  return [...rejected, ...target.missing.map((m) => ({ edit: { kind: 'нет', premise: m.name, theme: 0, anchor: '', text: '' }, why: `для ${m.name} нет принятой вставки — она обязательна` }))];
}

// Из нескольких заходов модели — тот, где вошло больше предпосылок; при равенстве — более поздний.
export function betterTarget(example, ...raws) {
  const score = (raw) => { const { target } = buildTarget(example, raw); return target.sentences.length + target.merged.length; };
  return raws.reduce((best, raw) => (score(raw) >= score(best) ? raw : best), []);
}


// Как проверить предпосылку, по которой данных мало: способ и вопрос клиентам предлагает модель.
// Остаётся только у предпосылки «нет данных», одна на предпосылку.
export function attachChecks(example, raw) {
  let rejected = 0;
  const used = new Set();
  const premises = example.premises.map((p) => ({ ...p, check: p.check ?? null }));
  for (const r of raw ?? []) {
    const p = premises.find((q) => q.id === r?.premise);
    const how = normText(r?.how);
    const ask = normText(r?.ask);
    if (!p || p.status !== 'nodata' || used.has(p.id) || how.length < 10) { rejected++; continue; }
    used.add(p.id);
    p.check = { how: how.slice(0, 300), ask: ask.length >= 10 ? ask.slice(0, 300) : '' };
  }
  const problems = rejected ? [...example.problems, `Способов проверки не по форме или не к непроверенной предпосылке: ${rejected}. Они не показаны.`] : example.problems;
  return { ...example, premises, problems };
}

// Гипотеза по теме вне видения: формулирует модель, привязка — по названию темы. Остаётся только у показанной темы
// (её цитаты и число людей уже проверены) и только с тремя осмысленными фразами.
export function attachThemeHypotheses(example, raw) {
  const key = (s) => normText(s).toLowerCase().replace(/ё/g, 'е').replace(/[.!?:;]+$/, '');
  let rejected = 0;
  const used = new Set();
  const outside = (example.outside ?? []).map((t) => ({ ...t, hypothesis: t.hypothesis ?? null }));
  for (const h of raw ?? []) {
    const t = outside.find((x) => key(x.title) === key(h?.theme));
    const text = normText(h?.text);
    const action = normText(h?.action);
    const test = normText(h?.test);
    if (!t || used.has(t.title) || text.length < 10 || action.length < 10 || test.length < 10) { rejected++; continue; }
    used.add(t.title);
    t.hypothesis = { text: text.slice(0, 300), action: action.slice(0, 300), test: test.slice(0, 300) };
  }
  const problems = rejected ? [...example.problems, `Гипотез по темам вне видения без показанной темы или не по форме: ${rejected}. Они не показаны.`] : example.problems;
  return { ...example, outside, problems };
}

export function exampleToText(ex) {
  const lines = [ex.title, '', 'Видение:', ex.vision, ''];
  for (const r of ex.recommendations) {
    const p = ex.premises.find((q) => q.id === r.premise);
    const h = (ex.hypotheses ?? []).find((x) => x.premise === p.id);
    lines.push(`${r.action.toUpperCase()}: ${p.text}`);
    lines.push(`  Статус: ${STATUS_TITLE[p.status]}. ${r.reason}`);
    lines.push(`  В видении: «${p.quote}»`);
    if (h) {
      lines.push(`  Гипотеза (трактовка модели, опора — ${h.people} ${plural(h.people, 'человек', 'человека', 'человек')}): ${h.text}`);
      lines.push(`  Что сделать: ${h.action}`);
      lines.push(`  Как проверить: ${h.test}`);
    }
    for (const [name, list] of [['против', p.contradicts], ['за', p.confirms]]) {
      for (const e of list.slice(0, 5)) lines.push(`  ${name}: «${e.quote}»${e.url ? ` — ${e.url}` : ''}`);
    }
    for (const k of p.competitors) lines.push(`  конкурент: ${k.name} — ${k.offer} (${k.url})`);
    lines.push('');
  }
  if ((ex.outside ?? []).length) {
    lines.push('ВНЕ ВИДЕНИЯ — клиенты об этом говорят, а в видении этого нет (названия тем — трактовка модели):');
    for (const t of ex.outside) {
      lines.push(`  ${t.title} — ${t.people} ${plural(t.people, 'человек', 'человека', 'человек')}`);
      if (t.hypothesis) lines.push(`    Гипотеза (трактовка модели): ${t.hypothesis.text}`, `    Что сделать: ${t.hypothesis.action}`, `    Как проверить: ${t.hypothesis.test}`);
      for (const e of t.items.slice(0, 5)) lines.push(`    «${e.quote}»${e.url ? ` — ${e.url}` : ''}`);
    }
    lines.push('');
  }
  if ((ex.target?.sentences ?? []).length) {
    lines.push('', 'ЦЕЛЕВОЕ ВИДЕНИЕ (трактовка, по гипотезам выше; [в скобках] — вставки по изменённым и новым предпосылкам):', ex.target.pieces.map((x) => (x.kind === 'keep' || x.kind === 'link' ? x.text : `${x.lead ?? ' '}[${x.text}]${x.trail ?? ''}`)).join(''));
  }
  return lines.join('\n');
}
