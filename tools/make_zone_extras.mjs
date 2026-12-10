// Данные для радара с кольцами: есть ли темы вне видения у конкурентов (theme_competitors.json)
// и как проверить предпосылки без данных (checks.json). Ответы модели проверяет сборка примеров.
// Запуск: node tools/make_zone_extras.mjs <id> [<id> …]

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { askChecks, askThemeCompetitors } from './engine.mjs';
import { askModel } from './model_claude_code.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
for (const id of process.argv.slice(2)) {
  const example = JSON.parse(readFileSync(join(root, 'app', 'demo', 'radar', `${id}.json`), 'utf8'));
  try {
    const [rivals, checks] = await Promise.all([askThemeCompetitors(example, { ask: askModel }), askChecks(example, { ask: askModel })]);
    writeFileSync(join(root, 'data', 'examples', id, 'theme_competitors.json'), `${JSON.stringify(rivals.raw, null, 1)}\n`);
    writeFileSync(join(root, 'data', 'examples', id, 'checks.json'), `${JSON.stringify(checks.raw, null, 1)}\n`);
    console.log(`${id}: отметок «тема у конкурента» от модели ${rivals.raw.length}, способов проверки ${checks.raw.length}`);
  } catch (e) {
    console.log(`${id}: не выполнено — ${e.message}`);
  }
}
