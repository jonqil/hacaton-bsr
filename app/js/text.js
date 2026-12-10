// Нормализация текста и русские формы числительных.

export function normText(s) {
  return String(s ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
}

// Ключ автора: один человек = один ключ, независимо от регистра, пробелов и ё/е.
// Подписи площадок вместо имени: такие отзывы оставили разные люди, склеивать их нельзя.
const ANONYMOUS = /^(анонимн(ый|ая|о)( пользователь| автор| клиент)?|аноним|гость|пользователь|без имени|имя скрыто|скрыто|anonymous( user)?|guest)$/;

// Ключ автора для подсчёта людей; null — автор неизвестен, отзыв считается отдельным человеком.
export function authorKey(s) {
  const k = normText(s).toLowerCase().replace(/ё/g, 'е');
  return k === '' || ANONYMOUS.test(k) ? null : k;
}

export function plural(n, one, few, many) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b === 1) return one;
  if (b >= 2 && b <= 4) return few;
  return many;
}

export const people = (n) => `${n} ${plural(n, 'человек', 'человека', 'человек')}`;
export const reviewsWord = (n) => `${n} ${plural(n, 'отзыв', 'отзыва', 'отзывов')}`;
export const requestsWord = (n) => `${n} ${plural(n, 'обращение', 'обращения', 'обращений')}`;

export function pct(part, whole) {
  if (!whole) return 0;
  return Math.round((part / whole) * 100);
}
