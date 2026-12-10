// Проверка разметки отзывов. Разметку даёт модель; в записку попадает только то, что прошло проверку.
//
// Метка: { id, relevant, stance, quote, step, assumptions: [{ id, stance, quote }] }
//   stance вопроса:    'for' | 'against' | 'conditional_against' | 'other_cause' | null
//   stance допущения:  'confirms' | 'contradicts'
//
// Части метки проверяются независимо: негодная цитата по вопросу не отменяет
// годную отметку о допущении, и наоборот.

export const STANCES = ['for', 'against', 'conditional_against', 'other_cause'];
export const ASSUMPTION_STANCES = ['confirms', 'contradicts'];
export const MIN_QUOTE = 8;

export function quoteIsExact(reviewText, quote) {
  return typeof quote === 'string' && quote.trim().length >= MIN_QUOTE && reviewText.includes(quote);
}

export function validateLabels({ reviews, labels, vision = { assumptions: [] }, steps = [] }) {
  const byId = new Map(reviews.map((r) => [r.id, r]));
  const assumptionIds = new Set((vision.assumptions ?? []).map((a) => a.id));
  const stepSet = new Set(steps);
  const seen = new Set();
  const processed = new Set();
  const valid = [];
  const rejected = [];
  const reject = (id, part, reason) => rejected.push({ id, part, reason });

  if (labels != null && !Array.isArray(labels)) reject(null, 'label', 'ожидается список меток');
  for (const raw of Array.isArray(labels) ? labels : []) {
    const id = raw?.id;
    const review = byId.get(id);
    if (!review) { reject(id, 'label', 'нет отзыва с таким номером'); continue; }
    if (seen.has(id)) { reject(id, 'label', 'повторная метка'); continue; }
    seen.add(id);

    let question = null;
    if (typeof raw.relevant !== 'boolean') {
      reject(id, 'question', 'признак отношения к вопросу должен быть логическим значением');
    } else if (raw.relevant) {
      if (!STANCES.includes(raw.stance)) reject(id, 'question', 'отзыв отмечен как относящийся к вопросу, но позиция не указана');
      else if (!quoteIsExact(review.text, raw.quote)) reject(id, 'question', 'цитата не найдена в тексте отзыва дословно');
      else {
        const step = raw.step ?? null;
        if (step !== null && !stepSet.has(step)) reject(id, 'step', 'неизвестный шаг воронки');
        question = { stance: raw.stance, quote: raw.quote, step: stepSet.has(step) ? step : null };
        processed.add(id);
      }
    } else if (raw.stance != null) {
      reject(id, 'question', 'позиция указана у отзыва, не относящегося к вопросу');
    } else {
      processed.add(id);
    }

    const assumptions = [];
    const seenAssumptions = new Set();
    if (raw.assumptions != null && !Array.isArray(raw.assumptions)) reject(id, 'assumption', 'ожидается список допущений');
    for (const a of Array.isArray(raw.assumptions) ? raw.assumptions : []) {
      if (!assumptionIds.has(a?.id)) reject(id, 'assumption', 'ссылка на несуществующее допущение');
      else if (seenAssumptions.has(a.id)) reject(id, 'assumption', 'допущение указано дважды');
      else if (!ASSUMPTION_STANCES.includes(a.stance)) reject(id, 'assumption', 'не указано, подтверждает отзыв допущение или противоречит');
      else if (!quoteIsExact(review.text, a.quote)) reject(id, 'assumption', 'цитата не найдена в тексте отзыва дословно');
      else {
        seenAssumptions.add(a.id);
        assumptions.push({ id: a.id, stance: a.stance, quote: a.quote });
      }
    }

    valid.push({
      id,
      relevant: question !== null,
      stance: question?.stance ?? null,
      quote: question?.quote ?? '',
      step: question?.step ?? null,
      assumptions,
    });
  }

  const missing = reviews.filter((r) => !seen.has(r.id)).map((r) => r.id);
  const unresolved = new Set([...rejected.filter((r) => byId.has(r.id)).map((r) => r.id), ...missing]).size;
  return { valid, rejected, missing, unresolved, processed: processed.size };
}
