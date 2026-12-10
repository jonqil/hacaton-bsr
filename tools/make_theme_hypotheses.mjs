// Гипотезы по темам вне видения для готовых примеров: ответ модели кладётся в
// data/examples/<id>/theme_hypotheses.json; привязку к показанным темам проверяет сборка примеров.
// Запуск: node tools/make_theme_hypotheses.mjs <id> [<id> …]

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { askThemeHypotheses } from './engine.mjs';
import { askModel } from './model_claude_code.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
for (const id of process.argv.slice(2)) {
  const example = JSON.parse(readFileSync(join(root, 'app', 'demo', 'radar', `${id}.json`), 'utf8'));
  try {
    const { raw, model } = await askThemeHypotheses(example, { ask: askModel });
    writeFileSync(join(root, 'data', 'examples', id, 'theme_hypotheses.json'), `${JSON.stringify(raw, null, 1)}\n`);
    console.log(`${id}: тем ${(example.outside ?? []).length}, гипотез от модели ${raw.length}, модель ${model || '—'}`);
  } catch (e) {
    console.log(`${id}: не выполнено — ${e.message}`);
  }
}
