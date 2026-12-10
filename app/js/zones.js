// Радар с кольцами: одна сущность — тема, три кольца вокруг видения.
// В центре — что в видении есть (подтверждено или не проверено), среднее кольцо — что надо поменять,
// внешнее — чего в видении нет, а клиенты говорят. Размер точки — сколько клиентов говорит о теме,
// сторона — конкуренты (справа есть, слева нет), высота — тон клиентов (вверху хвалят, внизу жалуются).
// Здесь только расчёт раскладки, без DOM: его проверяют автотесты.

import { authorKey } from './text.js';
import { zoneOf } from './premises.js';

export const ZONE_TITLE = { in: 'есть в видении', change: 'надо поменять', out: 'нет в видении' };
// Внешний радиус кольца и радиус, на котором в нём стоят точки.
export const ZONE_R = { in: 100, change: 190, out: 280 };
const ZONE_MID = { in: 58, change: 145, out: 235 };
const R_MIN = 9;
const R_MAX = 24;
const GAP = 8;

const peopleOf = (list) => new Set(list.map((e) => authorKey(e.author) ?? `#${e.mention}`)).size;
const letter = (j) => String.fromCharCode(65 + (j % 26));

// Тон клиентов по теме: доля жалоб среди тех, кто высказался определённо (0 — только хвалят, 1 — только жалуются).
// null — тон неизвестен. У предпосылки жалоба — «не так, как в видении», у темы вне видения тон оценивает модель.
export const moodOf = (complaints, praises) => (complaints + praises > 0 ? +(complaints / (complaints + praises)).toFixed(3) : null);

// Темы радара: предпосылки видения и темы вне видения — в одном списке, с кольцом, числом людей и меткой.
export function zoneItems(ex) {
  const premises = ex.premises.map((p, i) => ({
    key: `p:${p.id}`, kind: 'premise', id: p.id, label: String(i + 1), title: p.text,
    zone: zoneOf(p.status), checked: p.status !== 'nodata',
    people: peopleOf([...p.confirms, ...p.contradicts]), rivals: p.competitors.length,
    mood: moodOf(peopleOf(p.contradicts), peopleOf(p.confirms)),
    complaints: peopleOf(p.contradicts), praises: peopleOf(p.confirms),
  }));
  const themes = (ex.outside ?? []).map((t, j) => ({
    key: `out:${j}`, kind: 'theme', id: String(j), label: letter(j), title: t.title,
    zone: 'out', checked: true, people: t.people, rivals: (t.competitors ?? []).length,
    mood: moodOf(t.tone?.complaints ?? 0, t.tone?.praises ?? 0),
    complaints: t.tone?.complaints ?? 0, praises: t.tone?.praises ?? 0,
  }));
  return [...premises, ...themes];
}

// Радиус точки по доле людей: площадь растёт с числом говорящих, непроверенная тема — наименьшая.
export function sizeOfPeople(people, total) {
  if (!people || !total) return R_MIN;
  return +(R_MIN + (R_MAX - R_MIN) * Math.sqrt(Math.min(1, people / total / 0.3))).toFixed(1);
}

// Положения точек. Расстояние от центра — кольцо (насколько тема далека от видения).
// Сторона — конкуренты: справа темы, которые есть в предложениях конкурентов, слева — которых нет.
// Высота — тон клиентов: выше горизонтали хвалят, ниже жалуются; тема без тона стоит на горизонтали.
// Если конкурентов в разборе нет, точки делятся между сторонами поровну.
// zones — в каком кольце стоит каждая тема (по умолчанию её собственное): при сборке на экране
// все предпосылки сначала стоят в центре.
const INNER = { in: 0, change: ZONE_R.in, out: ZONE_R.change };
const UP = { in: 28, change: 62, out: 64 }; // на сколько градусов точки отходят вверх: там подпись кольца
const DOWN = 80; // и вниз
const PAD = 5;
const STRONG = 0.25; // от какого перевеса тон жёстко держит точку в своей половине

export function layoutZones(ex, center, zones = null) {
  const total = ex.summary.people ?? ex.summary.mentions ?? 0;
  const rivalsAll = (ex.competitors ?? []).length;
  const items = zoneItems(ex).map((it) => ({ ...it, zone: zones?.get(it.key) ?? it.zone }))
    .filter((it) => it.zone !== 'hidden')
    .map((it) => ({ ...it, r: it.checked ? sizeOfPeople(it.people, total) : R_MIN }));
  const out = new Map();
  const rad = (deg) => (deg * Math.PI) / 180;
  for (const zone of Object.keys(ZONE_MID)) {
    const mine = items.filter((it) => it.zone === zone);
    if (!mine.length) continue;
    const mid = ZONE_MID[zone];
    const byPeople = [...mine].sort((a, b) => b.people - a.people || a.key.localeCompare(b.key));
    for (const it of mine) it.side = rivalsAll ? (it.rivals > 0 ? 1 : -1) : (byPeople.indexOf(it) % 2 ? -1 : 1);
    for (const side of [1, -1]) {
      const half = mine.filter((it) => it.side === side)
        .sort((a, b) => (a.mood ?? 0.5) - (b.mood ?? 0.5) || b.people - a.people || a.key.localeCompare(b.key));
      // Угол от горизонтали — по тону; соседей раздвигаем, чтобы точки с одинаковым тоном не легли друг на друга.
      const ang = half.map((it) => { const m = (it.mood ?? 0.5) - 0.5; return m * 2 * (m < 0 ? UP[zone] : DOWN) * 0.85; });
      const sep = (i) => ((half[i].r + half[i + 1].r + GAP) / mid) * (180 / Math.PI) * 0.8;
      for (let i = 1; i < half.length; i += 1) ang[i] = Math.max(ang[i], ang[i - 1] + sep(i - 1));
      if (half.length && ang[half.length - 1] > DOWN) {
        ang[half.length - 1] = DOWN;
        for (let i = half.length - 2; i >= 0; i -= 1) ang[i] = Math.min(ang[i], ang[i + 1] - sep(i));
      }
      half.forEach((it, i) => {
        const a = rad(Math.max(-UP[zone], ang[i]));
        it.x = side * mid * Math.cos(a); it.y = mid * Math.sin(a);
      });
    }
    // Точки расталкиваются внутри своего кольца и своей стороны; если места мало — уменьшаются.
    for (let shrink = 0; shrink < 8; shrink += 1) {
      let worst = 0;
      for (let pass = 0; pass < 120; pass += 1) {
        worst = 0;
        for (let i = 0; i < mine.length; i += 1) {
          for (let j = i + 1; j < mine.length; j += 1) {
            const a = mine[i];
            const b = mine[j];
            let dx = b.x - a.x;
            let dy = b.y - a.y;
            let d = Math.hypot(dx, dy);
            const need = a.r + b.r + GAP;
            if (d >= need) continue;
            if (d < 0.01) { dx = 0; dy = 1; d = 1; }
            const push = (need - d) / 2 + 0.5;
            a.x -= (dx / d) * push; a.y -= (dy / d) * push;
            b.x += (dx / d) * push; b.y += (dy / d) * push;
            worst = Math.max(worst, need - d);
          }
        }
        for (const it of mine) {
          // остаться в кольце
          const lo = INNER[zone] + it.r + PAD;
          const hi = ZONE_R[zone] - it.r - PAD;
          let d = Math.hypot(it.x, it.y);
          if (d < 0.01) { it.x = it.side * Math.max(lo, 1); it.y = 0; d = Math.hypot(it.x, it.y); }
          const k = Math.min(Math.max(d, Math.min(lo, hi)), Math.max(lo, hi)) / d;
          it.x *= k; it.y *= k;
          // остаться на своей стороне, в своей половине по тону и не лезть под подпись кольца наверху
          const dd = Math.hypot(it.x, it.y);
          const a2 = Math.max(-rad(UP[zone] + 6), Math.min(rad(DOWN + 4), Math.atan2(it.y, Math.abs(it.x))));
          it.x = it.side * Math.max(dd * Math.cos(a2), it.r + PAD);
          it.y = dd * Math.sin(a2);
          if (it.mood !== null && it.mood >= 0.5 + STRONG) it.y = Math.max(it.y, 1);
          if (it.mood !== null && it.mood <= 0.5 - STRONG) it.y = Math.min(it.y, -1);
        }
        if (worst < 0.5) break;
      }
      if (worst < 0.5) break;
      for (const it of mine) it.r = Math.max(5, it.r * 0.9);
    }
    for (const it of mine) {
      const { side, ...rest } = it;
      out.set(it.key, { ...rest, side, r: +it.r.toFixed(1), x: +(center.x + it.x).toFixed(1), y: +(center.y + it.y).toFixed(1) });
    }
  }
  return out;
}

// Сколько тем в каждой группе: для заголовка и правой панели.
export function zoneCounts(ex) {
  const items = zoneItems(ex);
  return {
    change: items.filter((it) => it.zone === 'change').length,
    out: items.filter((it) => it.zone === 'out').length,
    check: items.filter((it) => it.zone === 'in' && !it.checked).length,
    keep: items.filter((it) => it.zone === 'in' && it.checked).length,
  };
}
