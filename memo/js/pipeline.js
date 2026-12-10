// Сквозной разбор: таблицы → проверка разметки → счётчики → записка.
// Разметка приходит снаружи (от модели или из готового файла); здесь модель не вызывается.

import { parseCsv } from '../../app/js/csv.js';
import { mapReviews, mapMetrics } from '../../app/js/tables.js';
import { buildFunnel } from './metrics.js';
import { validateLabels } from '../../app/js/labels.js';
import { aggregate } from './aggregate.js';
import { buildMemo } from './memo.js';

export function loadTables({ reviewsCsv, metricsCsv = '' }) {
  const r = mapReviews(parseCsv(reviewsCsv));
  const m = metricsCsv.trim() ? mapMetrics(parseCsv(metricsCsv)) : { metrics: [], problems: [] };
  const funnel = buildFunnel(m.metrics);
  return { reviews: r.reviews, metrics: m.metrics, problems: [...r.problems, ...m.problems, ...(funnel?.problems ?? [])], funnel };
}

export function analyze({ vision, question, reviewsCsv, metricsCsv = '', labels, minPeople = 5, metricsSynthetic = false }) {
  const tables = loadTables({ reviewsCsv, metricsCsv });
  const validation = validateLabels({ reviews: tables.reviews, labels, vision, steps: tables.funnel?.steps ?? [] });
  const agg = aggregate({ reviews: tables.reviews, labels: validation.valid, vision, question, minPeople });
  const memo = buildMemo({ vision, question, agg, funnel: tables.funnel, validation, metricsSynthetic });
  return { ...tables, validation, agg, memo };
}
