// Язык сайта. Ключ перевода: сам русский текст, переводы лежат в lang/*.js и загружаются только для выбранного языка.
// tr('Текст') или tr`Тур ${n}`: во втором случае ключ «Тур {0}». Нет перевода: останется русский.
export const LANGS = { ru: ['Русский', 'ru-RU'], uk: ['Українська', 'uk-UA'], be: ['Беларуская', ['be-BY', 'ru-RU']], en: ['English', 'en-GB'] };
const KEY = 'nba-lang';
const stored = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
export const lang = Object.hasOwn(LANGS, stored() ?? '') ? stored() : 'ru';
export const locale = LANGS[lang][1];
const words = lang === 'ru' ? {} : (await import(`./lang/${lang}.js`).catch(() => ({}))).default ?? {}; // не загрузился: сайт работает по-русски
if (globalThis.document) document.documentElement.lang = lang;

export function fill(text, args) { return text.replace(/\{(\d+)\}/g, (m, i) => (i in args ? args[i] : m)); }
export function tr(s, ...args) {
  const key = typeof s === 'string' ? s : s.reduce((r, part, i) => `${r}{${i - 1}}${part}`);
  return fill(words[key] ?? key, args);
}
export const fixed = (v) => v.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
// дата словами. Белорусских месяцев нет в части браузеров, поэтому они здесь
const MONTHS = 'студзеня лютага сакавіка красавіка мая чэрвеня ліпеня жніўня верасня кастрычніка лістапада снежня'.split(' ');
export function when(t, { month, ...opts }) {
  if (lang !== 'be') return new Date(t).toLocaleDateString(locale, { month, ...opts });
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { month: 'numeric', ...opts }).formatToParts(new Date(t)).map((x) => [x.type, x.value])), name = MONTHS[p.month - 1];
  return `${Number(p.day)} ${month === 'short' ? name.slice(0, 3) : name}${p.year ? ` ${p.year} г.` : ''}`;
}
// сообщение базы: она отвечает по-русски, числа и названия матчей внутри меняются
export function trServer(msg) {
  const [, who = '', text] = msg.match(/^(.+ – .+?: )?([\s\S]*)$/), nums = [];
  return who + (words[text] ?? fill(words[text.replace(/\d+/g, (n) => `{${nums.push(n) - 1}}`)] ?? text, nums));
}
// страница перезагружается: названия разделов и словари собираются один раз при запуске
export function setLang(to) { try { localStorage.setItem(KEY, to); } catch { return; } location.reload(); }
export const langPicker = () => `<div class="segment langs" role="group" aria-label="${tr('Язык')}">${Object.entries(LANGS).map(([k, [name]]) => `<button type="button" data-lang="${k}" lang="${k}" aria-pressed="${k === lang}">${name}</button>`).join('')}</div>`;
