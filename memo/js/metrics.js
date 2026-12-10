// Воронка по шагам: конверсия между соседними шагами в каждом периоде.
// Шаги идут в порядке первого появления. Сравниваются только периоды одного масштаба.
import { normDate } from '../../app/js/tables.js';

function periodKind(period) {
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return 'month';
  if (/^\d{4}-\d{2}-\d{2}$/.test(period) && normDate(period) === period) return 'day';
  if (/^\d{4}-W(0[1-9]|[1-4]\d|5[0-2])$/.test(period)) return 'week';
  if (/^\d{4}-W53$/.test(period)) {
    const year = period.slice(0, 4);
    // В году 53 недели ISO, если на четверг приходится 1 января или 31 декабря.
    if (['01-01', '12-31'].some((day) => new Date(`${year}-${day}T00:00:00Z`).getUTCDay() === 4)) return 'week';
  }
  return null;
}

export function buildFunnel(metrics) {
  if (!metrics?.length) return null;
  const steps = [];
  const periods = [];
  const cell = new Map();
  const problems = [];
  let granularity;
  for (const m of metrics) {
    const kind = periodKind(m.period);
    if (!kind) {
      throw new Error(`Строка ${m.row} таблицы метрик. Период «${m.period || 'пусто'}» не распознан. Укажите месяц в формате ГГГГ-ММ, например 2026-09. Для дневных и недельных данных используйте ГГГГ-ММ-ДД или ГГГГ-Wнн.`);
    }
    if (granularity && kind !== granularity) {
      throw new Error(`Строка ${m.row} таблицы метрик. Период «${m.period}» отличается по длительности от остальных. Используйте один тип периодов во всей таблице.`);
    }
    granularity = kind;
    if (!steps.includes(m.step)) steps.push(m.step);
    if (!periods.includes(m.period)) periods.push(m.period);
    cell.set(JSON.stringify([m.period, m.step]), m);
  }
  periods.sort();

  const transitions = [];
  for (let i = 0; i < steps.length - 1; i++) {
    const rates = Object.create(null);
    const refs = Object.create(null);
    for (const p of periods) {
      const a = cell.get(JSON.stringify([p, steps[i]]));
      const b = cell.get(JSON.stringify([p, steps[i + 1]]));
      if (a?.value == null || b?.value == null) continue;
      if (b.value > a.value) {
        problems.push(`Строки ${a.row} и ${b.row}: пользователей на следующем шаге больше, чем на предыдущем.`);
      } else if (a.value > 0) {
        rates[p] = b.value / a.value;
        refs[p] = [a, b];
      }
    }
    transitions.push({ from: steps[i], to: steps[i + 1], rates, refs });
  }

  const last = periods[periods.length - 1];
  const first = periods[0];
  let lowest = null;
  let biggestFall = null;
  for (const t of transitions) {
    if (t.rates[last] !== undefined && (!lowest || t.rates[last] < lowest.rate)) {
      lowest = { from: t.from, to: t.to, period: last, rate: t.rates[last], refs: t.refs[last] };
    }
    if (periods.length > 1 && t.rates[first] !== undefined && t.rates[last] !== undefined) {
      const delta = t.rates[last] - t.rates[first];
      if (delta < 0 && (!biggestFall || delta < biggestFall.delta)) {
        biggestFall = {
          from: t.from, to: t.to, first, last, delta,
          rateFirst: t.rates[first], rateLast: t.rates[last],
          refs: [...t.refs[first], ...t.refs[last]],
        };
      }
    }
  }
  return { steps, periods, transitions, lowest, biggestFall, problems };
}
