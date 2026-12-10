// Целевое видение для готового примера (target_vision.json): исходный текст видения и короткие вставки в него.
// Модель пишет вставки и связки; место, длину и слова сверх видения и гипотезы проверяет сборка примеров.
// Запуск: node tools/make_target_vision.mjs <id> [<id> …]

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { askTargetVision } from './engine.mjs';
import { betterTarget, targetRejections } from '../app/js/premises.js';
import { askModel } from './model_claude_code.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
for (const id of process.argv.slice(2)) {
  const example = JSON.parse(readFileSync(join(root, 'app', 'demo', 'radar', `${id}.json`), 'utf8'));
  try {
    const res = await askTargetVision(example, { ask: askModel });
    // Второй заход: не прошедшие проверку правки модель переформулирует по причине отказа.
    const refused = targetRejections(example, res.raw);
    const again = refused.length ? await askTargetVision(example, { ask: askModel, feedback: refused }) : { raw: [] };
    // Второй заход присылает видение целиком; берётся заход, где принятых правок больше.
    const raw = betterTarget(example, res.raw, again.raw);
    writeFileSync(join(root, 'data', 'examples', id, 'target_vision.json'), `${JSON.stringify(raw, null, 1)}\n`);
    const left = targetRejections(example, raw);
    console.log(`${id}: записей от модели ${res.raw.length}, замечаний ${refused.length}; второй заход — записей ${again.raw.length}; осталось замечаний ${left.length}`);
    for (const x of left) console.log(`   ${x.edit.kind} ${x.edit.premise || (x.edit.theme ? `Т${x.edit.theme}` : '')}${x.edit.text ? ` «${x.edit.text}»` : ''} — ${x.why}`);
  } catch (e) {
    console.log(`${id}: не выполнено — ${e.message}`);
  }
}
