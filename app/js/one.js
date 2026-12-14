// Единая версия: ввод → сборка радара на глазах → пульт на одном экране.
// Сборка показывает, что сделал сервис: фразы видения становятся точками, источники появляются
// вокруг радара, цитаты летят к предпосылкам и двигают их по кольцам. Положение точки во время
// сборки считает то же правило статуса, что и в ядре (statusByMentions); итог берётся из разбора.

import { cancelJob, engineLine, engineReady, engineStatus, readFileText, startJob, watchJob } from './engine.js';
import { CRITICAL_TITLE, KINDS, KIND_TITLE, measure, statusByMentions, zoneOf } from './premises.js';
import { ZONE_R, ZONE_TITLE, layoutZones, zoneCounts, zoneItems } from './zones.js';
import { HOME_STEPS, STEPS as DESK_STEPS, endNarrate, narrate, startTour, stopTour } from './tour.js';
import { IMPORTANCE_TITLE, dynamicsOf, editsOrder, platformsOf, premiseThen, themeThen } from './signal.js';

const query = new URLSearchParams(location.search);
import {
  STATUS_TITLE, STATUSES, byHeat, downloadText, esc, evidenceMeta, howObtained, loadExample, loadIndex, loadPortfolio,
  markedVision, mentionsWord, normText, plural, recOf, reducedMotion, ruDate, snippet,
} from './shared.js';

const app = document.getElementById('app');
const barTitle = document.getElementById('bar-title');
const barActs = document.getElementById('bar-acts');
const fx = document.getElementById('fx');
const sheet = document.getElementById('sheet');

const state = {
  view: 'start', // start | desk
  mode: 'radar', // вид пульта: radar | map
  phase: 'idle', // на пульте: waiting (идёт разбор своего видения) | building | ready
  index: [],
  ex: null,
  sel: null,
  tab: 'con',
  engine: null,
  own: { product: '', vision: '' }, // своё видение, разобранное на название и текст
  job: null,
  jobId: null,
  stopWatch: null,
  run: 0, // номер сборки: устаревшие таймеры сами останавливаются
  notice: '',
  form: { vision: '', files: [], web: true }, // files: { name, text, role }
};

const C = { x: 500, y: 320 };
const ORBIT = 286;
const VB_WIDE = [0, 0, 1000, 640];
const VB_TIGHT = [205, 25, 590, 590];
const VB_ZONES = [165, -35, 670, 670]; // радар с кольцами — с полями вокруг
const HOLD = { confirmed: 'подтверждается', question: 'под вопросом', diverges: 'расходится', nodata: 'нет данных' };
const ROLES = { vision: 'видение', mentions: 'упоминания', competitors: 'конкуренты' };
const WORDS = {
  premises: ['предпосылка', 'предпосылки', 'предпосылок'],
  mentions: ['упоминание', 'упоминания', 'упоминаний'],
  marks: ['цитата', 'цитаты', 'цитат'],
  rivals: ['конкурент', 'конкурента', 'конкурентов'],
  hyps: ['гипотеза', 'гипотезы', 'гипотез'],
  out: ['тема вне видения', 'темы вне видения', 'тем вне видения'],
};
const SLOTS = 10; // мест под сайты, которые модель читает во время разбора

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const themesOf = (ex) => ex?.outside ?? [];
const peopleWord = (n) => `${n} ${plural(n, 'человек', 'человека', 'человек')}`;
const narrow = () => window.matchMedia('(max-width: 1000px)').matches;
const $ = (id) => document.getElementById(id);
const premise = (id) => state.ex.premises.find((p) => p.id === id);
const numberOf = (id) => state.ex.premises.findIndex((p) => p.id === id) + 1;
const hypothesisOf = (ex, p) => (ex.hypotheses ?? []).find((h) => h.premise === p.id);

// ---------- Начало ----------

// Полоска на плитке примера — те же группы и цвета, что на радаре: есть в видении, надо поменять,
// нет в видении (темы от клиентов), не проверено. Длина отрезка — число тем в группе.
const BAR = [['keep', 'есть в видении'], ['change', 'надо поменять'], ['out', 'нет в видении'], ['check', 'не проверено']];
function statusBar(zones) {
  const label = BAR.filter(([k]) => zones[k]).map(([k, t]) => `${t} — ${zones[k]}`).join(', ');
  return `<span class="mini" role="img" aria-label="${esc(label)}" title="${esc(label)}">${BAR.map(([k]) => (zones[k] ? `<i class="b-${k}" style="flex:${zones[k]}"></i>` : '')).join('')}</span>`;
}

function viewStart() {
  const files = state.form.files.map((f, i) => `
    <span class="chip file">
      <button type="button" class="role" data-role="${i}" title="Сменить назначение файла">${ROLES[f.role]}</button>
      <span class="fname">${esc(f.name)}</span>
      <button type="button" class="x" data-drop="${i}" aria-label="Убрать файл ${esc(f.name)}">×</button>
    </span>`).join('');
  const examples = state.index.map((e) => `<button class="ex" data-ex="${esc(e.id)}"><b>${esc(e.title)}</b>${statusBar(e.zones)}</button>`).join('');
  return `
    <section class="start">
      <div class="hero">
      <h1>Радар Видения</h1>
      <p class="lead">Сверяет стратегическое видение продукта с голосом клиентов и рынком и предлагает скорректированное видение продукта</p>
      <form class="composer" data-form novalidate>
        <textarea data-f="vision" rows="2" aria-label="Название продукта и его видение" placeholder="Напишите название продукта и его видение">${esc(state.form.vision)}</textarea>
        <div class="composer-row">
          <label class="chip attach" title="Файл с видением, таблица упоминаний клиентов или описания конкурентов"><input type="file" multiple accept=".csv,.tsv,.txt,.md,.json" aria-label="Приложить файлы">＋ файл</label>
          ${files}
          <button type="button" class="chip toggle" data-act="web" data-needs-engine aria-pressed="${state.form.web}"${engineOff() ? ' disabled' : ''} title="Искать упоминания клиентов и продукты конкурентов в открытых источниках">поиск в сети</button>
          <span class="go-wrap" data-go-wrap>
            <button class="go" type="submit" data-go aria-describedby="go-tip"${engineOff() ? ' disabled' : ''}>Разобрать <span aria-hidden="true">→</span></button>
            <span class="go-tip" id="go-tip" role="tooltip" data-engine-note${engineOff() ? '' : ' hidden'}><b>Свой разбор недоступен</b><span>Модель не подключена — работают готовые разборы.</span><button type="button" data-act="examples">Посмотреть разобранные примеры ↓</button></span>
          </span>
        </div>
        ${state.notice ? `<p class="notice" role="status">${state.notice}</p>` : ''}
      </form>
      </div>
      <button type="button" class="tour-launch" data-act="home-tour" title="Показать по шагам, как устроен сервис">Тур по сервису</button>
      ${state.portfolio?.products?.length ? `<button type="button" class="port-launch" data-act="portfolio" title="Где видение дальше всего от клиентов и какие темы общие у разных продуктов">Сводка по ${state.portfolio.products.length} продуктам</button>` : ''}
      <div class="examples-block" id="examples">
        <div class="examples" aria-label="Готовые разборы">${examples}</div>
      </div>
    </section>`;
}

// ---------- Сцена: радар, карта, орбита, частицы ----------

const rad = (deg) => (deg * Math.PI) / 180;
// Радар: расстояние от центра — баланс «за ↔ против»; снаружи — полоса «мало данных».
const R_FOR = 64;
const R_AGAINST = 214;
const R_ZONE = 226;
const R_FEW = 244;
const R_EDGE = 262;
const radiusOf = (balance) => R_FOR + ((1 - balance) / 2) * (R_AGAINST - R_FOR);
// Карта: по горизонтали баланс, по вертикали охват.
const MAP = { x0: 300, x1: 720, y0: 110, y1: 530 };
const SECTOR = 360 / KINDS.length;
const SHIFT_ORDER = { confirmed: 0, question: 1, diverges: 2 };

let scene = null; // раскладка текущего разбора: углы, число людей, текущий счёт по предпосылкам

// У каждой предпосылки свой угол внутри сектора её типа. Тип назначает модель; без типа — первый сектор.
function layout(premises, people) {
  const angle = new Map();
  KINDS.forEach((kind, k) => {
    const mine = premises.filter((p) => (KINDS.includes(p.kind) ? p.kind : KINDS[0]) === kind);
    mine.forEach((p, j) => angle.set(p.id, -90 + SECTOR * k + 16 + ((SECTOR - 32) * (j + 0.5)) / mine.length));
  });
  return { angle, people: people || 0, counts: new Map(premises.map((p) => [p.id, { pro: 0, con: 0 }])), maxReach: 0.2, dodge: new Map() };
}

// Положение точки по текущему счёту: на радаре или на карте.
function positionOf(id) {
  const c = scene.counts.get(id);
  const m = measure(c.pro, c.con, scene.people);
  if (state.mode === 'map' && state.phase === 'ready') {
    const pad = 30;
    const x = MAP.x0 + pad + (((m.balance ?? 0) + 1) / 2) * (MAP.x1 - MAP.x0 - 2 * pad);
    const y = MAP.y1 - pad - Math.min(1, m.reach / scene.maxReach) * (MAP.y1 - MAP.y0 - 2 * pad);
    const dx = scene.dodge.get(id) ?? 0;
    return { x: +(x + dx).toFixed(1), y: +y.toFixed(1), m };
  }
  const a = rad(scene.angle.get(id));
  const r = m.enough ? radiusOf(m.balance) : R_FEW;
  return { x: +(C.x + r * Math.cos(a)).toFixed(1), y: +(C.y + r * Math.sin(a)).toFixed(1), m };
}
// Размер точки — охват: чем больше людей затронули тему, тем она крупнее.
const sizeOf = (reach) => ((11 + 16 * Math.sqrt(Math.min(reach, 0.5))) / 15).toFixed(3);

// Источники — на правой дуге, конкуренты — на левой, темы вне видения — на нижней, за краем радара.
function nodePos(kind, j, k) {
  const a = rad(kind === 'src' ? -58 + (116 * (j + 0.5)) / k : kind === 'out' ? 114 - (48 * (j + 0.5)) / k : 122 + (116 * (j + 0.5)) / k);
  return { x: +(C.x + ORBIT * Math.cos(a)).toFixed(1), y: +(C.y + ORBIT * Math.sin(a)).toFixed(1) };
}
// Точка сцены в координатах экрана.
function onScreen({ x, y }) {
  const m = $('radar').getScreenCTM();
  return { x: m.a * x + m.e, y: m.d * y + m.f };
}

function blipSvg(p, i, hidden) {
  const { x, y } = positionOf(p.id);
  return `
    <g class="pt nodata${hidden ? ' off' : ''}" data-p="${esc(p.id)}" style="transform: translate(${x}px, ${y}px)" role="button" tabindex="0" aria-label="${esc(`Предпосылка ${i + 1}: ${p.text}`)}">
      <title>${esc(p.text)}</title>
      <g class="pt-in"><g class="pt-size" style="transform: scale(${sizeOf(0)})">
        <path class="lock" d="M-36 -24 v-12 h12 M24 -36 h12 v12 M36 24 v12 h-12 M-24 36 h-12 v-12"/>
        <circle class="halo h1" r="20.5"/><circle class="halo h2" r="25"/><circle class="halo h3" r="29.5"/>
        <circle class="shape cir" r="15"/>
        <rect class="shape dia" x="-13" y="-13" width="26" height="26" rx="3" transform="rotate(45)"/>
        <path class="moved up" d="M9 -12 l5 -9 l5 9 z"/><path class="moved down" d="M9 -21 l5 9 l5 -9 z"/>
        <circle class="hyp-dot" cx="12" cy="12" r="4.5"/>
        <text>${i + 1}</text>
      </g></g>
    </g>`;
}

function nodeSvg(kind, j, k, label, count, title) {
  const { x, y } = nodePos(kind, j, k);
  const right = kind === 'src';
  // У темы вне видения подписи на сцене нет: названия длинные и стоят рядом. Название — в подсказке и в листе.
  const text = kind === 'out' ? '' : `<text x="${right ? 13 : -13}" y="4" text-anchor="${right ? 'start' : 'end'}">${esc(label)}${count ? `<tspan class="n" dx="6">${count}</tspan>` : ''}</text>`;
  return `
    <g class="node ${kind}" data-node="${kind}:${j}" transform="translate(${x} ${y})" tabindex="0" role="button" aria-label="${esc(title)}">
      <title>${esc(title)}</title>
      <circle r="${kind === 'out' ? 7 : 6}"/>
      ${text}
    </g>`;
}

function radarLayer() {
  const ring = (r, cls = '') => `<circle class="zone ${cls}" cx="${C.x}" cy="${C.y}" r="${r.toFixed(1)}"/>`;
  const zoneLabel = (r, text) => `<text class="ring-label" x="${C.x - 8}" y="${(C.y - r + 4).toFixed(1)}" text-anchor="end">${text}</text>`;
  const spokes = KINDS.map((_, k) => {
    const a = rad(-90 + SECTOR * k);
    return `<line class="spoke" x1="${C.x}" y1="${C.y}" x2="${(C.x + R_EDGE * Math.cos(a)).toFixed(1)}" y2="${(C.y + R_EDGE * Math.sin(a)).toFixed(1)}"/>`;
  }).join('');
  const sectors = KINDS.map((kind, k) => {
    const deg = -90 + SECTOR * k + 9;
    const a = rad(deg);
    const anchor = Math.cos(a) < -0.2 ? 'end' : 'start';
    return `<text class="sector-label" x="${(C.x + R_FEW * Math.cos(a)).toFixed(1)}" y="${(C.y + R_FEW * Math.sin(a) + 4).toFixed(1)}" text-anchor="${anchor}">${KIND_TITLE[kind]}</text>`;
  }).join('');
  const mid = (a, b) => (a + b) / 2;
  return `
    <g class="layer radar-layer">
      <path class="beam" d="M${C.x} ${C.y} L${(C.x + R_EDGE * Math.cos(rad(-130))).toFixed(1)} ${(C.y + R_EDGE * Math.sin(rad(-130))).toFixed(1)} A${R_EDGE} ${R_EDGE} 0 0 1 ${C.x} ${C.y - R_EDGE} Z"/>
      ${spokes}
      ${ring(radiusOf(1 / 3), 'core')}${ring(radiusOf(-1 / 3))}${ring(R_ZONE)}${ring(R_EDGE, 'few')}
      ${zoneLabel(mid(0, radiusOf(1 / 3)), 'за')}${zoneLabel(mid(radiusOf(1 / 3), radiusOf(-1 / 3)), 'поровну')}${zoneLabel(mid(radiusOf(-1 / 3), R_ZONE), 'против')}${zoneLabel(mid(R_ZONE, R_EDGE), 'мало данных')}
      ${sectors}
    </g>`;
}

function mapLayer() {
  const { x0, x1, y0, y1 } = MAP;
  const bx = (b) => (x0 + ((b + 1) / 2) * (x1 - x0)).toFixed(1);
  const my = (y0 + y1) / 2;
  return `
    <g class="layer map-layer">
      <rect class="frame" x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}"/>
      <line class="axis" x1="${bx(0)}" y1="${y0}" x2="${bx(0)}" y2="${y1}"/>
      <line class="axis" x1="${x0}" y1="${my}" x2="${x1}" y2="${my}"/>
      <line class="axis dash" x1="${bx(-1 / 3)}" y1="${y0}" x2="${bx(-1 / 3)}" y2="${y1}"/>
      <line class="axis dash" x1="${bx(1 / 3)}" y1="${y0}" x2="${bx(1 / 3)}" y2="${y1}"/>
      <text class="quad" x="${x0 + 10}" y="${y0 + 20}">менять первым</text>
      <text class="quad" x="${x1 - 10}" y="${y0 + 20}" text-anchor="end">опора видения</text>
      <text class="quad" x="${x0 + 10}" y="${y1 - 10}">наблюдать</text>
      <text class="quad" x="${x1 - 10}" y="${y1 - 10}" text-anchor="end">не приоритет</text>
      <text class="ring-label" x="${x0}" y="${y1 + 18}">клиенты против</text>
      <text class="ring-label" x="${x1}" y="${y1 + 18}" text-anchor="end">клиенты за</text>
      <text class="ring-label" id="map-max" x="${x0 - 8}" y="${y0 + 10}" text-anchor="end"></text>
      <text class="ring-label" x="${x0 - 8}" y="${y1}" text-anchor="end">редко</text>
    </g>`;
}

function sceneHtml(visionHtml, zones = false) {
  const vb = narrow() ? VB_TIGHT : VB_WIDE;
  return `
    <div class="desk building${narrow() ? ' tight' : ''}${zones ? ' zones' : ''}" id="desk">
      <section class="panel vision" aria-label="Видение и предпосылки">
        ${zones ? '<h1 class="headline" id="headline"></h1>' : ''}
        <p class="label vlabel"><span id="vision-label">Видение</span>${zones ? '<span class="vswitch" id="vswitch" role="group" aria-label="Какое видение показать" hidden><button type="button" data-vmode="now" aria-pressed="true">Текущее</button><button type="button" data-vmode="target" aria-pressed="false">Целевое</button></span>' : ''}</p>
        <p class="vision-text" id="vision">${visionHtml}</p>
        <p class="label" id="premises-label">Предпосылки</p>
        <ol class="premises" id="premises"></ol>
      </section>
      <section class="scene" id="scene" aria-label="Радар">
        <div class="scene-head">
          ${zones ? '' : '<h1 class="headline" id="headline"></h1>'}
          ${zones ? '' : `<div class="views" role="group" aria-label="Вид">
            <button data-view="radar" aria-pressed="true">Радар</button>
            <button data-view="map" aria-pressed="false">Карта</button>
          </div>`}
          ${zones ? '' : '<details class="help"><summary aria-label="Как читать">?</summary><div class="help-body" id="help"></div></details>'}
        </div>
        <div class="radar-wrap">
          ${zones ? '<div class="corner tl" id="corner-src"></div><div class="corner tr" id="corner-riv"></div><div class="seg-card" id="seg-card" hidden></div>' : ''}
          <svg class="radar" id="radar" viewBox="${vb.join(' ')}" role="group" aria-label="Предпосылки видения: радар и карта">
            <defs><linearGradient id="beam-fill" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#171512" stop-opacity="0"/><stop offset="1" stop-color="#171512" stop-opacity="0.1"/></linearGradient></defs>
            ${zones ? zonesLayer() : radarLayer() + mapLayer()}
            <g id="links"></g>
            <g id="orbit"></g>
            <g id="blips"></g>
          </svg>
        </div>
        ${zones ? '<div class="progress">' : ''}<p class="ticker" id="ticker"></p>
        ${zones ? `<ul class="tally" id="tally">${Object.keys(WORDS).map((k) => `<li data-t="${k}"><b>0</b><span>${WORDS[k][2]}</span></li>`).join('')}</ul></div>` : ''}
        ${zones ? '<ul class="zlegend" aria-label="Как читать радар"><li><i class="s2 num">1</i>цифра — из видения</li><li><i class="s2 num">A</i>буква — говорят клиенты</li><li><i class="s1"></i><i class="s2"></i>чем больше, тем больше отзывов</li><li><i class="pale"></i>бледная — данных мало</li></ul>' : `<ul class="tally" id="tally">${Object.keys(WORDS).map((k) => `<li data-t="${k}"><b>0</b><span>${WORDS[k][2]}</span></li>`).join('')}</ul>`}
      </section>
      <aside class="panel inspector" id="inspector" aria-label="Выбранная предпосылка"></aside>
    </div>`;
}

const HELP = {
  radar: ['Ближе к центру — больше клиентов за.', 'Сектор — тип предпосылки.', 'Размер — сколько клиентов говорит об этом.'],
  map: ['Правее — больше клиентов за.', 'Выше — тему затрагивает больше клиентов.', 'Левый верхний угол — менять первым.', 'Точки с близкими значениями раздвинуты по горизонтали.'],
  marks: ['Пунктирные точки под радаром — темы, которых нет в видении.', 'Фиолетовые ободки — предложения конкурентов.', 'Толстый контур — предпосылка критична для видения (оценка модели).', '▲ ▼ — отзывы со временем лучше или хуже.', 'Жёлтая точка — есть гипотеза.'],
};

const premiseRow = (p, i, status, hidden) => `
  <li><button class="prem${hidden ? ' off' : ''}" data-p="${esc(p.id)}"><span class="badge ${status}"><b>${i + 1}</b></span><span>${esc(p.text)}</span></button></li>`;

function tally(key, n) {
  const li = $('tally')?.querySelector(`[data-t="${key}"]`);
  if (!li) return;
  li.querySelector('b').textContent = String(n);
  li.querySelector('span').textContent = plural(n, ...WORDS[key]);
}

// Точка встаёт туда, куда её ставит текущий счёт: статус, положение и размер — по правилам ядра.
function applyBlip(id) {
  const g = $('blips').querySelector(`[data-p="${CSS.escape(id)}"]`);
  if (!g) return;
  const c = scene.counts.get(id);
  const status = statusByMentions(c.pro, c.con);
  const { x, y, m } = positionOf(id);
  for (const s of STATUSES) g.classList.toggle(s, s === status);
  g.style.transform = `translate(${x}px, ${y}px)`;
  g.querySelector('.pt-size').style.transform = `scale(${sizeOf(m.reach)})`;
  const badge = $('premises').querySelector(`[data-p="${CSS.escape(id)}"] .badge`);
  if (badge) for (const s of STATUSES) badge.classList.toggle(s, s === status);
}

function setPressure(id, k) {
  const g = $('blips').querySelector(`[data-p="${CSS.escape(id)}"]`);
  if (g) for (const n of [1, 2, 3]) g.classList.toggle(`k${n}`, Math.min(k, 3) === n);
}

function fly(from, to, cls, ms, text = '') {
  const el = document.createElement('i');
  el.className = `p ${cls}`;
  el.textContent = text;
  el.style.transform = `translate(${from.x}px, ${from.y}px)`;
  fx.append(el);
  el.getBoundingClientRect(); // начальное положение применено — дальше работает переход
  el.style.transition = `transform ${ms}ms cubic-bezier(0.3, 0.1, 0.2, 1)`;
  el.style.transform = `translate(${to.x}px, ${to.y}px)`;
  setTimeout(() => el.remove(), ms + 40);
}

function tweenViewBox(to, ms = 600) {
  const radar = $('radar');
  const from = radar.getAttribute('viewBox').split(' ').map(Number);
  if (reducedMotion() || from.every((v, i) => v === to[i])) { radar.setAttribute('viewBox', to.join(' ')); return; }
  const started = Date.now();
  const timer = setInterval(() => {
    const k = Math.min(1, (Date.now() - started) / ms);
    const e = 1 - (1 - k) ** 3;
    if (!radar.isConnected) { clearInterval(timer); return; }
    radar.setAttribute('viewBox', from.map((v, i) => (v + (to[i] - v) * e).toFixed(1)).join(' '));
    if (k === 1) clearInterval(timer);
  }, 16);
}

// Видимый радиус точки: сам круг или внешний ободок конкурентов, с учётом размера.
const HALO_R = [15, 20.5, 25, 29.5];
function visualRadius(id, m) {
  const g = $('blips').querySelector(`[data-p="${CSS.escape(id)}"]`);
  const k = g ? [3, 2, 1].find((n) => g.classList.contains(`k${n}`)) ?? 0 : 0;
  return HALO_R[k] * Number(sizeOf(m.reach)) + 2;
}

// На радаре точки одного сектора с близким балансом раздвигаются по углу, не выходя из своего сектора.
function dodgeRadar(ids) {
  const sectorOf = (deg) => Math.floor((deg + 90) / SECTOR);
  for (let pass = 0; pass < 4; pass += 1) {
    const at = ids.map((id) => ({ id, ...positionOf(id) }));
    for (let i = 0; i < at.length; i += 1) {
      for (let j = i + 1; j < at.length; j += 1) {
        const a = at[i];
        const b = at[j];
        const need = visualRadius(a.id, a.m) + visualRadius(b.id, b.m) + 6;
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (dist >= need) continue;
        const r = (Math.hypot(a.x - C.x, a.y - C.y) + Math.hypot(b.x - C.x, b.y - C.y)) / 2;
        const push = (((need - dist) / Math.max(r, 1)) * 180) / Math.PI / 2 + 0.5;
        const [lo, hi] = scene.angle.get(a.id) <= scene.angle.get(b.id) ? [a.id, b.id] : [b.id, a.id];
        for (const [id, sign] of [[lo, -1], [hi, 1]]) {
          const now = scene.angle.get(id);
          const k = sectorOf(now);
          scene.angle.set(id, Math.min(-90 + SECTOR * (k + 1) - 7, Math.max(-90 + SECTOR * k + 7, now + sign * push)));
        }
      }
    }
  }
}

// На карте точки с близкими значениями раздвигаются по горизонтали, чтобы не закрывать друг друга.
// Несколько проходов: три и больше точек в одном месте не расходятся за один.
function dodgeMap(ids) {
  scene.dodge = new Map();
  const at = ids.map((id) => ({ id, ...positionOf(id) })).map((p) => ({ ...p, base: p.x, r: visualRadius(p.id, p.m) }));
  for (let pass = 0; pass < 8; pass += 1) {
    let moved = false;
    for (let i = 0; i < at.length; i += 1) {
      for (let j = i + 1; j < at.length; j += 1) {
        const a = at[i];
        const b = at[j];
        const need = a.r + b.r + 6;
        if (Math.abs(a.y - b.y) >= need || Math.abs(a.x - b.x) >= need - 0.5) continue;
        const [left, right] = a.x < b.x || (a.x === b.x && i < j) ? [a, b] : [b, a];
        const push = need - (right.x - left.x);
        const room = Math.max(0, MAP.x1 - right.r - 4 - right.x); // сколько места справа до рамки
        const toRight = Math.min(push / 2, room);
        right.x += toRight;
        left.x = Math.max(MAP.x0 + left.r + 4, left.x - (push - toRight));
        moved = true;
      }
    }
    if (!moved) break;
  }
  for (const p of at) if (p.x !== p.base) scene.dodge.set(p.id, +(p.x - p.base).toFixed(1));
}

function setMode(mode) {
  state.mode = mode;
  if (mode === 'map' && state.ex) dodgeMap(state.ex.premises.map((p) => p.id));
  $('radar').classList.toggle('mode-map', mode === 'map');
  document.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === mode)));
  $('help').innerHTML = [...HELP[mode], ...HELP.marks].map((t) => `<p>${t}</p>`).join('');
  $('scene').setAttribute('aria-label', mode === 'map' ? 'Карта: баланс отзывов и охват' : 'Радар');
  if (state.ex) for (const p of state.ex.premises) applyBlip(p.id);
}

// ---------- Сборка радара ----------

const allMarks = (ex) => ex.premises.flatMap((p) => [
  ...p.confirms.map((e) => ({ id: p.id, pro: true, source: e.source || 'без источника', mention: e.mention })),
  ...p.contradicts.map((e) => ({ id: p.id, pro: false, source: e.source || 'без источника', mention: e.mention })),
]).sort((a, b) => a.mention - b.mention);

const sourcesOf = (ex) => Object.entries(ex.summary.sources).sort((a, b) => b[1] - a[1]);
const touchedBy = (ex, c) => ex.premises.filter((p) => p.competitors.some((k) => k.url === c.url && k.name === c.name));

// Линии от конкурента к предпосылкам, которые задевает его предложение (только на радаре).
function drawLinks(ex) {
  $('links').innerHTML = ex.competitors.flatMap((c, j) => touchedBy(ex, c).map((p) => {
    const a = nodePos('riv', j, ex.competitors.length);
    const b = positionOf(p.id);
    return `<line class="link" data-riv="${j}" data-p="${esc(p.id)}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`;
  })).join('');
}

// Сцена под готовый разбор: всё на местах, но выключено — включает сборка.
function setupScene(ex, { blipsOn }) {
  if (zonesOn(ex)) { setupZones(ex, { blipsOn }); return; }
  state.mode = 'radar';
  scene = layout(ex.premises, ex.summary.people ?? ex.summary.mentions);
  app.innerHTML = sceneHtml(markedVision(ex));
  $('blips').innerHTML = ex.premises.map((p, i) => blipSvg(p, i, !blipsOn)).join('');
  $('premises').innerHTML = ex.premises.map((p, i) => premiseRow(p, i, 'nodata', !blipsOn)).join('');
  const sources = sourcesOf(ex);
  $('orbit').innerHTML = sources.map(([name, count], j) => nodeSvg('src', j, sources.length, name, count, `${name}: ${mentionsWord(count)}`)).join('')
    + ex.competitors.map((c, j) => nodeSvg('riv', j, ex.competitors.length, c.name, 0, `Конкурент: ${c.name}${c.product ? ` — ${c.product}` : ''}`)).join('')
    + themesOf(ex).map((t, j) => nodeSvg('out', j, themesOf(ex).length, t.title, t.people, `Вне видения: ${t.title} — ${peopleWord(t.people)}`)).join('');
  if (blipsOn) {
    $('vision').querySelectorAll('mark.anchor').forEach((m) => m.classList.add('on'));
    tally('premises', ex.premises.length);
  }
  barTitle.textContent = ex.title;
  barActs.innerHTML = '';
}

// Итоговое состояние без движения: используется после сборки, при пропуске и при «меньше движения».
function settle(ex) {
  if (zonesOn(ex)) { settleZones(ex); return; }
  state.run += 1;
  state.phase = 'ready';
  fx.innerHTML = '';
  const desk = $('desk');
  desk.classList.remove('building');
  desk.classList.add('ready');
  $('vision').querySelectorAll('mark.anchor').forEach((m) => m.classList.add('on'));
  for (const row of $('premises').querySelectorAll('.prem')) row.classList.remove('off');
  let top = 0;
  for (const p of ex.premises) {
    scene.counts.set(p.id, { pro: p.confirms.length, con: p.contradicts.length });
    top = Math.max(top, measure(p.confirms.length, p.contradicts.length, scene.people).reach);
  }
  scene.maxReach = Math.max(0.2, Math.ceil(top * 10) / 10);
  $('map-max').textContent = `часто · ${Math.round(scene.maxReach * 100)}%`;
  for (const p of ex.premises) {
    const g = $('blips').querySelector(`[data-p="${CSS.escape(p.id)}"]`);
    g.classList.remove('off');
    setPressure(p.id, p.competitors.length);
    for (const n of [2, 3]) g.classList.toggle(`crit${n}`, p.critical === n);
    g.classList.toggle('shift-up', Boolean(p.shift) && SHIFT_ORDER[p.shift.to] < SHIFT_ORDER[p.shift.from]);
    g.classList.toggle('shift-down', Boolean(p.shift) && SHIFT_ORDER[p.shift.to] > SHIFT_ORDER[p.shift.from]);
    g.classList.toggle('has-hyp', Boolean(hypothesisOf(ex, p)));
  }
  dodgeRadar(ex.premises.map((p) => p.id));
  setMode('radar');
  drawLinks(ex);
  for (const node of $('orbit').children) node.classList.add('on');
  tally('premises', ex.summary.premises);
  tally('mentions', ex.summary.mentions);
  tally('marks', ex.summary.marks);
  tally('rivals', ex.competitors.length);
  tally('hyps', (ex.hypotheses ?? []).length);
  tally('out', themesOf(ex).length);
  $('ticker').textContent = '';
  $('headline').innerHTML = headline(ex);
  tweenViewBox(VB_TIGHT);
  barTitle.textContent = ex.title;
  barActs.innerHTML = `
    <button data-act="sources">Источники</button>
    <button data-act="replay" title="Показать сборку ещё раз" aria-label="Показать сборку ещё раз">↻</button>
    <button class="primary" data-act="home">Новый разбор</button>`;
  if (state.sel && premise(state.sel)) select(state.sel, { scroll: false }); else showOverview();
}

// fromMarks — предпосылки уже на радаре (своё видение: их показали, пока шёл разбор).
async function build(ex, { fromMarks = false } = {}) {
  state.ex = ex;
  state.sel = null;
  state.view = 'desk';
  state.phase = 'building';
  const token = ++state.run;
  const alive = () => state.run === token && state.view === 'desk';
  setupScene(ex, { blipsOn: fromMarks });
  if (reducedMotion()) { settle(ex); return; }
  if (zonesOn(ex)) { await buildZones(ex, alive, { fromMarks }); return; }
  const blip = (id) => $('blips').querySelector(`[data-p="${CSS.escape(id)}"]`);

  // 1. Видение распадается на предпосылки: фраза подсвечивается, из неё вылетает точка в свой сектор.
  if (!fromMarks) {
    await wait(350);
    let shown = 0;
    for (const m of $('vision').querySelectorAll('mark.anchor')) {
      if (!alive()) return;
      m.classList.add('on');
      const r = m.getBoundingClientRect();
      for (const id of m.dataset.ps.split(' ')) {
        fly({ x: r.left + r.width / 2, y: r.top + r.height / 2 }, onScreen(positionOf(id)), 'token', 650, String(numberOf(id)));
        setTimeout(() => { if (alive()) blip(id)?.classList.remove('off'); }, 640);
        $('premises').querySelector(`[data-p="${CSS.escape(id)}"]`)?.classList.remove('off');
        shown += 1;
        tally('premises', shown);
      }
      await wait(330);
    }
    await wait(500);
    if (!alive()) return;
    for (const g of $('blips').children) g.classList.remove('off');
    for (const row of $('premises').querySelectorAll('.prem')) row.classList.remove('off');
    tally('premises', ex.premises.length);
  }

  // 2. Источники появляются вокруг радара.
  const sources = sourcesOf(ex);
  let read = 0;
  for (const [j, [, count]] of sources.entries()) {
    if (!alive()) return;
    $('orbit').querySelector(`[data-node="src:${j}"]`).classList.add('on');
    read += count;
    tally('mentions', read);
    await wait(170);
  }
  await wait(250);

  // 3. Цитаты летят от источника к предпосылке: точка сдвигается по балансу и растёт по охвату.
  const marks = allMarks(ex);
  const stepBy = Math.max(1, Math.ceil(marks.length / 54));
  const shownMarks = marks.filter((_, i) => i % stepBy === 0);
  const gap = Math.min(150, Math.max(40, 3200 / Math.max(1, shownMarks.length)));
  const sourceAt = new Map(sources.map(([name], j) => [name, nodePos('src', j, sources.length)]));
  let landed = 0;
  for (const mark of shownMarks) {
    if (!alive()) return;
    fly(onScreen(sourceAt.get(mark.source) ?? C), onScreen(positionOf(mark.id)), mark.pro ? 'pro' : 'con', 520);
    setTimeout(() => {
      if (!alive()) return;
      scene.counts.get(mark.id)[mark.pro ? 'pro' : 'con'] += stepBy;
      applyBlip(mark.id);
      landed = Math.min(marks.length, landed + stepBy);
      tally('marks', landed);
    }, 520);
    await wait(gap);
  }
  await wait(620);
  if (!alive()) return;
  for (const p of ex.premises) {
    scene.counts.set(p.id, { pro: p.confirms.length, con: p.contradicts.length });
    applyBlip(p.id);
  }
  tally('marks', ex.summary.marks);
  await wait(650);
  if (!alive()) return;

  // 4. Конкуренты: каждое задевающее предложение — ещё один ободок вокруг предпосылки.
  drawLinks(ex);
  const pressure = new Map(ex.premises.map((p) => [p.id, 0]));
  for (const [j, c] of ex.competitors.entries()) {
    if (!alive()) return;
    $('orbit').querySelector(`[data-node="riv:${j}"]`).classList.add('on');
    tally('rivals', j + 1);
    for (const p of touchedBy(ex, c)) {
      $('links').querySelectorAll(`[data-riv="${j}"][data-p="${CSS.escape(p.id)}"]`).forEach((l) => l.classList.add('on'));
      pressure.set(p.id, pressure.get(p.id) + 1);
      setPressure(p.id, pressure.get(p.id));
    }
    await wait(420);
  }
  await wait(350);

  // 5. Гипотезы: там, где у спорной предпосылки нашлась проверенная опора.
  let hyps = 0;
  for (const h of ex.hypotheses ?? []) {
    if (!alive()) return;
    blip(h.premise)?.classList.add('has-hyp');
    hyps += 1;
    tally('hyps', hyps);
    await wait(260);
  }

  // 6. Темы вне видения: встают за краем радара — видение о них молчит.
  for (const [j, t] of themesOf(ex).entries()) {
    if (!alive()) return;
    $('orbit').querySelector(`[data-node="out:${j}"]`)?.classList.add('on');
    $('ticker').textContent = `вне видения: ${t.title}`;
    tally('out', j + 1);
    await wait(320);
  }
  await wait(450);
  if (alive()) settle(ex);
}

// ---------- Радар с кольцами: одна сущность — тема, три кольца вокруг видения ----------

const zonesOn = (ex) => ex?.meta?.view === 'zones';
const ZTAG = { confirmed: 'Есть в видении', nodata: 'Не проверено', question: 'Надо поменять', diverges: 'Надо поменять' };
const CHECK_DEFAULT = 'Провести опрос клиентов или собрать обращения по этой теме: упоминаний меньше трёх.';
// В списке слева и в тексте видения «под вопросом» и «расходится» — одна группа: надо поменять.
const zoneStatus = (s) => (s === 'question' ? 'diverges' : s);
const zonesView = (ex) => ({ ...ex, premises: ex.premises.map((p) => ({ ...p, status: zoneStatus(p.status) })) });
const zblip = (key) => $('blips').querySelector(`[data-k="${CSS.escape(key)}"]`);

function zonesLayer() {
  const ring = (zone) => `<circle class="zring ${zone}" cx="${C.x}" cy="${C.y}" r="${ZONE_R[zone]}"/>`;
  const label = (zone) => `<text class="ring-label" x="${C.x}" y="${C.y - ZONE_R[zone] + { in: 34, change: 25, out: 23 }[zone]}" text-anchor="middle">${ZONE_TITLE[zone][0].toUpperCase()}${ZONE_TITLE[zone].slice(1)}</text>`;
  const axis = `<line class="zaxis" x1="${C.x}" y1="${C.y - ZONE_R.out}" x2="${C.x}" y2="${C.y + ZONE_R.out}"/><line class="zaxis" x1="${C.x - ZONE_R.out}" y1="${C.y}" x2="${C.x + ZONE_R.out}" y2="${C.y}"/>`
    + `<text class="axis-label" x="${C.x}" y="${C.y - ZONE_R.out - 10}" text-anchor="middle">↑ хвалят</text><text class="axis-label" x="${C.x}" y="${C.y + ZONE_R.out + 19}" text-anchor="middle">жалуются ↓</text>`
    + `<text class="axis-label" x="${C.x - ZONE_R.out}" y="${C.y + ZONE_R.out + 19}" text-anchor="start">← нет у конкурентов</text><text class="axis-label" x="${C.x + ZONE_R.out}" y="${C.y + ZONE_R.out + 19}" text-anchor="end">есть у конкурентов →</text>`;
  return `<g class="layer zones-layer">${ring('out')}${ring('change')}${ring('in')}<path class="zseg" id="zseg" d=""/>${axis}${label('out')}${label('change')}${label('in')}</g>`;
}

// С какими конкурентами и источниками отзывов связана тема: для подсветки при наведении.
// Название площадки для показа: без адреса в скобках; известные адреса — по-русски.
const SRC_NAMES = { 'banki.ru': 'Банки.ру', 'otzovik.com': 'Отзовик', 'otzovik': 'Отзовик', 'irecommend.ru': 'IRecommend', 'irecommend': 'IRecommend', 'sravni.ru': 'Сравни.ру', 'сравни': 'Сравни.ру', 'bankiros.ru': 'Банкирос', 'habr': 'Хабр', 'rustore.ru': 'RuStore', 'brobank': 'Brobank.ru' };
const srcName = (name) => { const n = String(name).replace(/\s*\([^)]*\)\s*$/, '').trim(); return SRC_NAMES[n.toLowerCase()] ?? n; };
function linksOf(ex, it) {
  const src = it.kind === 'premise' ? premise(it.id) : themesOf(ex)[Number(it.id)];
  const marks = it.kind === 'premise' ? [...src.confirms, ...src.contradicts] : src.items;
  return { rivals: [...new Set((src.competitors ?? []).map((k) => k.name))], sources: [...new Set(marks.map((e) => srcName(e.source)).filter(Boolean))] };
}
function litLinks(key) {
  const desk = $('desk');
  if (!desk || state.phase !== 'ready' || !zonesOn(state.ex)) return;
  desk.querySelectorAll('.lit').forEach((el) => el.classList.remove('lit'));
  desk.classList.toggle('linking', Boolean(key));
  if (!key) return;
  const items = zoneItems(state.ex);
  const [kind, name] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
  const lit = (sel) => desk.querySelectorAll(sel).forEach((el) => el.classList.add('lit'));
  if (kind === 'riv' || kind === 'src') {
    lit(`.corner [data-link="${CSS.escape(key)}"]`);
    for (const it of items) { const l = linksOf(state.ex, it); if ((kind === 'riv' ? l.rivals : l.sources).includes(name)) lit(`#blips [data-k="${CSS.escape(it.key)}"]`); }
  } else {
    const it = items.find((x) => x.key === key);
    if (!it) return;
    lit(`#blips [data-k="${CSS.escape(key)}"]`);
    const l = linksOf(state.ex, it);
    for (const n of l.rivals) lit(`.corner [data-link="${CSS.escape(`riv:${n}`)}"]`);
    for (const n of l.sources) lit(`.corner [data-link="${CSS.escape(`src:${n}`)}"]`);
  }
}

function zoneBlipSvg(it, hidden) {
  const ref = it.kind === 'premise' ? `data-p="${esc(it.id)}"` : `data-t="${esc(it.id)}"`;
  return `
    <g class="zpt z-${it.zone}${it.checked ? '' : ' unchecked'}${hidden ? ' off' : ''}" data-k="${esc(it.key)}" ${ref} style="transform: translate(${it.x}px, ${it.y}px)" role="button" tabindex="0" aria-label="${esc(it.title)}">
      <g class="pt-in">
        <g class="pt-size" style="transform: scale(${(it.r / 15).toFixed(3)})"><circle class="rival" r="20.5"/><circle class="dot" r="15"/></g>
        <text>${esc(it.label)}</text>
      </g>
    </g>`;
}

function applyZone(it) {
  const g = zblip(it.key);
  if (!g) return;
  g.style.transform = `translate(${it.x}px, ${it.y}px)`;
  g.querySelector('.pt-size').style.transform = `scale(${(it.r / 15).toFixed(3)})`;
  for (const z of Object.keys(ZONE_R)) g.classList.toggle(`z-${z}`, z === it.zone);
  g.classList.toggle('unchecked', !it.checked);
}

function setZoneBadge(p) {
  const badge = $('premises').querySelector(`[data-p="${CSS.escape(p.id)}"] .badge`);
  if (badge) for (const s of STATUSES) badge.classList.toggle(s, s === zoneStatus(p.status));
}

// Раскладка на старте сборки: все предпосылки стоят в центре непроверенными, тем вне видения ещё нет.
function startZones(ex) {
  const zones = new Map(zoneItems(ex).map((it) => [it.key, it.kind === 'premise' ? 'in' : 'hidden']));
  return new Map([...layoutZones(ex, C, zones)].map(([key, it]) => [key, { ...it, checked: false, r: 9 }]));
}

function setupZones(ex, { blipsOn }) {
  state.mode = 'radar';
  scene = layout(ex.premises, ex.summary.people ?? ex.summary.mentions);
  app.innerHTML = sceneHtml(markedVision(zonesView(ex)), true);
  const final = layoutZones(ex, C);
  const start = startZones(ex);
  $('blips').innerHTML = [...final.values()].map((it) => zoneBlipSvg(start.get(it.key) ?? it, !blipsOn || it.kind === 'theme')).join('');
  $('premises').innerHTML = ex.premises.map((p, i) => premiseRow(p, i, 'nodata', !blipsOn)).join('');
  if (blipsOn) {
    $('vision').querySelectorAll('mark.anchor').forEach((m) => m.classList.add('on'));
    tally('premises', ex.premises.length);
  }
  barTitle.textContent = '';
  $('headline').innerHTML = `${esc(ex.title)}${ex.meta.subtitle ? `<small>${esc(ex.meta.subtitle)}</small>` : ''}`;
  barActs.innerHTML = '';
}

function zonesHeadline(ex) {
  const c = zoneCounts(ex);
  const part = (n, cls, word) => (n ? `<span class="accent ${cls}">${n}</span> ${word}` : '');
  return [part(c.change, 'diverges', 'поменять'), part(c.out, 'out', 'добавить'), part(c.check, 'nodata', 'проверить')].filter(Boolean).join(' · ')
    || `<span class="accent confirmed">Все ${ex.premises.length}</span> ${plural(ex.premises.length, 'подтверждается', 'подтверждаются', 'подтверждаются')}`;
}

function settleZones(ex) {
  state.run += 1;
  state.phase = 'ready';
  maybeTour();
  fx.innerHTML = '';
  const desk = $('desk');
  desk.classList.remove('building');
  desk.classList.add('ready');
  $('vision').querySelectorAll('mark.anchor').forEach((m) => m.classList.add('on'));
  for (const row of $('premises').querySelectorAll('.prem')) row.classList.remove('off');
  for (const it of layoutZones(ex, C).values()) {
    const g = zblip(it.key);
    g.classList.remove('off');
    g.classList.toggle('rival', it.rivals > 0);
    applyZone(it);
  }
  ex.premises.forEach(setZoneBadge);
  fillCorners(ex);
  state.vmode = 'now';
  if ($('vswitch')) $('vswitch').hidden = !(ex.target?.sentences ?? []).length;
  tally('premises', ex.summary.premises);
  tally('mentions', ex.summary.mentions);
  tally('marks', ex.summary.marks);
  tally('rivals', ex.competitors.length);
  tally('hyps', (ex.hypotheses ?? []).length + themesOf(ex).filter((t) => t.hypothesis).length);
  tally('out', themesOf(ex).length);
  $('ticker').textContent = '';
  $('headline').innerHTML = `${esc(ex.title)}${ex.meta.subtitle ? `<small>${esc(ex.meta.subtitle)}</small>` : ''}`;
  $('scene').setAttribute('aria-label', 'Радар: темы вокруг видения');
  tweenViewBox(VB_ZONES);
  barTitle.textContent = '';
  barActs.innerHTML = '';
  if (state.sel && premise(state.sel)) select(state.sel, { scroll: false }); else showOverview();
}

// Сборка на экране: видение → темы в центре → слова клиентов двигают их → темы вне видения → конкуренты.
// Целевое видение — исходный текст и короткие вставки в него (сборка и проверка — attachTargetVision).
// Как в текущем видении, опоры предпосылок подсвечены цветом своего кольца и номером. Добавленное —
// подчёркнуто: по изменённой предпосылке жёлтым, по новой — красным, связка — пунктиром. Убранное — зачёркнуто.
function targetClass(ex, x) {
  if (x.kind === 'add') return 't-add';
  return x.kind === 'change' ? 'diverges' : zoneStatus(premise(x.premise).status);
}
// Пословное сравнение: общие слова, убранные и добавленные. Слова сравниваются без регистра и знаков.
const wordKey = (w) => w.toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]/g, '');
function wordDiff(was, now) {
  const a = String(was).split(/\s+/).filter(Boolean);
  const b = String(now).split(/\s+/).filter(Boolean);
  const L = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
    L[i][j] = wordKey(a[i]) && wordKey(a[i]) === wordKey(b[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  }
  const out = [];
  const push = (t, s) => { const last = out.at(-1); if (last?.t === t) last.s += ` ${s}`; else out.push({ t, s }); };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && wordKey(a[i]) && wordKey(a[i]) === wordKey(b[j])) { push('same', b[j]); i++; j++; }
    else if (i < a.length && (j >= b.length || L[i + 1][j] >= L[i][j + 1])) { push('del', a[i]); i++; }
    else { push('ins', b[j]); j++; }
  }
  return out;
}
function diffHtml(was, now, insClass) {
  return wordDiff(was, now).map((d) => (d.t === 'same' ? esc(d.s) : d.t === 'del' ? `<del>${esc(d.s)}</del>` : `<ins class="${insClass}">${esc(d.s)}</ins>`)).join(' ');
}
function targetVisionHtml(ex) {
  const items = new Map(zoneItems(ex).map((it) => [it.key, it]));
  const merged = ex.target?.merged ?? [];
  const vision = normText(ex.vision);
  const spans = zonesView(ex).premises.map((p, i) => {
    const q = normText(p.quote);
    const at = q ? vision.indexOf(q) : -1;
    return { at, end: at + q.length, n: i + 1, id: p.id, status: p.status };
  }).filter((s) => s.at >= 0).sort((a, b) => a.at - b.at);
  const spanAt = (pos) => spans.find((s) => pos >= s.at && pos < s.end) ?? null;
  // Куски текста с опорой, к которой относятся; подряд идущие куски одной опоры — одна подсветка.
  const parts = [];
  let cur = 0;
  const keepText = (text) => {
    let i = 0;
    while (i < text.length) {
      const pos = cur + i;
      const s = spanAt(pos);
      const next = s ? s.end : (spans.find((x) => x.at > pos)?.at ?? Infinity);
      const len = Math.min(text.length - i, next - pos);
      parts.push({ html: esc(text.slice(i, i + len)), span: s, end: pos + len });
      i += len;
    }
    cur += text.length;
  };
  for (const x of ex.target?.pieces ?? []) {
    if (x.kind === 'keep') { keepText(x.text); continue; }
    if (x.kind === 'link') {
      parts.push({ html: diffHtml(x.was, x.text, 't-link'), span: spanAt(cur), end: cur + x.was.length });
      cur += x.was.length;
      continue;
    }
    // Вставка: знак перед ней и запятая после — вне выделения; у вставки, в которую слита тема, — её буква.
    const labels = [...(x.kind === 'add' ? [x.point] : []), ...merged.filter((m) => m.into === x.point).map((m) => m.point)]
      .map((key) => items.get(key)?.label ?? '').filter(Boolean).join(' ');
    const cls = x.kind === 'add' ? 't-add' : 't-change';
    parts.push({ html: `${esc(x.lead ?? ' ')}<ins class="${cls}" data-focus="${esc(x.point)}">${esc(x.text.trim())}${labels ? `<sup>${esc(labels)}</sup>` : ''}</ins>${esc(x.trail ?? '')}`, span: null, end: cur });
  }
  let out = '';
  for (let k = 0; k < parts.length;) {
    const s = parts[k].span;
    if (!s) { out += parts[k].html; k++; continue; }
    let html = '';
    let end = 0;
    while (k < parts.length && parts[k].span === s) { html += parts[k].html; end = parts[k].end; k++; }
    out += `<mark class="anchor ${s.status} on" data-p="${esc(s.id)}" data-ps="${esc(s.id)}">${html}${end === s.end ? `<sup>${s.n}</sup>` : ''}</mark>`;
  }
  return out;
}
// Предпосылки целевого видения: текущие (у изменённых — что убрано и что добавлено) и новые, включая слитые с правкой.
function targetPremisesHtml(ex) {
  const items = new Map(zoneItems(ex).map((it) => [it.key, it]));
  const sent = new Map((ex.target?.sentences ?? []).map((x) => [x.point, x]));
  const clean = (t) => String(t).replace(/[.\s]+$/, '');
  const row = (key, cls, html, ref) => `<li><button class="prem" ${ref} data-focus="${esc(key)}"><span class="badge ${cls}"><b>${esc(items.get(key)?.label ?? '')}</b></span><span>${html}</span></button></li>`;
  const own = ex.premises.map((p) => {
    const x = sent.get(`p:${p.id}`);
    const html = x?.kind === 'change' ? diffHtml(clean(p.text), clean(x.claim), 't-change') : esc(clean(p.text));
    return row(`p:${p.id}`, x ? targetClass(ex, x) : zoneStatus(p.status), html, `data-p="${esc(p.id)}"`);
  });
  const added = [...(ex.target?.sentences ?? []).filter((x) => x.kind === 'add'), ...(ex.target?.merged ?? [])]
    .sort((a, b) => a.theme - b.theme).map((x) => row(x.point, 't-add', esc(clean(x.claim)), `data-t="${x.theme}"`));
  return [...own, ...added].join('');
}
function setVisionMode(mode) {
  const ex = state.ex;
  if (!ex || !zonesOn(ex)) return;
  state.vmode = mode;
  $('vswitch')?.querySelectorAll('[data-vmode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vmode === mode)));
  const target = mode === 'target';
  $('vision').innerHTML = target ? targetVisionHtml(ex) : markedVision(zonesView(ex));
  if (!target) $('vision').querySelectorAll('mark.anchor').forEach((m) => m.classList.add('on'));
  $('premises').innerHTML = target ? targetPremisesHtml(ex) : ex.premises.map((p, i) => premiseRow(p, i, 'nodata', false)).join('');
  if (!target) ex.premises.forEach(setZoneBadge);
  $('desk').classList.toggle('vtarget', target);
}

// В свободных углах поля — откуда отзывы и с кем сравнивали.
function fillCorners(ex) {
  // Площадок может быть много: в углу — четыре крупнейшие, остальные — строкой «ещё N», она открывает лист источников.
  const srcRows = [...sourcesOf(ex).reduce((m, [name, n]) => m.set(srcName(name), (m.get(srcName(name)) ?? 0) + n), new Map())].sort((x, y) => y[1] - x[1]);
  const srcMore = srcRows.length > 5 ? srcRows.length - 4 : 0;
  $('corner-src').innerHTML = `<p class="label"><button data-act="sources" title="Откуда данные и как они получены">Отзывы клиентов ↗</button></p><ul>${srcRows.slice(0, srcMore ? 4 : 5).map(([name, n]) => `<li data-link="${esc(`src:${name}`)}">${esc(name)} <b>${n}</b></li>`).join('')}${srcMore ? `<li class="src-more"><button data-act="sources">ещё ${srcMore} ${plural(srcMore, 'площадка', 'площадки', 'площадок')}</button></li>` : ''}</ul>`;
  $('corner-riv').innerHTML = ex.competitors.length ? `<p class="label"><button data-act="rivals" title="Какие продукты сравнивались и откуда взяты их предложения">Конкуренты ↗</button></p><ul>${ex.competitors.map((k) => `<li data-link="${esc(`riv:${k.name}`)}"><a href="${esc(k.url)}" target="_blank" rel="noopener noreferrer" title="${esc(k.product || k.name)}">${esc(k.name)}</a></li>`).join('')}</ul>` : '';
}

// Рассказ во время сборки — когда тур идёт с главной: что сервис делает и где ищет. Сборка при этом медленнее.
const srcList = (ex) => [...sourcesOf(ex).reduce((m, [name, n]) => m.set(srcName(name), (m.get(srcName(name)) ?? 0) + n), new Map())];
function storyOf(ex) {
  const src = srcList(ex);
  const out = themesOf(ex).length;
  const change = ex.premises.filter((p) => zoneOf(p.status) === 'change').length;
  const names = ex.competitors.map((k) => esc(k.name));
  return {
    vision: { target: () => $('vision'), title: 'Читаю видение', text: 'Выделяю утверждения о клиенте — по одному на каждую мысль видения. Слова, которых в видении нет, находит код.' },
    mentions: { target: () => $('corner-src'), side: 'right', title: 'Ищу, что говорят клиенты', text: `${ex.summary.mentions} ${plural(ex.summary.mentions, 'отзыв', 'отзыва', 'отзывов')} с площадок: ${src.map(([n, k]) => `${esc(n)} — ${k}`).join(', ')}. Цитата берётся из отзыва дословно; несколько отзывов одного человека считаются за один.` },
    change: { target: () => $('radar')?.querySelector('.zring.change'), round: true, title: 'Сверяю с видением', text: change ? `Там, где клиенты говорят не так, как в видении, утверждение уходит в кольцо «Надо поменять» — таких ${change}.` : 'Клиенты нигде не спорят с видением — все утверждения остаются в центре.' },
    out: { target: () => $('radar')?.querySelector('.zring.out'), round: true, title: 'Ищу, чего нет в видении', text: out ? `Клиенты говорят о ${out} ${plural(out, 'теме', 'темах', 'темах')}, которых нет в видении. Тема показывается, только если о ней говорят минимум три человека.` : 'Тем, которых нет в видении, не нашлось.' },
    rivals: { target: () => $('corner-riv'), side: 'left', title: 'Сверяю с конкурентами', text: names.length ? `Предложения ${names.join(', ')} — со страниц самих компаний или банковских порталов. Тема, которая у них есть, встаёт на правую половину радара.` : 'Предложения конкурентов не найдены.' },
  };
}

const BUILD_SPEED = 3;
async function buildZones(ex, alive, { fromMarks = false } = {}) {
  const told = tourNext ? storyOf(ex) : null;
  // Темп сборки: втрое быстрее исходного; в туре тот же, но сборка останавливается на каждой карточке рассказа
  // и идёт дальше по «Далее» (решения пользователя 09.12).
  const pause = (ms) => wait(ms / BUILD_SPEED);
  let told_n = 0;
  const tell = async (key, extra) => {
    if (!told || !tourNext) return;
    extra?.();
    told_n += 1;
    const go = await narrate({ ...told[key], n: HOME_STEPS.length + told_n, total: TOUR_TOTAL, auto: tourAuto });
    if (!go) tourNext = false; // тур пропустили — сборка доигрывает без остановок
  };
  const final = layoutZones(ex, C);
  const start = startZones(ex);
  const premises = [...final.values()].filter((it) => it.kind === 'premise');
  const themes = [...final.values()].filter((it) => it.kind === 'theme').sort((a, b) => b.people - a.people);

  // 1. Видение распадается на темы: фраза подсвечивается, из неё вылетает точка в центр радара.
  // Свой разбор (fromMarks): это уже показано, пока шёл разбор.
  await tell('vision');
  if (!alive()) return;
  await pause(fromMarks ? 0 : 350);
  let shown = 0;
  for (const m of fromMarks ? [] : $('vision').querySelectorAll('mark.anchor')) {
    if (!alive()) return;
    m.classList.add('on');
    const r = m.getBoundingClientRect();
    for (const id of m.dataset.ps.split(' ')) {
      const it = start.get(`p:${id}`);
      if (!it) continue;
      fly({ x: r.left + r.width / 2, y: r.top + r.height / 2 }, onScreen(it), 'token', 650 / BUILD_SPEED, it.label);
      setTimeout(() => { if (alive()) zblip(it.key)?.classList.remove('off'); }, 640 / BUILD_SPEED);
      $('premises').querySelector(`[data-p="${CSS.escape(id)}"]`)?.classList.remove('off');
      shown += 1;
      tally('premises', shown);
    }
    await pause(330);
  }
  await pause(500);
  if (!alive()) return;
  for (const it of premises) zblip(it.key)?.classList.remove('off');
  for (const row of $('premises').querySelectorAll('.prem')) row.classList.remove('off');
  tally('premises', ex.premises.length);

  // 2. Что говорят клиенты: счётчик упоминаний, затем каждая тема получает размер — сколько людей о ней говорит.
  await tell('mentions', () => { fillCorners(ex); $('desk').classList.add('telling-src'); });
  if (!alive()) return;
  $('ticker').textContent = 'читаю, что говорят клиенты';
  for (let k = 1; k <= 6; k += 1) {
    if (!alive()) return;
    tally('mentions', Math.round((ex.summary.mentions * k) / 6));
    await pause(110);
  }
  let marks = 0;
  for (const it of premises) {
    if (!alive()) return;
    const p = premise(it.id);
    marks += p.confirms.length + p.contradicts.length;
    tally('marks', marks);
    applyZone({ ...start.get(it.key), r: it.r, checked: it.checked });
    await pause(200);
  }
  await pause(350);

  // 3. Темы, где клиенты говорят другое, уходят из центра в кольцо «надо поменять»; остальные встают на свои места.
  await tell('change');
  if (!alive()) return;
  for (const it of premises.filter((x) => x.zone === 'change')) {
    if (!alive()) return;
    $('ticker').textContent = `клиенты говорят другое: ${it.title}`;
    applyZone(it);
    setZoneBadge(premise(it.id));
    await pause(700);
  }
  if (!alive()) return;
  for (const it of premises.filter((x) => x.zone !== 'change')) { applyZone(it); setZoneBadge(premise(it.id)); }
  await pause(600);

  // 4. Темы, которых в видении нет: встают во внешнее кольцо.
  await tell('out');
  if (!alive()) return;
  for (const [k, it] of themes.entries()) {
    if (!alive()) return;
    zblip(it.key)?.classList.remove('off');
    $('ticker').textContent = `в видении этого нет: ${it.title}`;
    tally('out', k + 1);
    await pause(340);
  }
  await pause(300);

  // 5. Конкуренты: ободок у тем, которые есть в их предложениях.
  if (!alive()) return;
  await tell('rivals', () => $('desk').classList.add('telling-riv'));
  if (!alive()) return;
  tally('rivals', ex.competitors.length);
  const withRival = [...final.values()].filter((it) => it.rivals > 0);
  if (withRival.length) $('ticker').textContent = 'отмечаю, что есть у конкурентов';
  for (const it of withRival) {
    if (!alive()) return;
    zblip(it.key)?.classList.add('rival');
    await pause(220);
  }
  await pause(500);
  endNarrate();
  if (alive()) settleZones(ex);
}

const rivalNames = (list) => [...new Set(list.map((k) => k.name))].join(', ');
const rivalChip = (list) => (list.length ? `<p class="riv-line" title="Тема есть в предложениях конкурентов"><i></i>Есть у конкурентов: ${esc(rivalNames(list))}</p>` : '');
const rivalsHtml = (list) => (list.length ? `<p class="basis-line"><b>У конкурентов:</b></p><ul class="riv-list">${list.map((k) => `<li>${esc(k.name)}${k.product ? ` — ${esc(k.product)}` : ''}: ${esc(k.quote ? `«${k.quote}»` : (k.note || k.offer))} <a href="${esc(k.url)}" target="_blank" rel="noopener noreferrer">страница ↗</a></li>`).join('')}</ul>` : '');

// Правая панель нового радара: те же группы и цвета, что кольца. Сначала то, что требует действия.
// Сила сигнала на карточке: сколько людей из всех в разборе и с какого числа площадок.
function strengthText(people, list, total) {
  if (!people) return 'отзывов нет';
  const k = platformsOf(list);
  return `${people} из ${total} ${plural(total, 'человека', 'человек', 'человек')} · ${k} ${plural(k, 'площадка', 'площадки', 'площадок')}`;
}
// Строка динамики: что показала бы та же сверка полгода назад — по датам отзывов.
function thenLine(dyn, p, t) {
  if (!dyn.ok) return '';
  const tip = `Сравнение по датам отзывов: та же сверка по отзывам, написанным до ${ruDate(dyn.cutDate)}`;
  if (p) {
    const was = premiseThen(p, dyn.cut);
    const text = was === p.status ? 'полгода назад — так же' : `полгода назад — ${STATUS_TITLE[was].toLowerCase()} <i>→</i> сейчас — ${STATUS_TITLE[p.status].toLowerCase()}`;
    return `<p class="then${was === p.status ? '' : ' moved'}" title="${esc(tip)}">${text}</p>`;
  }
  const was = themeThen(t, dyn.cut);
  const text = was.shown ? `полгода назад — ${peopleWord(was.people)}` : 'новая: полгода назад о ней писали меньше трёх человек';
  return `<p class="then${was.shown ? '' : ' moved'}" title="${esc(tip)}">${text}</p>`;
}
function dynamicsNote(dyn) {
  if (dyn.ok) return `<p class="dyn-note">Строка «полгода назад» — та же сверка по отзывам, написанным до ${ruDate(dyn.cutDate)}.</p>`;
  if (dyn.reason === 'fewold') return `<p class="dyn-note">Динамики нет: отзывов старше полугода мало (${peopleWord(dyn.before)}) — сравнивать не с чем.</p>`;
  if (dyn.reason === 'fewnew') return `<p class="dyn-note warn">Свежих отзывов за полгода мало (${peopleWord(dyn.after)}): радар описывает прошлое.</p>`;
  return '';
}
const importanceTag = (level, title) => (level === 3 ? `<span class="imp" title="${esc(title)}">важно</span>` : '');

function zonesOverviewHtml(ex) {
  const items = new Map(zoneItems(ex).map((it) => [it.key, it]));
  const total = ex.summary.people ?? 0;
  const dyn = dynamicsOf(ex);
  const order = editsOrder(ex);
  const rankOf = new Map(order.map((o, i) => [o.key, i]));
  const levelOf = new Map(order.map((o) => [o.key, o.importance]));
  const zb = (it) => `<span class="zb z-${it.zone}${it.checked ? '' : ' unchecked'}">${esc(it.label)}</span>`;
  const card = (it, { cls = '', top, name = '', title, label, action, body, rivals = [], then = '', imp = '' }) => `
      <article class="weak ${cls}" data-focus="${esc(it.key)}">
        <p class="weak-top">${zb(it)}${imp}${name ? `<span class="weak-name">${esc(name)}</span>` : ''}<span class="weak-n">${top}</span></p>
        ${then}
        <h3>${esc(title)}</h3>
        <p class="do"><b>${label}</b>${esc(action)}</p>
        ${rivalChip(rivals)}
      </article>`;
  const said = (n) => (n ? `${n} ${plural(n, 'отзыв', 'отзыва', 'отзывов')}` : 'отзывов нет');
  const premImp = (p) => importanceTag(p.critical, 'Важность для видения — оценка модели');

  const change = ex.premises.filter((p) => zoneOf(p.status) === 'change').map((p) => ({ p, it: items.get(`p:${p.id}`), h: hypothesisOf(ex, p) }))
    .sort((a, b) => (rankOf.get(a.it.key) ?? 99) - (rankOf.get(b.it.key) ?? 99))
    .map(({ p, it, h }) => card(it, {
      top: strengthText(it.people, [...p.confirms, ...p.contradicts], total),
      then: thenLine(dyn, p),
      imp: premImp(p),
      title: h?.text ?? p.text,
      label: 'Что поменять',
      rivals: p.competitors,
      action: h?.action ?? recOf(ex, p).action,
      body: `<p class="basis-line"><b>В видении:</b> ${esc(p.text)}</p>
        ${h ? `<p class="basis-line"><b>Как проверить:</b> ${esc(h.test)}</p>` : ''}
        ${quotesHtml([...p.contradicts, ...p.confirms], new Set(h?.basis ?? []))}
        ${rivalsHtml(p.competitors)}
        <button class="more" data-p="${esc(p.id)}">Все цитаты →</button>`,
    }) + '').join('');

  const out = themesOf(ex).map((t, j) => ({ t, it: items.get(`out:${j}`) }))
    .sort((a, b) => (rankOf.get(a.it.key) ?? 99) - (rankOf.get(b.it.key) ?? 99))
    .map(({ t, it }) => card(it, {
    cls: 'out',
    top: strengthText(t.people, t.items, total),
    then: thenLine(dyn, null, t),
    imp: importanceTag(levelOf.get(it.key), 'О теме пишут не меньше 10% людей разбора и не меньше 10 человек'),
    title: t.hypothesis?.text ?? t.title,
    label: 'Что добавить',
    rivals: t.competitors ?? [],
    action: t.hypothesis?.action ?? 'Решить, включать ли тему в видение: клиенты о ней говорят, а в видении её нет.',
    body: `${t.hypothesis ? `<p class="basis-line"><b>Как проверить:</b> ${esc(t.hypothesis.test)}</p>` : ''}
        ${quotesHtml(t.items, new Set())}
        ${rivalsHtml(t.competitors ?? [])}`,
  })).join('');

  // Без данных: сначала важное для видения — его стоит проверить первым.
  const check = ex.premises.filter((p) => p.status === 'nodata').map((p) => ({ p, it: items.get(`p:${p.id}`) }))
    .sort((a, b) => (b.p.critical ?? 2) - (a.p.critical ?? 2))
    .map(({ p, it }) => card(it, {
    cls: 'check',
    imp: premImp(p),
    top: it.people ? `${said(it.people)} — мало` : 'отзывов нет',
    title: p.text,
    label: 'Как проверить',
    rivals: p.competitors,
    action: p.check?.how ?? CHECK_DEFAULT,
    body: `${p.check?.ask ? `<p class="basis-line"><b>Вопрос клиентам:</b> ${esc(p.check.ask)}</p>` : ''}
        <p class="basis-line">Упоминаний клиентов по этой теме меньше трёх — подтвердить или опровергнуть её нечем.${p.check ? ' Способ проверки предложила модель.' : ''}</p>
        ${quotesHtml([...p.contradicts, ...p.confirms], new Set())}
        ${rivalsHtml(p.competitors)}`,
  })).join('');

  const keep = ex.premises.filter((p) => p.status === 'confirmed');
  const keepRows = keep.map((p) => ({ p, it: items.get(`p:${p.id}`) })).map(({ p, it }) => card(it, {
    top: strengthText(it.people, [...p.confirms, ...p.contradicts], total),
    then: thenLine(dyn, p),
    imp: premImp(p),
    title: p.text,
    label: 'Что сделать',
    rivals: p.competitors,
    action: 'Оставить как есть: клиенты это подтверждают.',
  })).join('');
  const c = zoneCounts(ex);
  // Категории — вкладками: открыта одна, остальные по нажатию.
  const tabs = [['change', 'Поменять', c.change, change], ['out', 'Добавить', c.out, out], ['check', 'Проверить', c.check, check], ['keep', 'Уже есть', c.keep, keepRows]];
  // По умолчанию показаны все; вкладка — фильтр, повторное нажатие его снимает.
  const active = tabs.find(([k, , n]) => k === state.ztab && n) ?? null;
  state.ztab = active ? active[0] : null;
  const shown = (active ? [active] : tabs).map(([, , , body]) => body).join('');
  // С чего начать: три главные правки — важность × слабость опоры (поменять или добавить).
  const why = (o) => {
    const imp = IMPORTANCE_TITLE[o.importance];
    if (o.kind === 'theme') return `пишут ${o.people} из ${ex.summary.people} человек · в видении нет`;
    return `${imp} · ${o.status === 'diverges' ? 'клиенты оспаривают' : 'мнения клиентов разделились'}`;
  };
  const titleOf = (o) => (o.kind === 'theme' ? (themesOf(ex)[Number(o.id)].hypothesis?.text ?? themesOf(ex)[Number(o.id)].title) : (hypothesisOf(ex, premise(o.id))?.text ?? premise(o.id).text));
  const first = active ? '' : order.slice(0, 3).map((o) => `
        <li data-focus="${esc(o.key)}">${zb(items.get(o.key))}<span><b>${esc(titleOf(o))}</b><small>${esc(why(o))}</small></span></li>`).join('');
  const firstBlock = first ? `<section class="first3"><h3>С чего начать</h3><ol>${first}</ol><p class="fine">Порядок: важность × слабость опоры. Важность утверждения видения оценивает модель, у темы вне видения — сколько людей о ней пишет.</p></section>` : '';
  const tabBar = tabs.map(([k, title, n]) => `<button data-ztab="${k}" aria-pressed="${k === state.ztab}" aria-selected="${k === state.ztab}"${n ? '' : ' disabled'}><i class="tdot t-${k}"></i>${title} <b>${n}</b></button>`).join('');
  return `
    <div class="insp-head"><h2 class="over-title">Гипотезы</h2><span class="head-acts"><button class="back" data-act="home">← Новый разбор</button></span></div>
    <div class="ev-tabs ztabs" role="group" aria-label="Фильтр по категориям">${tabBar}</div>
    <div class="insp-scroll over">
      ${firstBlock}${dynamicsNote(dyn)}
      <section>${shown || '<p class="none">Гипотез нет.</p>'}</section>
      <button class="more" data-act="download">Скачать текстом</button>
    </div>`;
}

// ---------- Своё видение: сцена, пока идёт разбор ----------

function setupLive() {
  state.ex = null;
  state.view = 'desk';
  state.phase = 'waiting';
  state.mode = 'radar';
  state.run += 1;
  scene = layout([], 0);
  app.innerHTML = sceneHtml(esc(normText(state.own.vision)), true);
  $('desk').classList.add('waiting');
  $('headline').innerHTML = esc(state.own.product || 'Разбор идёт');
  // Ход разбора — в карточке под радаром; «Остановить» — справа в строке хода, без таймера:
  // карточка той же высоты, что и после разбора.
  $('ticker').insertAdjacentHTML('beforebegin', '<button type="button" class="live-stop" data-act="cancel">Остановить</button>');
  $('ticker').textContent = 'читаю видение';
  barTitle.textContent = '';
  barActs.innerHTML = '';
}

// Заготовка разбора, пока он идёт: утверждения видения без данных — все в центре радара.
const liveExample = (premises) => ({
  title: state.own.product, vision: state.own.vision, meta: {}, problems: [], competitors: [], outside: [], hypotheses: [],
  summary: { people: 0, mentions: 0 },
  premises: premises.map((p) => ({ ...p, status: 'nodata', confirms: [], contradicts: [], competitors: [] })),
});

const STEP_WORDS = ['читаю видение', 'ищу, что говорят клиенты', 'размечаю отзывы и сверяю цитаты', 'ищу конкурентов', 'формулирую гипотезы', 'ищу, чего нет в видении', 'собираю радар'];
function showLive(job) {
  const desk = $('desk');
  if (!desk || state.phase !== 'waiting') return;
  if (job.partial?.product) $('headline').innerHTML = esc(job.partial.product);
  const premises = job.partial?.premises ?? [];
  if (premises.length && !$('blips').children.length) {
    const ex0 = liveExample(premises);
    $('vision').innerHTML = markedVision(zonesView(ex0));
    const start = startZones(ex0);
    $('blips').innerHTML = [...start.values()].map((it) => zoneBlipSvg(it, true)).join('');
    $('premises').innerHTML = ex0.premises.map((p, i) => premiseRow(p, i, 'nodata', true)).join('');
    let delay = 0;
    for (const m of $('vision').querySelectorAll('mark.anchor')) {
      setTimeout(() => {
        if (!m.isConnected) return;
        m.classList.add('on');
        const r = m.getBoundingClientRect();
        for (const id of m.dataset.ps.split(' ')) {
          const it = start.get(`p:${id}`);
          if (!it) continue;
          if (!reducedMotion()) fly({ x: r.left + r.width / 2, y: r.top + r.height / 2 }, onScreen(it), 'token', 650, it.label);
          setTimeout(() => zblip(it.key)?.classList.remove('off'), 640);
          $('premises')?.querySelector(`[data-p="${CSS.escape(id)}"]`)?.classList.remove('off');
        }
      }, delay);
      delay += 330;
    }
    tally('premises', premises.length);
  }
  // Строка хода: что модель ищет или читает сейчас; без действия — название текущего шага.
  const trail = job.partial?.trail ?? [];
  const last = trail.at(-1);
  const running = (job.steps ?? []).findIndex((st) => st.state === 'run');
  $('ticker').textContent = last && running > 0 && running < 4 ? (last.kind === 'search' ? `ищу: ${last.text}` : `читаю: ${last.text}`) : (STEP_WORDS[running] ?? 'разбираю');
  // В углу — площадки, которые модель уже открыла.
  const hosts = [...new Set(trail.filter((t) => t.kind === 'fetch' && t.text).map((t) => { try { return new URL(t.text.startsWith('http') ? t.text : `https://${t.text}`).host.replace(/^www\./, ''); } catch { return t.text; } }))];
  if (hosts.length) $('corner-src').innerHTML = `<p class="label">Модель читает</p><ul>${hosts.slice(-5).map((h) => `<li>${esc(h)}</li>`).join('')}</ul>`;
  if (job.partial?.mentions !== undefined) tally('mentions', job.partial.mentions);
  if (job.partial?.marks !== undefined) tally('marks', job.partial.marks);
  if (job.partial?.competitors) tally('rivals', job.partial.competitors.length);
  if (job.partial?.hypotheses !== undefined) tally('hyps', job.partial.hypotheses);
  if (job.partial?.outside !== undefined) tally('out', job.partial.outside);
}

// ---------- Пульт ----------

function headline(ex) {
  const c = ex.summary.counts;
  const n = ex.summary.premises;
  if (c.diverges) return `<span class="accent diverges">${c.diverges} из ${n}</span> ${plural(c.diverges, 'расходится', 'расходятся', 'расходятся')}`;
  // Без расхождений заголовок называет самую большую группу: без данных или под вопросом.
  if (c.nodata > c.question) return `<span class="accent nodata">${c.nodata} из ${n}</span> без данных`;
  if (c.question) return `<span class="accent question">${c.question} из ${n}</span> под вопросом`;
  return `<span class="accent confirmed">Все ${n}</span> ${plural(n, 'подтверждается', 'подтверждаются', 'подтверждаются')}`;
}

function defaultTab(p) {
  const h = state.ex && hypothesisOf(state.ex, p);
  if (h) {
    const inCon = p.contradicts.filter((e) => h.basis.includes(e.mention)).length;
    const inPro = p.confirms.filter((e) => h.basis.includes(e.mention)).length;
    if (inCon || inPro) return inCon >= inPro ? 'con' : 'pro';
  }
  const has = { con: p.contradicts.length, pro: p.confirms.length, riv: p.competitors.length };
  const first = (...order) => order.find((k) => has[k]) ?? 'con';
  if (p.status === 'confirmed') return first('pro', 'riv', 'con');
  if (p.status === 'diverges') return first('con', 'riv', 'pro');
  if (has.riv && has.pro > has.con) return 'riv';
  return has.con >= has.pro ? first('con', 'pro', 'riv') : first('pro', 'con', 'riv');
}

// Правая панель по умолчанию: слабые места и что поменять. Сначала гипотезы по предпосылкам видения,
// затем по темам, которых в видении нет. Основания (цитаты, источники, способ проверки) — по нажатию.
const ORDER = { diverges: 0, question: 1, nodata: 2, confirmed: 3 };
function quotesHtml(list, basis, limit = 6) {
  const rows = [...list].sort((a, b) => Number(basis.has(b.mention)) - Number(basis.has(a.mention))).slice(0, limit);
  return `<ol class="ev-list">${rows.map((e) => `
    <li class="ev">
      <details><summary><mark>${esc(e.quote)}</mark></summary><p class="ctx">${snippet(e, 160)}</p></details>
      <p class="src">${evidenceMeta(e)}</p>
    </li>`).join('')}</ol>`;
}
function overviewHtml(ex) {
  const hyps = [...(ex.hypotheses ?? [])].map((h) => ({ h, p: premise(h.premise) }))
    .sort((a, b) => ORDER[a.p.status] - ORDER[b.p.status] || b.h.people - a.h.people);
  const inVision = hyps.map(({ h, p }) => `
      <article class="weak" data-focus="p:${esc(p.id)}">
        <p class="weak-top"><span class="badge ${p.status}"><b>${numberOf(p.id)}</b></span><span class="tag ${p.status}">${STATUS_TITLE[p.status]}</span><span class="weak-n">против ${p.contradicts.length} · за ${p.confirms.length}</span></p>
        <h3>${esc(h.text)}</h3>
        <p class="do"><b>Что поменять</b>${esc(h.action)}</p>
        <details class="basis"><summary>На чём основано</summary>
          <p class="basis-line"><b>Предпосылка видения:</b> ${esc(p.text)}</p>
          <p class="basis-line"><b>Как проверить:</b> ${esc(h.test)}</p>
          ${quotesHtml([...p.contradicts, ...p.confirms], new Set(h.basis))}
          <button class="more" data-p="${esc(p.id)}">Все цитаты и конкуренты →</button>
        </details>
      </article>`).join('');
  const themes = themesOf(ex).map((t, j) => ({ t, j }));
  const beyond = themes.filter(({ t }) => t.hypothesis).map(({ t, j }) => `
      <article class="weak out" data-focus="out:${j}">
        <p class="weak-top"><span class="dot-out"></span><span class="tag out">${esc(t.title)}</span><span class="weak-n">${peopleWord(t.people)}</span></p>
        <h3>${esc(t.hypothesis.text)}</h3>
        <p class="do"><b>Что поменять</b>${esc(t.hypothesis.action)}</p>
        <details class="basis"><summary>На чём основано</summary>
          <p class="basis-line"><b>Как проверить:</b> ${esc(t.hypothesis.test)}</p>
          ${quotesHtml(t.items, new Set())}
        </details>
      </article>`).join('');
  const plain = themes.filter(({ t }) => !t.hypothesis).map(({ t, j }) => `
      <details class="theme" data-focus="out:${j}"><summary><b>${esc(t.title)}</b><span>${peopleWord(t.people)}</span></summary>${quotesHtml(t.items, new Set())}</details>`).join('');
  const rest = ex.premises.filter((p) => !hypothesisOf(ex, p));
  const restRows = rest.map((p) => `<li><button class="row" data-p="${esc(p.id)}"><span class="badge ${p.status}"><b>${numberOf(p.id)}</b></span><span class="row-text"><b>${esc(p.text)}</b><span>${esc(recOf(ex, p).action)}</span></span></button></li>`).join('');
  const total = hyps.length + themes.filter(({ t }) => t.hypothesis).length;
  return `
    <div class="insp-head"><h2 class="over-title">Что поменять</h2><span class="over-n" title="Гипотезы формулирует модель — это трактовка. Программа показывает гипотезу, только если её опора — проверенные дословные цитаты клиентов.">${total} · трактовка</span></div>
    <div class="insp-scroll over">
      ${inVision ? `<section><p class="label">В видении сказано, клиенты говорят другое</p>${inVision}</section>` : ''}
      ${beyond ? `<section><p class="label">В видении этого нет, клиенты говорят</p>${beyond}</section>` : ''}
      ${total ? '' : '<p class="none">Слабых мест с проверенной опорой не найдено: данных мало или клиенты согласны с видением.</p>'}
      ${plain ? `<section><p class="label">Вне видения, без гипотезы</p><div class="themes">${plain}</div></section>` : ''}
      ${restRows ? `<details class="rest"><summary>Остальные предпосылки <span>${rest.length}</span></summary><ol>${restRows}</ol></details>` : ''}
      <button class="more" data-act="download">Скачать текстом</button>
    </div>`;
}
// Подсветка на радаре того, о чём пункт панели: точка предпосылки или точка темы под радаром.
function focusOn(key) {
  const [kind, id] = key.split(':');
  document.querySelectorAll('#desk [data-p]').forEach((el) => el.classList.toggle('sel', kind === 'p' && (el.dataset.ps ?? el.dataset.p).split(' ').includes(id)));
  document.querySelectorAll('.node.out').forEach((n) => n.classList.toggle('sel', kind === 'out' && n.dataset.node === `out:${id}`));
  document.querySelectorAll('#blips [data-t]').forEach((n) => n.classList.toggle('sel', kind === 'out' && n.dataset.t === id));
  document.querySelectorAll('#inspector [data-focus]').forEach((a) => a.classList.toggle('on', a.dataset.focus === key));
}
// Подробный вид темы вне видения: гипотеза и сразу раскрытые основания.
function themeDetailHtml(ex, j) {
  const t = themesOf(ex)[j];
  const it = zoneItems(ex).find((x) => x.key === `out:${j}`);
  const h = t.hypothesis;
  return `
    <div class="insp-head">
      <span class="zb z-out">${esc(it.label)}</span>
      <span class="tag confirmed">Нет в видении</span>
      <span class="nav"><button class="back" data-act="overview">← Назад</button></span>
    </div>
    <div class="insp-scroll">
      <p class="facts"><span>${t.people} ${plural(t.people, 'отзыв', 'отзыва', 'отзывов')}</span>${t.tone ? `<span title="Тон оценивает модель">жалуются ${t.tone.complaints} · хвалят ${t.tone.praises}</span>` : ''}${(t.competitors ?? []).length ? `<span>у конкурентов: ${esc(rivalNames(t.competitors))}</span>` : ''}</p>
      <p class="prem-line show">${esc(t.title)}</p>
      ${h ? `<section class="hyp">
        <p class="label">Гипотеза</p>
        <h2>${esc(h.text)}</h2>
        <dl><dt>Что добавить</dt><dd>${esc(h.action)}</dd><dt>Как проверить</dt><dd>${esc(h.test)}</dd></dl>
      </section>` : `<h2>${esc(t.title)}</h2>`}
      <p class="label">На чём основано</p>
      ${quotesHtml(t.items, new Set(), 50)}
      ${rivalsHtml(t.competitors ?? [])}
    </div>`;
}
function showTheme(j) {
  if (state.phase !== 'ready' || !themesOf(state.ex)[j]) return;
  state.sel = null;
  $('inspector').innerHTML = themeDetailHtml(state.ex, j);
  focusOn(`out:${j}`);
}

function showOverview(focus) {
  if (state.phase !== 'ready') return;
  state.sel = null;
  $('inspector').innerHTML = zonesOn(state.ex) ? zonesOverviewHtml(state.ex) : overviewHtml(state.ex);
  focusOn(focus ?? '-:-');
  if (focus) {
    const el = $('inspector').querySelector(`[data-focus="${CSS.escape(focus)}"]`);
    // Основания раскрывает только сам пользователь, нажатием на «На чём основано».
    if (el) el.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }
}

function inspectorHtml(ex, p) {
  const r = recOf(ex, p);
  const h = hypothesisOf(ex, p);
  const basis = new Set(h?.basis ?? []);
  const basisFirst = (list) => [...list].sort((a, b) => Number(basis.has(b.mention)) - Number(basis.has(a.mention)));
  const c = p.confirms.length;
  const d = p.contradicts.length;
  const counts = { con: d, pro: c, riv: p.competitors.length };
  const names = { con: 'Против', pro: 'За', riv: 'Конкуренты' };
  const tab = counts[state.tab] ? state.tab : defaultTab(p);
  const tabBar = Object.keys(names).filter((k) => counts[k])
    .map((k) => `<button role="tab" data-tab="${k}" aria-selected="${k === tab}">${names[k]} <b>${counts[k]}</b></button>`).join('');
  const list = tab === 'riv'
    ? p.competitors.map((k) => `
        <li class="ev">
          <details><summary>${esc(k.name)}${k.product ? ` — ${esc(k.product)}` : ''}</summary><p class="ctx">${esc(k.offer)}</p></details>
          ${k.note ? `<p class="note">${esc(k.note)}</p>` : ''}
          <p class="src"><a href="${esc(k.url)}" target="_blank" rel="noopener noreferrer">страница продукта ↗</a></p>
        </li>`).join('')
    : basisFirst(tab === 'con' ? p.contradicts : p.confirms).map((e) => `
        <li class="ev${basis.has(e.mention) ? ' basis' : ''}">
          <details><summary><mark>${esc(e.quote)}</mark></summary><p class="ctx">${snippet(e, 160)}</p></details>
          <p class="src">${basis.has(e.mention) ? '<b>опора гипотезы</b> · ' : ''}${evidenceMeta(e)}</p>
        </li>`).join('');
  const m = measure(c, d, scene?.people ?? 0);
  const facts = `<p class="facts">${[
    `<span title="Доля людей, чьи упоминания касаются этой темы">охват ${Math.round(m.reach * 100)}%</span>`,
    KINDS.includes(p.kind) && !zonesOn(ex) ? `<span title="Тип предпосылки — сектор радара (оценка модели)">${KIND_TITLE[p.kind].toLowerCase()}</span>` : '',
    p.critical && !zonesOn(ex) ? `<span title="Насколько видение зависит от этой предпосылки (оценка модели)">критичность ${CRITICAL_TITLE[p.critical]}</span>` : '',
    p.competitors.length ? `<span title="Предложений конкурентов, задевающих предпосылку">конкуренты ${p.competitors.length}</span>` : '',
  ].join('')}</p>`;
  // Рекомендация — продолжение гипотезы. Без гипотезы остаётся действие по правилу статуса.
  const lead = h ? `
      <p class="prem-line" title="${esc(p.text)}">${esc(p.text)}</p>
      <section class="hyp">
        <p class="label">Гипотеза <span title="Формулировку дала модель по цитатам клиентов. Программа проверила опору: отмеченные цитаты, людей — ${h.people}.">· трактовка</span></p>
        <h2>${esc(h.text)}</h2>
        <dl>
          <dt>Что сделать</dt><dd>${esc(h.action)}</dd>
          <dt>Как проверить</dt><dd>${esc(h.test)}</dd>
        </dl>
      </section>` : `
      <h2>${esc(p.text)}</h2>
      ${zonesOn(ex) && p.status === 'nodata'
    ? `<p class="do"><b>Как проверить</b>${esc(p.check?.how ?? CHECK_DEFAULT)}</p>${p.check?.ask ? `<p class="basis-line"><b>Вопрос клиентам:</b> ${esc(p.check.ask)}</p>` : ''}`
    : `<details class="todo"><summary>${esc(r.action)}</summary><p>${esc(r.reason)}</p></details>`}`;
  const scale = c + d
    ? `<div class="scale" role="img" aria-label="Против ${d}, за ${c}">${d ? `<i class="con" style="flex:${d}"></i>` : ''}${c ? `<i class="pro" style="flex:${c}"></i>` : ''}</div>`
    : '';
  return `
    <div class="insp-head">
      <span class="badge ${zonesOn(ex) ? zoneStatus(p.status) : p.status}"><b>${numberOf(p.id)}</b></span>
      <span class="tag ${zonesOn(ex) ? zoneStatus(p.status) : p.status}">${zonesOn(ex) ? ZTAG[p.status] : STATUS_TITLE[p.status]}</span>
      ${p.shift && !zonesOn(ex) ? '<span class="shift" title="Ранние и поздние упоминания дают разный статус">сместилась</span>' : ''}
      <span class="nav">
        ${zonesOn(ex) ? '<button class="back" data-act="overview">← Назад</button>' : `<button data-act="overview" title="К списку: что поменять" aria-label="К списку: что поменять">☰</button>
        <button data-act="prev" aria-label="Предыдущая предпосылка">←</button>`}
        ${zonesOn(ex) ? '' : '<button data-act="next" aria-label="Следующая предпосылка">→</button>'}
      </span>
    </div>
    <div class="insp-scroll">
      ${facts}
      ${lead}
      ${tabBar ? `<details class="basis"${state.basisOpen || zonesOn(ex) ? ' open' : ''}><summary${zonesOn(ex) ? ' tabindex="-1"' : ''}>На чём основано</summary>${scale}<div class="ev-tabs" role="tablist" aria-label="Что говорит об этой предпосылке">${tabBar}</div><ol class="ev-list">${list}</ol></details>` : '<p class="none">Данных нет</p>'}
    </div>`;
}

function select(id, { scroll = true, keepTab = false } = {}) {
  const p = premise(id);
  if (!p || state.phase !== 'ready') return;
  state.sel = id;
  state.basisOpen = keepTab; // вкладку меняют уже в раскрытом блоке
  if (!keepTab) state.tab = defaultTab(p);
  document.querySelectorAll('.node.out, #blips [data-t]').forEach((n) => n.classList.remove('sel'));
  document.querySelectorAll('#desk [data-p]').forEach((el) => el.classList.toggle('sel', (el.dataset.ps ?? el.dataset.p).split(' ').includes(id)));
  const box = $('inspector');
  box.innerHTML = inspectorHtml(state.ex, p);
  if (scroll && narrow()) box.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
}

function step(delta) {
  const list = state.ex.premises;
  const at = list.findIndex((p) => p.id === state.sel);
  select(list[(at + delta + list.length) % list.length].id, { scroll: false });
}

// ---------- Листы: рекомендации и источники ----------

const sheetHead = (title) => `<div class="sheet-head"><h2>${title}</h2><button class="close" data-act="close" aria-label="Закрыть">×</button></div>`;

function recsHtml(ex) {
  const row = (p, title, sub, hint) => `<li><button class="row" data-pick="${esc(p.id)}" title="${esc(hint)}"><span class="badge ${p.status}"><b>${numberOf(p.id)}</b></span><span class="row-text"><b>${esc(title)}</b><span>${esc(sub)}</span></span></button></li>`;
  const hyps = [...(ex.hypotheses ?? [])].sort((a, b) => b.people - a.people);
  const withHyp = hyps.map((h) => row(premise(h.premise), h.text, h.action, `Как проверить: ${h.test}`)).join('');
  const rest = ex.premises.filter((p) => !hypothesisOf(ex, p));
  const without = rest.map((p) => { const r = recOf(ex, p); return row(p, p.text, r.action, r.reason); }).join('');
  return `${sheetHead('Гипотезы')}
    <div class="sheet-body">
      ${withHyp ? `<section><h3>Что проверить и поменять <span>${hyps.length}</span></h3><ol>${withHyp}</ol></section>` : ''}
      ${without ? `<section><h3>Без гипотезы <span>${rest.length}</span></h3><ol>${without}</ol></section>` : ''}
    </div>
    <div class="sheet-foot"><button class="primary" data-act="download">Скачать текстом</button></div>`;
}

function sourcesHtml(ex) {
  const sources = sourcesOf(ex).map(([name, n]) => `<li><span>${esc(name)}</span><span>${n}</span></li>`).join('');
  const rivals = ex.competitors.map((k) => `<li><span><a href="${esc(k.url)}" target="_blank" rel="noopener noreferrer">${esc(k.name)} ↗</a></span><span>${esc(k.product)}</span></li>`).join('');
  const took = ex.meta.seconds ? `Разбор занял ${ex.meta.seconds >= 60 ? `${Math.floor(ex.meta.seconds / 60)} мин ` : ''}${ex.meta.seconds % 60} с.` : '';
  const checked = ex.meta.labels ? `Проверку дословности прошли ${ex.summary.marks} из ${ex.meta.labels} отметок модели.` : '';
  const rule = 'Статусы считает программа по правилу; цитата показывается, только если дословно найдена в тексте упоминания; несколько упоминаний одного автора — один голос. Гипотезу формулирует модель; она показывается, только если её опора — проверенные цитаты минимум двух людей.';
  const notes = [howObtained(ex), took, checked, rule, ...ex.problems].filter(Boolean).map((t) => `<p>${esc(t)}</p>`).join('');
  return `${sheetHead('Источники')}
    <div class="sheet-body">
      <section><h3>Упоминания <span>${ex.summary.mentions}</span></h3><ul class="pairs">${sources || '<li><span>Нет</span><span></span></li>'}</ul></section>
      ${rivals ? `<section id="sheet-rivals"><h3>Конкуренты <span>${ex.competitors.length}</span></h3><ul class="pairs">${rivals}</ul></section>` : ''}
      <details class="how"><summary>Как получено</summary>${notes}</details>
    </div>`;
}

// О чём клиенты говорят, а видение молчит. Название темы — от модели, цитаты и число людей — проверены кодом.
function outsideHtml(ex, open = -1) {
  const themes = themesOf(ex).map((t, i) => `
      <details class="theme"${i === open ? ' open' : ''}>
        <summary><b>${esc(t.title)}</b><span>${peopleWord(t.people)}</span></summary>
        <ul>${t.items.map((e) => `
          <li class="ev">
            <details><summary><mark>${esc(e.quote)}</mark></summary><p class="ctx">${snippet(e, 160)}</p></details>
            <p class="src">${evidenceMeta(e)}</p>
          </li>`).join('')}</ul>
      </details>`).join('');
  return `${sheetHead('Вне видения')}
    <div class="sheet-body">
      <p class="sheet-lead">Клиенты об этом говорят, видение — нет.</p>
      <section class="themes">${themes || '<p class="none">Тем, о которых говорят минимум три человека и которых нет в видении, не найдено.</p>'}</section>
      <details class="how"><summary>Как получено</summary><p>Темы выделяет и называет модель — это трактовка. Программа оставляет тему, только если в её названии есть слова, которых нет в видении, а дословные цитаты нашлись минимум у трёх людей; несколько упоминаний одного автора — один человек.</p></details>
    </div>`;
}

// Сводка по всем готовым разборам: где видение дальше всего от клиентов и общие темы вне видения.
function portfolioHtml(pf) {
  const rows = pf.products.map((e) => `
        <li><button class="port-row" data-ex="${esc(e.id)}"><b>${esc(e.title)}</b>${statusBar(e.zones)}<span>${e.edits} из ${e.all}</span></button></li>`).join('');
  const common = pf.common.map((g) => `
        <li><p class="cg-top"><b>${esc(g.title)}</b><span>${g.products} ${plural(g.products, 'продукт', 'продукта', 'продуктов')} · ${peopleWord(g.people)}</span></p>
          <p class="cg-items">${g.items.map((t) => `<button data-ex="${esc(t.id)}">${esc(t.product)}</button> — ${esc(t.theme)} (${t.people})`).join('<br>')}</p></li>`).join('');
  return `${sheetHead(`Сводка по ${pf.products.length} продуктам`)}
    <div class="sheet-body">
      <p class="sheet-lead">Где видение дальше всего от клиентов и о чём клиенты разных продуктов говорят одно и то же, а в видениях этого нет.</p>
      <section><h3>Дальше всего от клиентов <span>поменять или добавить</span></h3><ol class="port">${rows}</ol></section>
      ${common ? `<section><h3>Общие темы вне видения <span>${pf.common.length}</span></h3><ul class="common">${common}</ul></section>` : ''}
      <details class="how"><summary>Как получено</summary><p>Доля — сколько тем радара продукта надо поменять или добавить, из всех его тем; считает программа. Общие темы — группы тем вне видения разных продуктов: группы предложила модель, это трактовка. Программа оставила группу, только если в ней темы минимум двух продуктов и каждая тема есть в разборе своего продукта. Люди в группе — сумма по продуктам.</p></details>
    </div>`;
}

function openSheet(kind, open) {
  sheet.innerHTML = kind === 'portfolio' ? portfolioHtml(state.portfolio) : kind === 'recs' ? recsHtml(state.ex) : kind === 'outside' ? outsideHtml(state.ex, open) : sourcesHtml(state.ex);
  if (!sheet.open) sheet.showModal();
}

// ---------- Запуск ----------

// Тур: сам запускается один раз — при первом заходе на главную; два шага там, затем по нажатию на плитку
// открывается пример и тур продолжается на пульте. Повторно — только целиком: «Тур по сервису» на главной.
// Адрес с ?tour запускает его всегда, ?tour=auto — с шагами по таймеру (для записи ролика).
// Отключить: «Пропустить тур» или Esc — больше сам не появится; ?tour=off — не появится вовсе.
const STORY_STEPS = 5; // карточки рассказа во время сборки: видение, отзывы, сверка, вне видения, конкуренты
const TOUR_TOTAL = HOME_STEPS.length + STORY_STEPS + DESK_STEPS.length;
const tourAuto = query.get('tour') === 'auto';
let tourNext = false; // тур начался на главной — продолжить его на пульте, когда радар соберётся
const remember = () => { try { localStorage.setItem('radar-tour-seen', '1'); } catch { /* не запомнится — не страшно */ } };
function tourWanted() {
  if (query.get('tour') === 'off') { remember(); return false; }
  if (query.has('tour')) return true;
  try { return !localStorage.getItem('radar-tour-seen'); } catch { return false; }
}
function maybeHomeTour() {
  if (state.view !== 'start' || !state.index.length || !tourWanted()) return;
  remember();
  setTimeout(() => { if (state.view === 'start') runHomeTour(); }, 600);
}
function runHomeTour() {
  startTour({ steps: HOME_STEPS, total: TOUR_TOTAL, auto: tourAuto, onAct: () => { tourNext = true; state.tourFromHome = true; } });
}
function maybeTour() {
  // Тур один и всегда с начала: на пульте он только продолжается, если начался на главной.
  if (!tourNext) return;
  tourNext = false;
  const run = state.run;
  const from = HOME_STEPS.length + STORY_STEPS;
  setTimeout(() => {
    if (state.run !== run || state.phase !== 'ready' || !zonesOn(state.ex)) return;
    startTour({ steps: DESK_STEPS, from, total: TOUR_TOTAL, auto: tourAuto });
  }, 900);
}

function goHome() {
  stopTour();
  endNarrate();
  state.stopWatch?.();
  state.run += 1;
  state.view = 'start';
  state.phase = 'idle';
  state.ex = null;
  state.job = null;
  fx.innerHTML = '';
  barTitle.textContent = '';
  barActs.innerHTML = '';
  app.innerHTML = viewStart();
  window.scrollTo(0, 0);
}

async function openExample(id) {
  try {
    build(await loadExample(id));
  } catch (e) {
    state.notice = `Пример не открылся: ${esc(e.message)}`;
    goHome();
  }
}

const fileText = (role) => state.form.files.filter((f) => f.role === role).map((f) => f.text).join('\n');

// Короткая первая строка поля — название продукта, остальное — видение.
function splitProduct(text) {
  const lines = String(text).trim().split(/\n+/);
  const first = lines[0].trim();
  if (lines.length < 2 || first.length > 60 || /[.!?…]$/.test(first)) return { product: '', vision: String(text).trim() };
  return { product: first.replace(/[:—-]\s*$/, '').trim(), vision: lines.slice(1).join('\n').trim() };
}

async function startOwn() {
  state.own = splitProduct(state.form.vision);
  const mentionsText = fileText('mentions');
  const competitorsText = fileText('competitors');
  const mode = (text) => (state.form.web ? 'search' : (text ? 'mine' : 'none'));
  let id;
  try {
    id = await startJob({ ...state.own, mentionsText, competitorsText, mentionsMode: mode(mentionsText), competitorsMode: mode(competitorsText) });
  } catch (e) {
    state.notice = `Не запущено: ${esc(e.message)}`;
    app.innerHTML = viewStart();
    return;
  }
  state.notice = '';
  state.jobId = id;
  state.job = { id, state: 'running', startedAt: Date.now(), steps: [], partial: {} };
  setupLive();
  state.stopWatch?.();
  state.stopWatch = watchJob(id, onJob);
}

function onJob(job) {
  if (state.jobId !== job.id || state.phase !== 'waiting') return;
  state.job = job;
  if (job.state === 'running') { showLive(job); return; }
  if (job.state === 'done' && job.result) { build(job.result, { fromMarks: true }); return; }
  state.notice = job.state === 'cancelled' ? 'Разбор остановлен' : `Не выполнено: ${esc(job.error || 'причина неизвестна')}`;
  goHome();
}

// Модель проверена и не подключена: свой разбор недоступен. Пока проверка идёт, кнопка активна.
const engineOff = () => Boolean(state.engine) && !engineReady(state.engine);
function showEngine(st) {
  state.engine = st;
  document.querySelectorAll('[data-go]').forEach((el) => { el.disabled = engineOff(); el.title = engineOff() ? engineLine(st) : ''; });
  document.querySelectorAll('[data-needs-engine]').forEach((el) => { el.disabled = engineOff(); });
  document.querySelectorAll('[data-engine-note]').forEach((el) => { el.hidden = !engineOff(); });
}

// ---------- События ----------

document.addEventListener('click', (ev) => {
  const t = ev.target;
  if (t === sheet) { sheet.close(); return; }
  const ex = t.closest('[data-ex]');
  if (ex) { if (sheet.open) sheet.close(); openExample(ex.dataset.ex); return; }
  const role = t.closest('[data-role]');
  if (role) {
    const f = state.form.files[Number(role.dataset.role)];
    const order = Object.keys(ROLES);
    f.role = order[(order.indexOf(f.role) + 1) % order.length];
    if (f.role === 'vision') state.form.vision = f.text.trim();
    app.innerHTML = viewStart();
    return;
  }
  const drop = t.closest('[data-drop]');
  if (drop) { state.form.files.splice(Number(drop.dataset.drop), 1); app.innerHTML = viewStart(); return; }
  const viewBtn = t.closest('[data-view]');
  if (viewBtn && state.phase === 'ready') { setMode(viewBtn.dataset.view); return; }
  const tab = t.closest('[data-tab]');
  if (tab) { state.tab = tab.dataset.tab; select(state.sel, { scroll: false, keepTab: true }); return; }
  const pick = t.closest('[data-pick]');
  if (pick) { sheet.close(); select(pick.dataset.pick); return; }
  const act = t.closest('[data-act]')?.dataset.act;
  if (act === 'home') { goHome(); return; }
  if (act === 'home-tour') { runHomeTour(); return; }
  if (act === 'examples') { document.getElementById('examples')?.scrollIntoView({ block: 'start' }); return; }
  if (act === 'web') { state.form.web = !state.form.web; t.closest('[data-act]').setAttribute('aria-pressed', String(state.form.web)); return; }
  if (act === 'skip' && state.ex) { settle(state.ex); return; }
  if (act === 'replay' && state.ex) { build(state.ex); return; }
  if (act === 'cancel' && state.jobId) { cancelJob(state.jobId).catch(() => {}); return; }
  if (act === 'recs' || act === 'sources' || act === 'outside') { openSheet(act); return; }
  if (act === 'portfolio' && state.portfolio) { openSheet('portfolio'); return; }
  // «Конкуренты ↗» — тот же лист, что у «Отзывы клиентов ↗», сразу на разделе конкурентов.
  if (act === 'rivals') { openSheet('sources'); $('sheet-rivals')?.scrollIntoView({ block: 'start' }); return; }
  if (act === 'close') { sheet.close(); return; }
  if (act === 'download') { downloadText(state.ex); return; }
  if (act === 'overview') { showOverview(); return; }
  if (act === 'prev') { step(-1); return; }
  if (act === 'next') { step(1); return; }
  const node = t.closest('.node');
  if (node && state.phase === 'ready') { const [kind, j] = node.dataset.node.split(':'); if (kind === 'out') showOverview(`out:${j}`); else openSheet('sources'); return; }
  const ztab = t.closest('[data-ztab]');
  if (ztab) { state.ztab = state.ztab === ztab.dataset.ztab ? null : ztab.dataset.ztab; showOverview(); return; }
  const theme = t.closest('#blips [data-t]');
  if (theme && state.phase === 'ready') { showTheme(Number(theme.dataset.t)); return; }
  const p = t.closest('#desk [data-p]');
  if (p) { select(p.dataset.p); return; }
  const vm = t.closest('[data-vmode]');
  if (vm) { setVisionMode(vm.dataset.vmode); return; }
  const weak = t.closest('#inspector [data-focus], .vision [data-focus]');
  if (weak && !t.closest('a')) {
    const [kind, id] = weak.dataset.focus.split(':');
    if (zonesOn(state.ex)) { if (kind === 'out') showTheme(Number(id)); else select(id); } else focusOn(weak.dataset.focus);
  }
});

// Сегмент радара — кольцо и четверть: что значит попадание темы в него. Карточка появляется при наведении на сегмент.
const SEG_TITLE = {
  out: { '1,1': 'Срочно догонять', '-1,1': 'Боль, которую можно закрыть первыми', '1,-1': 'Обязательный минимум — стоит вписать в видение', '-1,-1': 'Сильная сторона, которой нет в видении' },
  change: { '1,1': 'Исправлять в первую очередь: у конкурентов это есть', '-1,1': 'Исправить то, что обещано в видении', '1,-1': 'Довести до уровня конкурентов', '-1,-1': 'Довести — и это станет отличием продукта' },
  in: { '1,1': 'Проверить: данных мало или есть жалобы', '-1,1': 'Проверить: данных мало или есть жалобы', '1,-1': 'Обязательный минимум — сохранить', '-1,-1': 'Отличие продукта' },
};
function segmentAt(ev) {
  const m = $('radar')?.getScreenCTM();
  if (!m) return null;
  const x = (ev.clientX - m.e) / m.a - C.x;
  const y = (ev.clientY - m.f) / m.d - C.y;
  const d = Math.hypot(x, y);
  if (d > ZONE_R.out) return null;
  const zone = d <= ZONE_R.in ? 'in' : d <= ZONE_R.change ? 'change' : 'out';
  return { zone, sx: x >= 0 ? 1 : -1, sy: y >= 0 ? 1 : -1 };
}
function segmentPath({ zone, sx, sy }) {
  const r1 = ZONE_R[zone];
  const r0 = { in: 0, change: ZONE_R.in, out: ZONE_R.change }[zone];
  const sweep = sx * sy > 0 ? 1 : 0;
  const outer = `M ${C.x + sx * r1} ${C.y} A ${r1} ${r1} 0 0 ${sweep} ${C.x} ${C.y + sy * r1}`;
  return r0 ? `${outer} L ${C.x} ${C.y + sy * r0} A ${r0} ${r0} 0 0 ${1 - sweep} ${C.x + sx * r0} ${C.y} Z` : `${outer} L ${C.x} ${C.y} Z`;
}
let segNow = '';
function showSegment(ev) {
  const card = $('seg-card');
  const path = $('zseg');
  if (!card || !path) return;
  const live = state.phase === 'ready' && zonesOn(state.ex) && ev.target.closest?.('#radar');
  const pt = live ? ev.target.closest('.zpt') : null;
  const seg = live && !pt ? segmentAt(ev) : null;
  const key = pt ? pt.dataset.k : seg ? `${seg.zone}:${seg.sx},${seg.sy}` : '';
  if (!key) { if (segNow) { segNow = ''; card.hidden = true; path.setAttribute('d', ''); } return; }
  if (key !== segNow) {
    segNow = key;
    if (pt) {
      // Точка: название темы, сколько отзывов, тон и конкуренты.
      const it = zoneItems(state.ex).find((x) => x.key === key);
      const rivals = linksOf(state.ex, it).rivals;
      const tone = it.complaints + it.praises ? [it.complaints ? `жалуются ${it.complaints}` : '', it.praises ? `хвалят ${it.praises}` : ''].filter(Boolean).join(' · ') : 'данных мало';
      path.setAttribute('d', '');
      card.innerHTML = `<b>${esc(it.title)}</b>`
        + `<dl><dt>Видение</dt><dd>${ZONE_TITLE[it.zone]}</dd><dt>Отзывы</dt><dd>${it.people || 'нет'}</dd><dt>Клиенты</dt><dd>${tone}</dd><dt>Конкуренты</dt><dd>${rivals.length ? `есть у ${rivals.length} из ${state.ex.competitors.length}` : 'нет'}</dd></dl>`;
    } else {
      path.setAttribute('d', segmentPath(seg));
      card.innerHTML = `<b>${esc(SEG_TITLE[seg.zone][`${seg.sx},${seg.sy}`])}</b>`
        + `<dl><dt>Видение</dt><dd>${ZONE_TITLE[seg.zone]}</dd><dt>Клиенты</dt><dd>${seg.sy > 0 ? 'жалуются' : 'хвалят'}</dd><dt>Конкуренты</dt><dd>${seg.sx > 0 ? 'есть' : 'нет'}</dd></dl>`;
    }
    card.hidden = false;
  }
  const box = card.offsetParent.getBoundingClientRect();
  const w = card.offsetWidth;
  const h = card.offsetHeight;
  if (pt) {
    // Карточка точки — рядом с точкой и никогда поверх неё: справа, не помещается — слева; по высоте — по центру точки.
    const r = pt.querySelector('.dot').getBoundingClientRect();
    // Узкое поле: не помещается сбоку — ставится под точкой или над ней.
    const gap = 12;
    const x0 = r.left - box.left;
    const y0 = r.top - box.top;
    const clampX = (x) => Math.min(Math.max(6, x), box.width - w - 6);
    const clampY = (y) => Math.min(Math.max(6, y), box.height - h - 6);
    const midY = clampY(y0 + r.height / 2 - h / 2);
    const midX = clampX(x0 + r.width / 2 - w / 2);
    const spots = [
      [x0 + r.width + gap, midY, x0 + r.width + gap + w <= box.width - 6],
      [x0 - gap - w, midY, x0 - gap - w >= 6],
      [midX, y0 + r.height + gap, y0 + r.height + gap + h <= box.height - 6],
      [midX, y0 - gap - h, y0 - gap - h >= 6],
    ];
    const [left, top] = spots.find(([, , ok]) => ok) ?? spots[2];
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
    return;
  }
  const cx = ev.clientX - box.left;
  const left = Math.max(6, cx + 16 + w > box.width - 6 ? cx - w - 16 : cx + 16);
  let top = ev.clientY - box.top + 18;
  if (top + h > box.height - 6) top = ev.clientY - box.top - h - 12;
  card.style.left = `${left}px`;
  card.style.top = `${Math.max(6, top)}px`;
}
document.addEventListener('mousemove', showSegment);

// Наведение связывает радар со списками в углах: точка подсвечивает своих конкурентов и источники, и наоборот.
document.addEventListener('mouseover', (ev) => {
  const el = ev.target.closest?.('#blips .zpt, .corner [data-link], #inspector [data-focus], .vision [data-focus]');
  litLinks(el ? (el.dataset.k ?? el.dataset.link ?? el.dataset.focus) : '');
});

document.addEventListener('keydown', (ev) => {
  if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches?.('.pt, .zpt, .node')) { ev.preventDefault(); ev.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); return; }
  if (sheet.open || ev.target.matches?.('input, textarea') || ev.altKey || ev.metaKey || ev.ctrlKey || state.phase !== 'ready') return;
  if (ev.key === 'ArrowRight') step(1);
  if (ev.key === 'ArrowLeft') step(-1);
});

const hot = (el, on) => {
  if (state.view !== 'desk') return;
  for (const id of (el.dataset.ps ?? el.dataset.p).split(' ')) {
    document.querySelectorAll(`#desk [data-p="${CSS.escape(id)}"], #desk [data-ps~="${CSS.escape(id)}"]`).forEach((x) => x.classList.toggle('hot', on));
  }
};
document.addEventListener('mouseover', (ev) => { const p = ev.target.closest?.('#desk [data-p]'); if (p) hot(p, true); });
// Карточка «Свой разбор недоступен» — над кнопкой «Разобрать», по окну: поле ввода обрезает выходящее за него.
const placeGoTip = (ev) => {
  const wrap = ev.target.closest?.('[data-go-wrap]');
  const tip = wrap?.querySelector('.go-tip');
  if (!tip) return;
  const r = wrap.getBoundingClientRect();
  tip.style.right = `${Math.max(8, innerWidth - r.right)}px`;
  tip.style.bottom = `${innerHeight - r.top + 10}px`;
};
document.addEventListener('mouseover', placeGoTip);
document.addEventListener('focusin', placeGoTip);
document.addEventListener('mouseout', (ev) => { const p = ev.target.closest?.('#desk [data-p]'); if (p) hot(p, false); });

document.addEventListener('submit', async (ev) => {
  if (!ev.target.matches('[data-form]')) return;
  ev.preventDefault();
  if (!normText(state.form.vision)) { state.notice = 'Нужен текст видения'; app.innerHTML = viewStart(); return; }
  showEngine(await engineStatus());
  if (engineReady(state.engine)) { startOwn(); return; }
  app.innerHTML = viewStart();
});

document.addEventListener('input', (ev) => {
  if (ev.target.dataset?.f === 'vision') state.form.vision = ev.target.value;
});

document.addEventListener('change', async (ev) => {
  if (!ev.target.matches('.attach input')) return;
  for (const file of ev.target.files ?? []) {
    let text = '';
    try { text = await readFileText(file); } catch { continue; }
    const role = /\.(csv|tsv)$/i.test(file.name) ? 'mentions' : (normText(state.form.vision) || state.form.files.some((f) => f.role === 'vision') ? 'competitors' : 'vision');
    if (role === 'vision') state.form.vision = text.trim();
    state.form.files.push({ name: file.name, text, role });
  }
  state.notice = '';
  app.innerHTML = viewStart();
});

app.innerHTML = viewStart();
loadIndex().then((list) => {
  state.index = list;
  if (state.view === 'start') { app.innerHTML = viewStart(); if (!query.get('ex')) maybeHomeTour(); }
}).catch(() => {});
loadPortfolio().then((pf) => {
  state.portfolio = pf;
  if (state.view === 'start' && !document.querySelector('.tour')) app.innerHTML = viewStart();
}).catch(() => {});
engineStatus().then(showEngine);

if (query.get('ex')) loadExample(query.get('ex')).then((ex) => { if (query.has('skip')) { state.ex = ex; state.view = 'desk'; setupScene(ex, { blipsOn: true }); settle(ex); } else build(ex); }).catch(() => {});
