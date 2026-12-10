import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkVision, buildVisionInstructions, MAX_ASSUMPTIONS } from '../app/js/vision.js';

const doc = `Магазин «Полка» — для занятых горожан. Мы обещаем доставку на следующий день.
Покупатель оформляет заказ с телефона за один заход и платит сразу.`;

test('Видение: допущение без дословной цитаты из документа отбрасывается', () => {
  const raw = {
    product: 'Полка', audience: 'занятые горожане', job: 'купить для дома без магазина',
    assumptions: [
      { text: 'Заказ доставляют на следующий день', quote: 'доставку на следующий день' },
      { text: 'Заказ оформляют с телефона', quote: 'оформляет заказ с телефона за один заход' },
      { text: 'Покупатель платит сразу', quote: 'платит сразу' },
      { text: 'Покупатели любят подписку', quote: 'клиенты оформляют подписку' },
    ],
  };
  const { vision, problems } = checkVision(raw, doc);
  assert.deepEqual(vision.assumptions.map((a) => a.id), ['A1', 'A2', 'A3']);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /подписку/);
});

test('Видение: мало допущений — сообщение, лишние сверх предела обрезаются', () => {
  const few = checkVision({ assumptions: [{ text: 'Платят сразу', quote: 'платит сразу' }] }, doc);
  assert.match(few.problems.at(-1), /меньше 3/);
  const withSuggested = checkVision({
    assumptions: [{ text: 'Платят сразу', quote: 'платит сразу' }],
    suggested: [{ text: 'Платят сразу' }, { text: 'Заказ приходит целым' }, { text: '  ' }],
  }, doc);
  assert.deepEqual(withSuggested.suggested, [{ text: 'Заказ приходит целым', origin: 'suggested' }]);
  assert.equal(withSuggested.vision.assumptions.length, 1);
  assert.match(buildVisionInstructions(), /предложено, в документе нет/);
  const many = checkVision({ assumptions: Array.from({ length: 10 }, (_, i) => ({ text: `Д${i}`, quote: 'платит сразу' })) }, doc);
  assert.equal(many.vision.assumptions.length, MAX_ASSUMPTIONS);
  assert.match(buildVisionInstructions(), /от 3 до 7/);
});
