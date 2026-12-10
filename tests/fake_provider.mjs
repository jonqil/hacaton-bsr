// Подставной поставщик модели: проверка интерфейса без обращения к модели.
// Запуск: node tools/serve.mjs 4174 tests/fake_provider.mjs
// Все ответы помечены как тестовые и к настоящим отзывам отношения не имеют.

export const MODEL = 'подставная модель';
export const PROVIDER = 'тестовый поставщик';
export const authStatus = async () => ({ installed: true, loggedIn: true });

const wait = (ms, signal) => new Promise((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(timer); reject(Object.assign(new Error('Разбор остановлен.'), { code: 'cancelled' })); }, { once: true });
});

export async function askModel({ schema, prompt, web, onActivity, signal }) {
  const kind = ['mentions', 'labels', 'competitors', 'hypotheses', 'themes', 'themeHypotheses', 'themeCompetitors', 'themeTone', 'checks', 'targetVision'].find((k) => k in schema.properties) ?? 'premises';
  if (web) {
    for (const [tool, value] of [['search', `тестовый запрос: ${kind}`], ['fetch', 'https://example.org/reviews/page-1'], ['fetch', 'https://example.org/reviews/page-2']]) {
      await wait(900, signal);
      onActivity?.(tool === 'search' ? { tool, query: value } : { tool, url: value });
    }
  }
  await wait(1200, signal);

  if (kind === 'premises') {
    const vision = (prompt.match(/«««\n([\s\S]*?)\n»»»/)?.[1] ?? '').replace(/\s+/g, ' ').trim();
    const sentences = vision.split(/(?<=[.!?])\s+/).map((s) => s.replace(/[.!?]+$/, '').trim()).filter((s) => s.length >= 12).slice(0, 3);
    return { model: MODEL, data: { product: 'Тестовый продукт', premises: sentences.map((s, i) => ({ text: `Клиенту важно (тест): ${s.slice(0, 80)}`, quote: s, kind: ['need', 'ease', 'value'][i % 3], critical: 3 - (i % 3) })) } };
  }
  if (kind === 'mentions') {
    return { model: MODEL, data: { mentions: [
      { text: 'Тестовое упоминание: пользуюсь каждый день, всё устраивает и работает быстро.', author: 'Тест Первый', date: '2026-10-01', source: 'Тестовая площадка', url: 'https://example.org/reviews/1' },
      { text: 'Тестовое упоминание: обещали удобство, а на деле приходится звонить в поддержку.', author: 'Тест Второй', date: '2026-10-12', source: 'Тестовая площадка', url: 'https://example.org/reviews/2' },
      { text: 'Тестовое упоминание: не понял условий, пришлось звонить в поддержку дважды.', author: 'Тест Третий', date: '2026-11-03', source: 'Тестовый форум', url: 'https://example.org/forum/3' },
      { text: 'Тестовое упоминание: сначала было неудобно, потом разобрался, теперь всё устраивает.', author: 'Тест Четвёртый', date: '2026-11-20', source: 'Тестовый форум', url: 'https://example.org/forum/4' },
    ] } };
  }
  if (kind === 'labels') {
    return { model: MODEL, data: { labels: [
      { mention: 1, premise: 'P1', stance: 'confirms', quote: 'всё устраивает и работает быстро' },
      { mention: 2, premise: 'P1', stance: 'contradicts', quote: 'приходится звонить в поддержку' },
      { mention: 3, premise: 'P1', stance: 'contradicts', quote: 'пришлось звонить в поддержку дважды' },
      { mention: 4, premise: 'P1', stance: 'contradicts', quote: 'сначала было неудобно' },
      { mention: 4, premise: 'P2', stance: 'confirms', quote: 'теперь всё устраивает' },
      { mention: 2, premise: 'P2', stance: 'confirms', quote: 'этой цитаты в упоминании нет' },
    ] } };
  }
  if (kind === 'targetVision') {
    // Вставка — после последних слов первого предложения видения; тема — отдельным предложением в конец.
    const vision = (prompt.match(/«««\n([\s\S]*?)\n»»»/)?.[1] ?? '').replace(/\s+/g, ' ').trim();
    const first = (vision.split(/(?<=[.!?])\s+/)[0] ?? '').replace(/[.!?]+$/, '');
    const anchor = first.split(' ').slice(-2).join(' ');
    return { model: MODEL, data: { targetVision: [
      { kind: 'change', premise: 'P1', theme: 0, anchor, text: 'и без звонка в поддержку', claim: 'Клиентам нужна помощь без звонка в поддержку' },
      { kind: 'add', premise: '', theme: 1, anchor: '', text: 'Клиенты находят ответ сами и не звонят в поддержку', claim: 'Клиенту нужно находить ответ самому' },
    ] } };
  }
  if (kind === 'themeCompetitors') {
    return { model: MODEL, data: { themeCompetitors: [{ theme: 'Звонки в поддержку (тест)', competitor: 1, quote: 'Тестовое предложение' }] } };
  }
  if (kind === 'themeTone') {
    return { model: MODEL, data: { themeTone: [{ theme: 1, quote: 1, tone: 'complaint' }, { theme: 1, quote: 2, tone: 'complaint' }, { theme: 1, quote: 3, tone: 'complaint' }] } };
  }
  if (kind === 'checks') {
    const ids = [...prompt.matchAll(/\b(P\d+)\b/g)].map((m) => m[1]);
    return { model: MODEL, data: { checks: [...new Set(ids)].map((premise) => ({ premise, how: 'Опросить клиентов (тест) о том, как они пользуются продуктом', ask: 'Как вы пользуетесь этим (тест)?' })) } };
  }
  if (kind === 'themeHypotheses') {
    return { model: MODEL, data: { themeHypotheses: [{ theme: 'Звонки в поддержку (тест)', text: 'Тестовая гипотеза: клиенты не находят ответ сами и звонят', action: 'Добавить ответы на частые вопросы в приложение (тест)', test: 'Сравнить число звонков до и после (тест)' }] } };
  }
  if (kind === 'themes') {
    return { model: MODEL, data: { themes: [
      { title: 'Звонки в поддержку (тест)', items: [
        { mention: 2, quote: 'приходится звонить в поддержку' },
        { mention: 3, quote: 'пришлось звонить в поддержку дважды' },
        { mention: 4, quote: 'сначала было неудобно' },
      ] },
    ] } };
  }
  if (kind === 'hypotheses') {
    return { model: MODEL, data: { hypotheses: [
      { premise: 'P1', text: 'Тестовая гипотеза: клиентам нужна помощь без звонка в поддержку', action: 'Добавить подсказки на экране оформления (тест)', test: 'Показать прототип десяти новым клиентам (тест)', basis: [2, 3, 4] },
    ] } };
  }
  return { model: MODEL, data: { competitors: [
    { name: 'Тестовый конкурент', product: 'Тестовый продукт конкурента', url: 'https://example.com/product', offer: 'Тестовое предложение: то же самое без звонков в поддержку.', touches: [{ premise: 'P2', note: 'Тестовая пометка.' }] },
  ] } };
}
