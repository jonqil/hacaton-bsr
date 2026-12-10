// Приведение загруженных таблиц к внутреннему виду. Названия столбцов ищутся по синонимам.

import { normText } from './text.js';

const SYNONYMS = {
  text: ['text', 'текст', 'отзыв', 'review', 'комментарий', 'comment', 'content', 'body', 'сообщение'],
  author: ['author', 'автор', 'user', 'пользователь', 'имя', 'name', 'user_id', 'userid', 'login', 'логин'],
  date: ['date', 'дата', 'created', 'created_at', 'time', 'время'],
  rating: ['rating', 'оценка', 'рейтинг', 'stars', 'звезды', 'звёзды', 'score'],
  url: ['url', 'ссылка', 'link', 'источник', 'source'],
  step: ['step', 'шаг', 'этап', 'stage'],
  period: ['period', 'период', 'month', 'месяц', 'week', 'неделя'],
  value: ['value', 'значение', 'users', 'пользователей', 'пользователи', 'count', 'количество'],
};

function findColumn(header, field) {
  const wanted = SYNONYMS[field];
  return header.find((h) => wanted.includes(h.toLowerCase().replace(/ё/g, 'е').trim())) ?? null;
}

// Дата в виде ГГГГ-ММ-ДД; принимает также ДД.ММ.ГГГГ. Нераспознанное — пустая строка.
export function normDate(s) {
  const v = normText(s);
  const iso = v.match(/^(\d{4})-(\d{2})-(\d{2})(?=$|[T ]\d{2}:\d{2})/);
  const ru = v.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?=$| \d{2}:\d{2})/);
  const date = iso ? iso[0] : ru && `${ru[3]}-${ru[2].padStart(2, '0')}-${ru[1].padStart(2, '0')}`;
  if (!date) return '';
  const parsed = new Date(date + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(date) ? date : '';
}

// Ссылка на исходный отзыв: только http и https, остальное отбрасывается.
export function safeUrl(s) {
  const v = normText(s);
  return /^https?:\/\/[^\s"'<>]+$/i.test(v) ? v : '';
}

export function mapReviews(parsed) {
  const problems = [];
  const col = {
    text: findColumn(parsed.header, 'text'),
    author: findColumn(parsed.header, 'author'),
    date: findColumn(parsed.header, 'date'),
    rating: findColumn(parsed.header, 'rating'),
    url: findColumn(parsed.header, 'url'),
  };
  if (!col.text) {
    return { reviews: [], problems: ['Не найден столбец с текстом отзыва. Ожидается «text», «текст» или «отзыв».'], columns: col };
  }
  if (!col.author) problems.push('Нет столбца с автором: число людей посчитать нельзя, все отзывы считаются обращениями без автора.');
  if (!col.date) problems.push('Нет столбца с датой: сравнение «до и после» недоступно.');

  const reviews = [];
  let empty = 0;
  const badDates = [];
  for (const r of parsed.rows) {
    const text = r[col.text];
    if (!normText(text)) { empty++; continue; }
    const rawDate = col.date ? r[col.date] : '';
    const date = normDate(rawDate);
    if (normText(rawDate) && !date) badDates.push(r.__line);
    reviews.push({
      id: r.__row,
      row: r.__line,
      author: col.author ? normText(r[col.author]) : '',
      date,
      rating: col.rating ? normText(r[col.rating]) : '',
      url: col.url ? safeUrl(r[col.url]) : '',
      text,
    });
  }
  if (empty) problems.push(`Пропущено строк без текста: ${empty}.`);
  if (badDates.length) problems.push(`Не распознана дата в строках: ${badDates.join(', ')}.`);
  return { reviews, problems, columns: col };
}

export function mapMetrics(parsed) {
  const problems = [];
  const col = {
    step: findColumn(parsed.header, 'step'),
    period: findColumn(parsed.header, 'period'),
    value: findColumn(parsed.header, 'value'),
  };
  const missing = Object.entries(col).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) {
    return { metrics: [], problems: [`В таблице метрик не найдены столбцы: ${missing.join(', ')}. Ожидаются «шаг», «период», «значение».`], columns: col };
  }
  const metrics = [];
  const cells = new Map();
  for (const r of parsed.rows) {
    const step = normText(r[col.step]);
    const period = normText(r[col.period]);
    if (!step) {
      problems.push(`Строка ${r.__line}: не указан шаг.`);
      continue;
    }
    const raw = r[col.value].replace(/\s/g, '');
    const value = /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : null;
    if (value === null) problems.push(`Строка ${r.__line}: укажите целое неотрицательное число пользователей.`);
    const key = JSON.stringify([period, step]);
    const previous = cells.get(key);
    if (previous) {
      previous.value = null;
      problems.push(`Строки ${previous.row} и ${r.__line}: повторяются шаг и период. Значение исключено из расчёта.`);
      continue;
    }
    const metric = { row: r.__line, step, period, value };
    cells.set(key, metric);
    metrics.push(metric);
  }
  return { metrics, problems, columns: col };
}
