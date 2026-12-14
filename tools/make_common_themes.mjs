// Общие темы вне видения у разных продуктов — для сводки на главной (data/common_themes.json).
// Модель группирует темы готовых разборов; сборка примеров проверяет группы (commonThemes в app/js/portfolio.js)
// и пишет app/demo/radar/portfolio.json. Запуск: node tools/make_common_themes.mjs, затем пересборка примеров.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { askCommonThemes } from './engine.mjs';
import { askModel } from './model_claude_code.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const radar = join(root, 'app', 'demo', 'radar');
const index = JSON.parse(readFileSync(join(radar, 'index.json'), 'utf8'));
const themes = [];
for (const e of index) {
  const ex = JSON.parse(readFileSync(join(radar, `${e.id}.json`), 'utf8'));
  for (const t of ex.outside ?? []) themes.push({ n: themes.length + 1, id: e.id, product: e.title, theme: t.title, people: t.people });
}
const res = await askCommonThemes(themes, { ask: askModel });
writeFileSync(join(root, 'data', 'common_themes.json'), `${JSON.stringify({ model: res.model, themes: themes.map(({ n, id, theme }) => ({ n, id, theme })), groups: res.raw }, null, 1)}\n`);
console.log(`тем ${themes.length}; групп от модели ${res.raw.length}`);
for (const g of res.raw) console.log(`  ${g.title}: ${g.members.map((n) => `${themes[n - 1]?.product ?? '?'} — ${themes[n - 1]?.theme ?? '?'}`).join('; ')}`);
