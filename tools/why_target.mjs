// Отладка целевого видения: собранный текст, что вошло, что отклонено и почему, чего не хватает.
// Запуск: node tools/why_target.mjs <id> …
import { readFileSync, existsSync } from 'node:fs';
import { attachTargetVision, targetRejections } from '../app/js/premises.js';

const words = (s) => (String(s).match(/[A-Za-zА-Яа-яЁё0-9]+/g) ?? []).length;
for (const id of process.argv.slice(2)) {
  const ex = JSON.parse(readFileSync(`app/demo/radar/${id}.json`, 'utf8'));
  const f = `data/examples/${id}/target_vision.json`;
  const raw = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : [];
  const { target } = attachTargetVision({ ...ex, problems: [] }, raw);
  const text = target.pieces.map((x) => (x.kind === 'keep' ? x.text : x.kind === 'link' ? `{${x.text}}` : `${x.lead}[${x.text}]${x.trail ?? ''}`)).join('');
  console.log(`\n${id} — ${ex.title}: слов ${words(ex.vision)} → ${words(text.replace(/[[\]{}]/g, ''))}; вставок ${target.sentences.length}, слито ${target.merged.length}, не вошло ${target.missing.length}`);
  console.log(`  ${text || '(целевого видения нет)'}`);
  for (const x of [...target.sentences, ...target.merged]) console.log(`  ${x.point} ${x.kind}: ${x.claim}`);
  for (const x of targetRejections(ex, raw)) console.log(`  ✗ ${x.edit.kind} ${x.edit.premise || (x.edit.theme ? `Т${x.edit.theme}` : '')}${x.edit.text ? ` «${x.edit.text}»` : ''} — ${x.why}`);
}
