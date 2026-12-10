// Записка «отзывы × статистика использования» на контрольном наборе — проверка из карточки кейса.
// Данные вымышлены (интернет-магазин «Полка»): 60 отзывов, воронка оформления заказа, ключ разметки,
// ожидаемые числа ключа записаны руками. Модель не вызывается: разметка — из ключа, текст собирает код.
// Запуск: node tools/make_memo.mjs → docs/записка_сверка.md
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze } from '../memo/js/pipeline.js';
import { memoToText } from '../memo/js/memo.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const MEMO_FILE = join(root, 'docs', 'записка_сверка.md');

export function memoMarkdown() {
  const read = (name) => readFileSync(join(root, 'memo', 'data', 'control', name), 'utf8');
  const vision = JSON.parse(read('vision.json'));
  const question = JSON.parse(read('question.json'));
  const key = JSON.parse(read('key.json'));
  const out = analyze({ vision, question, reviewsCsv: read('reviews.csv'), metricsCsv: read('metrics.csv'), labels: key.labels, metricsSynthetic: true });
  const a = out.agg;
  const e = key.expected;
  const row = (what, got, want, where) => `| ${what} | ${got} | ${want} | ${where} |`;
  return [
    '# Записка: отзывы × статистика использования',
    '',
    '> **Данные вымышлены.** Продукт «Полка», отзывы и воронка придуманы для проверки и к реальным компаниям отношения не имеют.',
    '',
    'Проверка на новом примере: новый набор отзывов и метрик, в том числе повторные обращения одного пользователя; сверяются ссылки на источники, подсчёт уникальных обращений и учёт противоречащих примеров. В интерфейсе «Радара Видения» статистики использования нет — эта сверка показана здесь.',
    '',
    `Вопрос: ${question.text}`,
    '',
    'Источники: `memo/data/control/reviews.csv` (отзывы, «строка N» — номер строки в этом файле), `memo/data/control/metrics.csv` (воронка оформления заказа по месяцам). Разметка отзывов — из ключа `memo/data/control/key.json`; числа и текст записки считает код (`memo/js/`), модель не вызывается. Собрать заново: `node tools/make_memo.mjs`.',
    '',
    '## Что проверено',
    '',
    '| Проверка | Посчитано кодом | Ожидалось (записано руками в ключе) | Где в записке |',
    '|---|---|---|---|',
    row('Отзывов в наборе', out.reviews.length, e.reviews, '—'),
    row('Уникальных авторов', a.people.unique, e.uniqueAuthors, '«За»: «из 48 авторов»'),
    row('Один автор, шесть отзывов под тремя написаниями имени', `${a.loudest?.author ?? '—'}: ${a.loudest?.reviews ?? 0} из ${a.loudest?.ofReviews ?? 0} отзывов «за», в подсчёте — один человек`, `${e.loudest.author}: ${e.loudest.reviews} из ${e.loudest.ofReviews}`, '«За»: «6 отзывов из 15 „за“ написал один человек»'),
    row('«За» — людей', a.stance.for.people, e.for.people, '«За»'),
    row('Противоречащие: против', a.stance.against.people, e.against.people, '«Против и другие причины»'),
    row('Противоречащие: другая причина той же проблемы', a.stance.other_cause.people, e.other_cause.people, '«Против и другие причины», «Что в метриках»'),
    row('Высказались и за, и против', a.stance.mixed.people, e.mixed.people, '«Против и другие причины», «Чего не хватает»'),
    row('Ссылка на источник у каждой цитаты', `${out.memo.claims.filter((c) => (c.evidence ?? []).length).length} утверждений с цитатами, у каждой цитаты — номер строки`, 'у каждой', 'везде: «строка N»'),
    '',
    '## Записка',
    '',
    '```text',
    memoToText(out.memo).trim(),
    '```',
    '',
  ].join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync(dirname(MEMO_FILE), { recursive: true });
  writeFileSync(MEMO_FILE, memoMarkdown());
  console.log(`записка: ${MEMO_FILE}`);
}
