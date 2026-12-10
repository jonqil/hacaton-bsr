// Тур: начинается на главной (поле ввода → готовый разбор «Дебетовые карты»), после нажатия на плитку
// продолжается на пульте. Выноски привязаны к местам экрана. Пока идёт тур, нажимаются только его кнопки:
// слой тура накрывает экран, нажатия и клавиши мимо карточки гасятся. «Далее» на шагах press само нажимает на то, на что указывает шаг:
// на главной — на плитку примера (открывается разбор), на пульте — на самую крупную точку радара.
// Один и тот же тур идёт и для зрителя ролика: в режиме auto шаги сменяются по таймеру.

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const q = (sel) => document.querySelector(sel);

// Самая крупная точка радара — тема, о которой говорят чаще всего.
function biggestPoint() {
  let best = null;
  let size = 0;
  for (const g of document.querySelectorAll('#blips .zpt:not(.off)')) {
    const w = g.querySelector('.dot')?.getBoundingClientRect().width ?? 0;
    if (w > size) { size = w; best = g; }
  }
  return best;
}

export const HOME_STEPS = [
  { target: () => q('.composer'), side: 'right', title: 'Своё видение', text: 'Напишите название продукта и его видение. Сервис найдёт отзывы клиентов и предложения конкурентов и соберёт радар. Каждый вывод — с цитатой клиента и ссылкой на источник.' },
  { target: () => q('.ex[data-ex="debitcards"]') ?? q('.ex'), side: 'right', act: '.ex', press: true, title: 'Или готовый разбор', text: 'Посмотрим, как это выглядит, на «Дебетовых картах». «Далее» откроет этот разбор.' },
];

export const STEPS = [
  { target: () => q('.panel.vision'), side: 'right', title: 'Видение и его утверждения', text: 'Видение разложено на утверждения о клиенте. Цвет показывает, что с каждым стало по отзывам.' },
  { target: () => q('#radar .zring.out'), side: 'right', pad: 10, round: true, title: 'Радар', text: 'От центра к краю — дальше от видения. Справа — тема есть у конкурентов, слева — нет. Вверху хвалят, внизу жалуются.' },
  { target: biggestPoint, side: 'right', pad: 10, round: true, press: true, title: 'Самая обсуждаемая тема', text: 'Самая крупная точка — тема, о которой клиенты говорят чаще всего. «Далее» откроет её карточку.' },
  { target: () => q('#inspector'), side: 'left', title: 'Гипотеза', text: 'Что поменять или добавить и как это проверить. Ниже — слова клиентов, на которых она стоит, со ссылками на источник.' },
  { before: () => { q('#inspector [data-act="overview"]')?.click(); q('[data-vmode="target"]')?.click(); }, target: () => q('#vision'), also: () => q('#vswitch'), side: 'right', title: 'Целевое видение', text: 'Скорректированная стратегия: исходное видение с короткими правками — жёлтым изменённое, красным новое. Переключатель возвращает текущее видение.' },
  { target: () => q('#premises'), side: 'right', title: 'Предпосылки нового видения', text: 'Все предпосылки нового видения: текущие, изменённые по гипотезам и новые — они отмечены буквами. Нажатие показывает точку на радаре и гипотезу справа.' },
  { before: () => q('#inspector [data-act="overview"]')?.click(), target: () => q('#inspector .ztabs') ?? q('#inspector'), also: () => q('#inspector .insp-head'), side: 'left', title: 'Дальше — сами', text: 'Фильтруйте гипотезы по группам. Сверку можно повторять каждый месяц: «← Новый разбор» — проверить видение своего продукта.' },
];

let live = null;

export function stopTour() {
  if (!live) return;
  clearTimeout(live.timer);
  document.removeEventListener('click', live.onClick, true);
  document.removeEventListener('keydown', live.onKey, true);
  window.removeEventListener('resize', live.place);
  live.root.remove();
  live = null;
}

// steps — набор шагов; from и total — сквозная нумерация, когда тур продолжается на другом экране;
// onAct — что сделать после шага-действия (по умолчанию — следующий шаг).
export function startTour({ steps = STEPS, from = 0, total = steps.length, auto = false, pace = 4500, onAct = null, onStop = null } = {}) {
  const STEPS = steps;
  stopTour();
  const root = document.createElement('div');
  root.className = 'tour';
  root.innerHTML = '<div class="tour-hole"></div><div class="tour-card" role="dialog" aria-live="polite" aria-label="Тур по экрану"></div>';
  document.body.appendChild(root);
  const hole = root.firstChild;
  const card = root.lastChild;
  const t = { root, i: -1, timer: 0, el: null };
  live = t;

  t.place = () => {
    const step = STEPS[t.i];
    const el = t.el?.isConnected ? t.el : (t.el = step.target());
    if (!el) return;
    let r = el.getBoundingClientRect();
    const more = step.also?.()?.getBoundingClientRect(); // второе место того же шага — подсветка охватывает оба
    if (more) r = new DOMRect(Math.min(r.left, more.left), Math.min(r.top, more.top), Math.max(r.right, more.right) - Math.min(r.left, more.left), Math.max(r.bottom, more.bottom) - Math.min(r.top, more.top));
    const pad = step.pad ?? 6;
    Object.assign(hole.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + 2 * pad}px`, height: `${r.height + 2 * pad}px`, borderRadius: step.round ? '50%' : '22px' });
    // Карточка — сбоку от места, о котором говорит; не помещается — с другой стороны, иначе поверх, у нижнего края.
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    const gap = 14 + pad;
    const fits = { right: r.right + gap + w <= innerWidth - 8, left: r.left - gap - w >= 8 };
    const side = fits[step.side] ? step.side : fits.right ? 'right' : fits.left ? 'left' : 'over';
    const left = side === 'right' ? r.right + gap : side === 'left' ? r.left - gap - w : r.left + (r.width - w) / 2;
    // Сбоку не помещается — под местом, а если и там нет места — над ним; поверх — только в крайнем случае.
    const below = r.bottom + gap + h <= innerHeight - 8;
    const above = r.top - gap - h >= 8;
    const top = side === 'over' ? (below ? r.bottom + gap : above ? r.top - gap - h : r.bottom - h - 16) : r.top + Math.min(Math.max(0, (r.height - h) / 2), 120);
    card.style.left = `${Math.min(Math.max(8, left), innerWidth - w - 8)}px`;
    card.style.top = `${Math.min(Math.max(8, top), innerHeight - h - 8)}px`;
  };

  const show = (i) => {
    clearTimeout(t.timer);
    if (i >= STEPS.length) { stopTour(); return; }
    t.i = i;
    const step = STEPS[i];
    step.before?.();
    t.el = step.target();
    if (!t.el) { show(i + 1); return; } // места на экране нет — шаг пропускается
    const last = from + i === total - 1;
    card.innerHTML = `<p class="tour-n">${from + i + 1} из ${total}</p><b>${esc(step.title)}</b><p>${esc(step.text)}</p>`
      + `<div class="tour-acts">${last ? '' : '<button type="button" class="tour-skip" data-tour="stop">Пропустить тур</button>'}`
      + `${step.act && !step.press ? `<span class="tour-wait">${esc(step.wait ?? 'ждёт нажатия')}</span>` : `<button type="button" class="tour-next" data-tour="next">${last ? 'Понятно' : 'Далее'}</button>`}</div>`;
    t.place();
    requestAnimationFrame(t.place);
    if (auto) {
      t.timer = setTimeout(() => {
        if (step.act) t.el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        else next();
      }, pace);
    }
  };

  // «Далее»: у шага press сначала нажимается то, на что он указывает (точка радара открывает свою карточку).
  const next = () => {
    const step = STEPS[t.i];
    if (step?.press && t.el?.isConnected) {
      t.el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      if (live !== t) return; // нажатие увело на другой экран — тур продолжится там
      clearTimeout(t.timer);
      t.timer = setTimeout(() => show(t.i + 1), 450);
    } else show(t.i + 1);
  };

  t.onClick = (ev) => {
    const b = ev.target.closest?.('[data-tour]');
    // Нажатие человека мимо кнопок тура не доходит до интерфейса; нажатия, которые делает сам тур, проходят.
    if (!b && ev.isTrusted) { ev.preventDefault(); ev.stopPropagation(); return; }
    if (b) { ev.stopPropagation(); if (b.dataset.tour === 'stop') { stopTour(); onStop?.(); } else next(); return; }
    // Шаг-действие: нажали на то, чего ждёт шаг, — интерфейс отрабатывает нажатие, тур идёт дальше.
    const act = STEPS[t.i]?.act;
    if (act && ev.target.closest?.(act)) {
      clearTimeout(t.timer);
      if (onAct) { stopTour(); onAct(); } else t.timer = setTimeout(() => show(t.i + 1), 500);
    }
  };
  t.onKey = (ev) => {
    if (!ev.target.closest?.('.tour-card') && !['Escape', 'Enter', 'ArrowRight'].includes(ev.key)) { ev.preventDefault(); ev.stopPropagation(); return; }
    if (ev.key === 'Escape') { ev.stopPropagation(); stopTour(); onStop?.(); }
    if ((ev.key === 'Enter' || ev.key === 'ArrowRight') && !(STEPS[t.i]?.act && !STEPS[t.i]?.press) && !ev.target.matches?.('input, textarea, button')) { ev.preventDefault(); ev.stopPropagation(); next(); }
  };
  document.addEventListener('click', t.onClick, true);
  document.addEventListener('keydown', t.onKey, true);
  window.addEventListener('resize', t.place);
  show(0);
}

export const tourOn = () => Boolean(live);

// Рассказ во время сборки радара: та же карточка и подсветка. Сборка стоит, пока не нажато «Далее»
// (в режиме auto — пока не пройдёт pace). Возвращает обещание: true — дальше, false — тур пропущен.
let story = null;
export function narrate({ target, title, text, round = false, pad = 8, side = 'right', n, total, auto = false, pace = 4500 }) {
  endNarrate();
  return new Promise((resolve) => {
    const root = document.createElement('div');
    root.className = 'tour story';
    root.innerHTML = '<div class="tour-hole"></div><div class="tour-card" role="dialog" aria-live="polite" aria-label="Тур по экрану"></div>';
    document.body.appendChild(root);
    const hole = root.firstChild;
    const card = root.lastChild;
    const done = (go) => { if (story?.root !== root) return; endNarrate(); resolve(go); };
    story = { root, timer: 0 };
    story.onClick = (ev) => {
      const b = ev.target.closest?.('[data-tour]');
      if (b) { ev.stopPropagation(); done(b.dataset.tour !== 'stop'); return; }
      if (ev.isTrusted) { ev.preventDefault(); ev.stopPropagation(); } // во время тура интерфейс не нажимается
    };
    story.onKey = (ev) => {
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); done(false); return; }
      if (ev.key === 'Enter' || ev.key === 'ArrowRight') { ev.preventDefault(); ev.stopPropagation(); done(true); return; }
      if (!ev.target.closest?.('.tour-card')) { ev.preventDefault(); ev.stopPropagation(); }
    };
    document.addEventListener('click', story.onClick, true);
    document.addEventListener('keydown', story.onKey, true);
    card.innerHTML = `<p class="tour-n">${n} из ${total}</p><b>${esc(title)}</b><p>${text}</p>`
      + '<div class="tour-acts"><button type="button" class="tour-skip" data-tour="stop">Пропустить тур</button><button type="button" class="tour-next" data-tour="next">Далее</button></div>';
    const el = target();
    if (el) {
      const r = el.getBoundingClientRect();
      Object.assign(hole.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + 2 * pad}px`, height: `${r.height + 2 * pad}px`, borderRadius: round ? '50%' : '22px' });
      const w = card.offsetWidth;
      const h = card.offsetHeight;
      const gap = 14 + pad;
      const fits = { right: r.right + gap + w <= innerWidth - 8, left: r.left - gap - w >= 8 };
      const where = fits[side] ? side : fits.right ? 'right' : fits.left ? 'left' : 'over';
      const left = where === 'right' ? r.right + gap : where === 'left' ? r.left - gap - w : r.left + (r.width - w) / 2;
      const top = where === 'over' ? (r.bottom + gap + h <= innerHeight - 8 ? r.bottom + gap : r.top - gap - h >= 8 ? r.top - gap - h : r.bottom - h - 16) : r.top + Math.min(Math.max(0, (r.height - h) / 2), 120);
      card.style.left = `${Math.min(Math.max(8, left), innerWidth - w - 8)}px`;
      card.style.top = `${Math.min(Math.max(8, top), innerHeight - h - 8)}px`;
    }
    if (auto) story.timer = setTimeout(() => done(true), pace);
  });
}
export function endNarrate() {
  if (!story) return;
  clearTimeout(story.timer);
  document.removeEventListener('click', story.onClick, true);
  document.removeEventListener('keydown', story.onKey, true);
  story.root.remove();
  story = null;
}
