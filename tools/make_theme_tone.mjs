// Тон клиентов по темам вне видения (theme_tone.json): жалоба или похвала по каждой цитате темы.
// Ответ модели проверяет сборка примеров (attachThemeTone).
// Запуск: node tools/make_theme_tone.mjs <id> [<id> …]

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { askThemeTone } from './engine.mjs';
import { askModel } from './model_claude_code.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
for (const id of process.argv.slice(2)) {
  const example = JSON.parse(readFileSync(join(root, 'app', 'demo', 'radar', `${id}.json`), 'utf8'));
  try {
    const tone = await askThemeTone(example, { ask: askModel });
    writeFileSync(join(root, 'data', 'examples', id, 'theme_tone.json'), `${JSON.stringify(tone.raw, null, 1)}\n`);
    const quotes = (example.outside ?? []).reduce((n, t) => n + t.items.length, 0);
    console.log(`${id}: цитат по темам ${quotes}, отметок тона от модели ${tone.raw.length}`);
  } catch (e) {
    console.log(`${id}: не выполнено — ${e.message}`);
  }
}
