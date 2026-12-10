// Формулирует гипотезы для готовых примеров: ответ модели кладётся в data/examples/<id>/hypotheses.json.
// Запуск: node tools/make_hypotheses.mjs <id> [<id> …]
// Опору каждой гипотезы проверяет сборка примеров (tools/build_examples.mjs → attachHypotheses).

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { askHypotheses } from './engine.mjs';
import { askModel } from './model_claude_code.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
for (const id of process.argv.slice(2)) {
  const example = JSON.parse(readFileSync(join(root, 'app', 'demo', 'radar', `${id}.json`), 'utf8'));
  try {
    const { raw, model, targets } = await askHypotheses(example, { ask: askModel });
    writeFileSync(join(root, 'data', 'examples', id, 'hypotheses.json'), `${JSON.stringify(raw, null, 1)}\n`);
    console.log(`${id}: спорных предпосылок с цитатами ${targets}, гипотез от модели ${raw.length}, модель ${model || '—'}`);
  } catch (e) {
    console.log(`${id}: не выполнено — ${e.message}`);
  }
}
