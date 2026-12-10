// Сборка записки из счётчиков. Текст утверждений составляет код по шаблонам, а не модель.
//
// Утверждение: { id, section, kind, source, text, people?, anon?, evidence?, refs?, basedOn? }
//   kind:   'recorded' — записано со слов пользователя; 'fact' — посчитано по данным;
//           'gap' — чего не хватает; 'reading' — трактовка, не факт.
//   source: 'vision' | 'reviews' | 'metrics' | 'derived'

import { people, reviewsWord, requestsWord, pct, plural } from '../../app/js/text.js';

export const SECTIONS = [
  ['vision', 'Видение'],
  ['confirms', 'Что подтверждает видение'],
  ['diverges', 'Где расходится'],
  ['for', 'За'],
  ['against', 'Против и другие причины'],
  ['metrics', 'Что в метриках'],
  ['gaps', 'Чего не хватает'],
  ['hypothesis', 'Гипотеза на проверку'],
];

const firstOfEach = (persons) => persons.map((p) => ({
  reviewId: p.items[0].reviewId, row: p.items[0].row, author: p.author, url: p.items[0].url, quote: p.items[0].quote, more: p.items.length - 1,
}));
const every = (items) => items.map((i) => ({ reviewId: i.reviewId, row: i.row, author: i.author, url: i.url, quote: i.quote, more: 0 }));
const groupEvidence = (g) => [...firstOfEach(g.persons), ...every(g.anon)];
const verb = (n, one, many) => plural(n, one, many, many);
const quotation = (s) => `«${s.replace(/\.$/, '')}»`;

function countPhrase(g) {
  if (g.people && g.anonReviews) return `${people(g.people)} и ${requestsWord(g.anonReviews)} без автора`;
  if (g.people) return people(g.people);
  return `${requestsWord(g.anonReviews)} без автора`;
}

const rate = (x) => `${(x * 100).toFixed(1).replace('.', ',')}%`;
const points = (x) => `${x < 0 ? '−' : '+'}${Math.abs(x * 100).toFixed(1).replace('.', ',')} п.п.`;
const ruDate = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : iso);

// Связь отзывов с шагом, на котором метрики показывают провал.
export function linkToMetrics(agg, funnel) {
  const transition = funnel?.biggestFall ?? funnel?.lowest;
  if (!transition) return { status: 'no_metrics', transition: null, steps: [] };
  const steps = agg.steps.filter((s) => [transition.from, transition.to].includes(s.step));
  const forN = new Set(steps.flatMap((s) => s.for.persons.map((p) => p.key))).size;
  const otherN = new Set(steps.flatMap((s) => s.other_cause.persons.map((p) => p.key))).size;
  let status = 'no_link';
  // Любая другая причина на том же шаге означает, что уход нужно делить по причинам.
  if (forN > 0 && otherN === 0) status = 'supports';
  else if (forN > 0) status = 'split';
  else if (otherN > 0) status = 'other';
  return { status, transition, steps };
}

export function decide(agg) {
  const f = agg.stance.for.people;
  const a = agg.stance.against.people;
  if (!agg.sufficient) return 'insufficient';
  if (f > 0 && f < agg.minPeople) return 'limited';
  if (f >= agg.minPeople && f >= 2 * a && agg.stance.conditional_against.reviews) return 'qualified';
  if (f >= agg.minPeople && f >= 2 * a) return 'signal';
  if (f >= agg.minPeople) return 'contested';
  return 'no_signal';
}

export function buildMemo({ vision = {}, question = {}, agg, funnel = null, validation = null, metricsSynthetic = false }) {
  const claims = [];
  const add = (section, kind, source, text, extra = {}) => {
    const c = { id: `c${claims.length + 1}`, section, kind, source, text, ...extra };
    if (metricsSynthetic && source === 'metrics') c.synthetic = true;
    claims.push(c);
    return c;
  };
  const feature = question.feature || 'новая возможность';
  const total = agg.people.unique;
  const S = agg.stance;
  const questionComplete = !validation || validation.processed === agg.people.reviews;

  // Видение
  if (vision.product) add('vision', 'recorded', 'vision', `Продукт: ${vision.product}.`);
  if (vision.audience) add('vision', 'recorded', 'vision', `Для кого: ${vision.audience}.`);
  if (vision.job) add('vision', 'recorded', 'vision', `Какую задачу решает: ${vision.job}.`);
  if (question.text) add('vision', 'recorded', 'vision', `Вопрос: ${question.text}`);

  // Допущения видения
  const untested = [];
  for (const a of agg.assumptions) {
    const has = (g) => g.people > 0 || g.anonReviews > 0;
    if (has(a.confirms)) {
      add('confirms', 'fact', 'reviews', `Допущение «${a.text}» — подтверждают: ${countPhrase(a.confirms)}.`,
        { people: a.confirms.people, anon: a.confirms.anonReviews, evidence: groupEvidence(a.confirms), assumption: a.id });
    }
    if (has(a.contradicts)) {
      add('diverges', 'fact', 'reviews', `Допущение «${a.text}» — противоречат: ${countPhrase(a.contradicts)}.`,
        { people: a.contradicts.people, anon: a.contradicts.anonReviews, evidence: groupEvidence(a.contradicts), assumption: a.id });
    }
    if (!has(a.confirms) && !has(a.contradicts)) untested.push(a);
  }

  // За
  let forClaim = null;
  if (S.for.people > 0) {
    const share = questionComplete ? ` из ${total} авторов (${pct(S.for.people, total)}%)` : ' среди разобранных отзывов';
    forClaim = add('for', 'fact', 'reviews', `За возможность «${feature}»: ${people(S.for.people)}${share}.`,
      { people: S.for.people, evidence: firstOfEach(S.for.persons), linkTitle: 'Кто просит' });
  }
  let anonForClaim = null;
  if (S.for.anonReviews > 0) {
    anonForClaim = add('for', 'fact', 'reviews', `Без автора: ещё ${requestsWord(S.for.anonReviews)} «за». В число людей не включено.`,
      { anon: S.for.anonReviews, evidence: every(S.for.anon), linkTitle: 'Без автора' });
  }
  if (questionComplete && !S.for.reviews && !S.mixed.people) add('for', 'fact', 'derived', 'В проверенных отзывах никто явно не попросил эту возможность.');
  if (agg.loudest && agg.loudest.share >= 0.25) {
    add('for', 'fact', 'reviews',
      `${reviewsWord(agg.loudest.reviews)} из ${agg.loudest.ofReviews} «за» написал один человек (${agg.loudest.author}). В подсчёте он учтён один раз.`,
      { people: 1, evidence: every(agg.loudest.items) });
  }
  if (questionComplete && agg.timeline?.prior.count && agg.timeline.later.count && S.for.people > 0) {
    const { prior, later } = agg.timeline;
    const span = (w) => `${ruDate(w.first)} — ${ruDate(w.last)}, ${reviewsWord(w.count)}`;
    add('for', 'fact', 'reviews',
      `«За» до указанной даты — ${people(prior.persons.length)} (${span(prior)}), с этой даты — ${people(later.persons.length)} (${span(later)}). Один автор может входить в оба периода.`,
      { evidence: [...firstOfEach(prior.persons), ...firstOfEach(later.persons)] });
  }

  // Против и другие причины
  let contra = 0;
  let againstClaim = null;
  if (S.against.people > 0 || S.against.anonReviews > 0) {
    contra++;
    againstClaim = add('against', 'fact', 'reviews', `Назвали возможность ненужной или нежелательной — ${countPhrase(S.against)}.`,
      { people: S.against.people, anon: S.against.anonReviews, evidence: groupEvidence(S.against), linkTitle: 'Кому не нужна' });
  }
  let conditionClaim = null;
  if (S.conditional_against.reviews) {
    contra++;
    const g = S.conditional_against;
    conditionClaim = add('against', 'fact', 'reviews', `Возражают при определённых условиях — ${countPhrase(g)}.`,
      { people: g.people, anon: g.anonReviews, evidence: every([...g.persons.flatMap((p) => p.items), ...g.anon]), linkTitle: 'Условное возражение' });
  }
  let otherClaim = null;
  if (S.other_cause.people > 0 || S.other_cause.anonReviews > 0) {
    contra++;
    otherClaim = add('against', 'fact', 'reviews', `Называют другую причину той же проблемы: ${countPhrase(S.other_cause)}.`,
      { people: S.other_cause.people, anon: S.other_cause.anonReviews, evidence: groupEvidence(S.other_cause), linkTitle: 'Другая причина' });
  }
  let mixedClaim = null;
  if (S.mixed.people > 0) {
    contra++;
    mixedClaim = add('against', 'fact', 'reviews', `Высказывались и за, и против: ${people(S.mixed.people)}.`,
      { people: S.mixed.people, evidence: every(S.mixed.persons.flatMap((p) => p.items)), linkTitle: 'Смешанная позиция' });
  }
  if (questionComplete && !contra) add('against', 'fact', 'derived', 'Противоречащие примеры в загруженных отзывах не найдены.');

  // Метрики
  const link = linkToMetrics(agg, funnel);
  const linkClaims = [];
  if (funnel?.lowest) {
    add('metrics', 'fact', 'metrics',
      `Самая низкая конверсия в периоде ${funnel.lowest.period}: «${funnel.lowest.from} → ${funnel.lowest.to}», ${rate(funnel.lowest.rate)}.`,
      { refs: funnel.lowest.refs });
  }
  if (funnel?.biggestFall) {
    const b = funnel.biggestFall;
    add('metrics', 'fact', 'metrics',
      `С ${b.first} по ${b.last} сильнее всего упал переход «${b.from} → ${b.to}»: с ${rate(b.rateFirst)} до ${rate(b.rateLast)} (${points(b.delta)}).`,
      { refs: b.refs });
  }
  for (const step of link.steps) {
    if (!step.for.people && !step.other_cause.people) continue;
    const claim = add('metrics', 'fact', 'reviews',
      `На шаге «${step.step}» о нехватке возможности «${feature}» ${verb(step.for.people, 'говорит', 'говорят')} ${people(step.for.people)}, другую причину ${verb(step.other_cause.people, 'называет', 'называют')} ${people(step.other_cause.people)}. Подсчёт по всем датам отзывов.`,
      { linkTitle: step.step, evidence: [...firstOfEach(step.for.persons), ...firstOfEach(step.other_cause.persons)] });
    linkClaims.push(claim.id);
  }

  // Чего не хватает
  if (link.status === 'no_metrics') {
    const text = funnel ? 'В таблице метрик нет пригодных переходов. Проверьте значения и полноту периодов.'
      : 'Нет таблицы метрик по шагам: нельзя проверить, видна ли проблема в действиях пользователей.';
    add('gaps', 'gap', 'derived', text);
  } else {
    if (funnel.periods.length < 2) add('gaps', 'gap', 'derived', 'Метрики за один период: изменение увидеть нельзя.');
    if (link.status === 'no_link') {
      add('gaps', 'gap', 'derived', `Для перехода «${link.transition.from} → ${link.transition.to}» нужны отзывы с явной привязкой к шагу и периоду.`,
        { synthetic: metricsSynthetic });
    }
    if (link.status === 'split' || link.status === 'other') {
      add('gaps', 'gap', 'derived', 'В отзывах на шагах перехода есть альтернативное объяснение. Нужна разбивка ухода по шагу, периоду и причине.',
        { basedOn: linkClaims, synthetic: metricsSynthetic });
    }
  }
  if (anonForClaim) {
    add('gaps', 'gap', 'derived', `Обращения «за» без автора (${S.for.anonReviews}): неизвестно, новые это люди или те же.`, { basedOn: [anonForClaim.id] });
  }
  if (mixedClaim) {
    add('gaps', 'gap', 'derived', `Высказывались и за, и против (${people(S.mixed.people)}): стоит уточнить обстоятельства.`, { basedOn: [mixedClaim.id] });
  }
  for (const a of untested) {
    const text = validation?.unresolved ? 'проверенных отметок пока нет' : 'отзывов нет, проверить нечем';
    add('gaps', 'gap', 'derived', `Допущение «${a.text}» — ${text}.`, { assumption: a.id });
  }
  if (agg.ratings && agg.ratings.rated >= 10 && agg.ratings.lowestShare >= 0.5) {
    add('gaps', 'gap', 'derived', `${pct(agg.ratings.lowest, agg.ratings.rated)}% отзывов — с минимальной оценкой: источник смещён к жалобам. Числа показывают, что встречается в отзывах, а не долю клиентов.`);
  }
  if (validation && validation.unresolved > 0) {
    add('gaps', 'gap', 'derived', `Отзывов с метками, не прошедшими проверку, или без меток: ${validation.unresolved}. Такие метки в подсчёт не вошли.`);
  }
  if (!questionComplete) {
    add('gaps', 'gap', 'derived', `По вопросу проверено отзывов: ${validation.processed} из ${agg.people.reviews}.`);
  }
  if (!agg.sufficient) {
    add('gaps', 'gap', 'derived', `По вопросу высказались ${people(agg.relevantPeople)} при пороге ${agg.minPeople}. Для решения нужны отзывы других авторов по тому же вопросу.`);
  } else if (S.for.people > 0 && S.for.people < agg.minPeople) {
    add('gaps', 'gap', 'derived', 'Чтобы оценить, насколько распространена потребность, спросить других клиентов, сталкивавшихся с этой проблемой, какой вариант они выбрали бы и почему.', { basedOn: [forClaim.id] });
  }

  // Вывод и гипотеза — трактовка, не факт
  const code = decide(agg);
  const f = S.for.people;
  const a = S.against.people;
  const o = S.other_cause.people;
  const support = `За возможность «${feature}» ${verb(f, 'высказался', 'высказались')} ${people(f)}.`;
  let verdictText = {
    signal: `${support} Имеет смысл проверить интерес на прототипе.`,
    qualified: `${support} Стоит проверить отдельный вариант с учётом условий клиентов.`,
    contested: `${support} Мнения расходятся. Стоит проверить, кому подойдёт такой вариант.`,
    limited: `${support} Для решения о запуске данных пока мало (рабочий порог — ${agg.minPeople} сторонников).`,
    no_signal: `Среди авторов с известным именем никто не высказался однозначно за возможность «${feature}».`,
    insufficient: `${f ? support + ' ' : ''}По вопросу высказались ${people(agg.relevantPeople)} при пороге ${agg.minPeople}. Для решения данных пока мало.`,
  }[code];
  if (a) verdictText += ` Ещё ${people(a)} ${verb(a, 'считает', 'считают')} её ненужной или нежелательной.`;
  if (conditionClaim) verdictText += ` Условное возражение (${countPhrase(S.conditional_against)}) — ${quotation(conditionClaim.evidence[0].quote)}.`;
  if (o) verdictText += ` Другую причину той же проблемы ${verb(o, 'называет', 'называют')} ${people(o)}.`;
  if (!f && S.mixed.people) verdictText += ` Смешанную позицию ${verb(S.mixed.people, 'выразил', 'выразили')} ${people(S.mixed.people)}.`;
  if (S.for.anonReviews) verdictText += ` Есть ещё ${requestsWord(S.for.anonReviews)} в поддержку без имени автора.`;
  if (!questionComplete) {
    verdictText = validation.processed
      ? `Разобрана часть выборки (${validation.processed} из ${agg.people.reviews} отзывов). ${verdictText}`
      : 'Отзывов с проверенной отметкой по вопросу пока нет. Вывод отложен.';
  }
  const based = [forClaim, anonForClaim, againstClaim, conditionClaim, otherClaim, mixedClaim].filter(Boolean).map((c) => c.id);

  if (['signal', 'qualified', 'contested', 'limited'].includes(code)) {
    let text = conditionClaim
      ? `Проверить «${feature}» как отдельный вариант с сохранением действующих условий. Показать оба варианта сторонникам и тем, у кого есть возражения. Измерить долю выбравших каждый вариант. Учесть оговорку из отзыва — ${quotation(conditionClaim.evidence[0].quote)}.`
      : `Проверить интерес к возможности «${feature}» у пользователей, описавших связанную проблему. Показать вариант и измерить долю участников, которые им воспользуются.`;
    if (link.transition) text += ` Отдельно измерить переход «${link.transition.from} → ${link.transition.to}» до и после.`;
    if (link.status === 'split' || link.status === 'other') text += ' Спросить тех, кто остановился на этом шаге, что им помешало продолжить.';
    add('hypothesis', 'reading', 'derived', text, { basedOn: [...based, ...linkClaims], synthetic: metricsSynthetic && Boolean(link.transition) });
  }

  return {
    status: code,
    verdict: { code, text: verdictText, kind: 'reading', basedOn: based },
    link: { status: link.status, from: link.transition?.from ?? null, to: link.transition?.to ?? null },
    claims,
    sections: SECTIONS.map(([key, title]) => ({ key, title, claims: claims.filter((c) => c.section === key) })).filter((s) => s.claims.length),
  };
}

const KIND_MARK = { recorded: 'записано', fact: 'факт', gap: 'пробел', reading: 'трактовка' };

export function memoToText(memo) {
  const out = [`Вывод (трактовка): ${memo.verdict.text}`, ''];
  for (const s of memo.sections) {
    out.push(s.title.toUpperCase());
    for (const c of s.claims) {
      out.push(`- [${KIND_MARK[c.kind]}${c.synthetic ? ', метрики вымышлены' : ''}] ${c.text}`);
      for (const e of c.evidence ?? []) {
        out.push(`    строка ${e.row}${e.author ? `, ${e.author}` : ''}: «${e.quote}»${e.more ? ` (+${e.more})` : ''}${e.url ? ` — ${e.url}` : ''}`);
      }
      for (const r of c.refs ?? []) out.push(`    метрики, строка ${r.row}: ${r.step}, ${r.period} = ${r.value}`);
    }
    out.push('');
  }
  return out.join('\n');
}
