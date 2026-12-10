// Сверка готовых примеров со страницами-источниками: цитата из упоминания, найденного поиском, есть на своей странице.
// Таблицы, поданные файлом (Банки.ру), сверяет сборка примеров; здесь — найденное поиском.
// Запуск: node tools/check_quotes.mjs <id>[:строк таблицы] …  — упоминания с номером больше числа строк найдены поиском.
// Страница открывается один раз; клиент не выдаёт себя за браузер; закрытые страницы только перечисляются.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const norm = (s) => String(s).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;|&#160;/g, ' ').replace(/&quot;/g, '"').replace(/&laquo;/g, '«').replace(/&raquo;/g, '»').replace(/&mdash;/g, '—')
  .replace(/&ndash;/g, '–').replace(/&amp;/g, '&').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/ё/g, 'е').replace(/[«»"“”„'’]/g, '"').replace(/[–—-]/g, '-').replace(/\s+/g, ' ').toLowerCase();
const pages = new Map();
function page(url) {
  if (!pages.has(url)) {
    pages.set(url, fetch(url, { headers: { 'user-agent': 'source-check', 'accept-language': 'ru' }, signal: AbortSignal.timeout(25000) })
      .then(async (r) => (r.ok ? norm(await r.text()) : `#${r.status}`)).catch((e) => `#${e.cause?.code || e.name}`));
  }
  return pages.get(url);
}

for (const arg of process.argv.slice(2)) {
  const [id, rows = '0'] = arg.split(':');
  const ex = JSON.parse(readFileSync(join(root, 'app', 'demo', 'radar', `${id}.json`), 'utf8'));
  const marks = [...ex.premises.flatMap((p) => [...p.confirms, ...p.contradicts]), ...(ex.outside ?? []).flatMap((t) => t.items)];
  const found = [...new Map(marks.filter((m) => m.url && m.mention > Number(rows)).map((m) => [`${m.url}|${m.quote}`, m])).values()];
  let ok = 0;
  const miss = [];
  const closed = new Set();
  for (const m of found) {
    const p = await page(m.url);
    if (p.startsWith('#')) { closed.add(`${m.url} (${p.slice(1)})`); continue; }
    const q = norm(m.quote);
    if (p.includes(q) || p.includes(q.slice(0, 60))) ok += 1; else miss.push(`${m.url} — «${m.quote.slice(0, 70)}»`);
  }
  console.log(`${id}: найденных поиском цитат ${found.length}; на странице есть ${ok}; нет ${miss.length}; страница не открылась ${found.length - ok - miss.length}`);
  for (const x of miss) console.log(`   нет: ${x}`);
  for (const x of [...closed].slice(0, 5)) console.log(`   не открылась: ${x}`);
}
