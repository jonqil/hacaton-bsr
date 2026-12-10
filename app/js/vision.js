// Видение продукта: задание модели на выделение допущений и проверка её ответа.
// Пользователь правит и подтверждает результат до разбора отзывов.

import { normText } from './text.js';

export const MIN_ASSUMPTIONS = 3;
export const MAX_ASSUMPTIONS = 7;

export const VISION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['product', 'audience', 'job', 'assumptions', 'suggested'],
  properties: {
    product: { type: 'string' },
    audience: { type: 'string' },
    job: { type: 'string' },
    assumptions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['text', 'quote'],
        properties: { text: { type: 'string' }, quote: { type: 'string' } },
      },
    },
    suggested: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['text'],
        properties: { text: { type: 'string' } },
      },
    },
  },
};

export function buildVisionInstructions() {
  return `Ниже документ с видением продукта. Команда хочет сверить его с отзывами пользователей, поэтому из документа нужно выделить то, что отзывами можно проверить.

Верни:

product — название продукта, как в документе.
audience — для кого продукт, одной фразой, словами документа.
job — какую задачу пользователя он решает, одной фразой, словами документа.

assumptions — от ${MIN_ASSUMPTIONS} до ${MAX_ASSUMPTIONS} допущений, на которых держится видение. Каждое допущение:
- одно утверждение о поведении или опыте пользователя, без «и» между двумя разными мыслями;
- такое, что отдельный отзыв может его подтвердить или опровергнуть («Заказ доставляют на следующий день»), а не оценка в целом («Главная ценность — скорость»);
- взято из документа, а не добавлено от себя.
Для каждого допущения приведи quote — дословный фрагмент документа, из которого оно следует.

Если в документе меньше ${MIN_ASSUMPTIONS} проверяемых допущений, верни в assumptions столько, сколько есть: приписывать документу то, чего в нём нет, нельзя.

suggested — допущения, которых в документе нет, но без которых такой продукт обычно не работает. Нужны, когда документ короткий. Те же требования к формулировке, цитата не нужна. Пользователь увидит их с пометкой «предложено, в документе нет» и сам решит, брать ли. Не больше ${MAX_ASSUMPTIONS}; пустой список, если в документе допущений достаточно.`;
}

// Допущение без дословной опоры в документе отбрасывается, как и метка без цитаты.
export function checkVision(raw, documentText) {
  const doc = normText(documentText);
  const problems = [];
  const assumptions = [];
  for (const a of raw?.assumptions ?? []) {
    const text = normText(a?.text);
    const quote = normText(a?.quote);
    if (!text) continue;
    if (quote.length < 8 || !doc.includes(quote)) {
      problems.push(`Допущение «${text}» не подтверждено дословной цитатой из документа и отброшено.`);
      continue;
    }
    assumptions.push({ id: `A${assumptions.length + 1}`, text, quote });
    if (assumptions.length === MAX_ASSUMPTIONS) break;
  }
  // Предложенные допущения в видение не входят: их включает только пользователь.
  const known = new Set(assumptions.map((a) => a.text.toLowerCase()));
  const suggested = [];
  for (const s of raw?.suggested ?? []) {
    const text = normText(s?.text);
    if (!text || known.has(text.toLowerCase())) continue;
    known.add(text.toLowerCase());
    suggested.push({ text, origin: 'suggested' });
    if (suggested.length === MAX_ASSUMPTIONS) break;
  }
  if (assumptions.length < MIN_ASSUMPTIONS) {
    problems.push(`В документе найдено проверяемых допущений: ${assumptions.length} — меньше ${MIN_ASSUMPTIONS}. Выберите из предложенных или допишите вручную.`);
  }
  return {
    vision: {
      product: normText(raw?.product),
      audience: normText(raw?.audience),
      job: normText(raw?.job),
      assumptions,
    },
    suggested,
    problems,
  };
}
