// Тип и критичность предпосылок готовых примеров — оценка модели.
// Запуск: node tools/make_traits.mjs <id> [<id> …]; ответ кладётся в data/examples/<id>/traits.json.
// Значения проверяет сборка примеров: тип — из списка KINDS, критичность — 1, 2 или 3.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { askTraits } from './engine.mjs';
import { askModel } from './model_claude_code.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
for (const id of process.argv.slice(2)) {
  const example = JSON.parse(readFileSync(join(root, 'app', 'demo', 'radar', `${id}.json`), 'utf8'));
  try {
    const { raw, model } = await askTraits(example, { ask: askModel });
    writeFileSync(join(root, 'data', 'examples', id, 'traits.json'), `${JSON.stringify(raw, null, 1)}\n`);
    console.log(`${id}: предпосылок ${example.premises.length}, оценок от модели ${raw.length}, модель ${model || '—'}`);
  } catch (e) {
    console.log(`${id}: не выполнено — ${e.message}`);
  }
}
