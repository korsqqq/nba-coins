import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import uk from '../public/lang/uk.js';
import be from '../public/lang/be.js';
import en from '../public/lang/en.js';
import { LANGS, fill } from '../public/i18n.js';

const CYR = /[А-Яа-яЁё]/;
// Находит tr('…') и tr`…${}…`, вложенные тоже. Возвращает ключи и код без них
function scan(src, keys = []) {
  let rest = '', i = 0;
  const string = (q) => { let s = ''; for (i++; src[i] !== q; i++) { assert.ok(i < src.length, 'не закрыта строка'); if (src[i] === '\\') i++; s += src[i]; } i++; return s; };
  const template = () => { // возвращает текст с {0}, {1}
    let s = '', n = 0;
    for (i++; src[i] !== '`';) {
      assert.ok(i < src.length, 'не закрыт шаблон');
      if (src[i] === '$' && src[i + 1] === '{') { i += 2; code('}'); i++; s += `{${n++}}`; } else { if (src[i] === '\\') i++; s += src[i++]; }
    }
    i++; return s;
  };
  function code(end) {
    for (let depth = 0; i < src.length;) {
      const c = src[i];
      if (c === '/' && src[i + 1] === '/' && src[i - 1] !== ':') { while (i < src.length && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i) + 2; continue; }
      if (end && c === end && !depth) return;
      if (/^tr[(`]/.test(src.slice(i, i + 3)) && !/[\w.]/.test(src[i - 1])) {
        i += 2;
        if (src[i] === '`') keys.push(template()); else { i++; if (src[i] === "'") keys.push(string("'")); }
      } else if (c === "'" || c === '"') { const s = string(c); rest += s; } else if (c === '`') { const s = template(); rest += s; }
      else if (c === '/' && /[(,=:[&|?!{\s]/.test(src[i - 1]) && (/[(,]/.test(src[i - 1]) || !/\s/.test(src[i + 1]))) { for (let set = false; src[++i] !== '/' || set;) { if (src[i] === '\\') i++; else if (src[i] === '[') set = true; else if (src[i] === ']') set = false; } i++; } // регулярное выражение
      else { if (c === '{') depth++; if (c === '}') depth--; rest += c; i++; }
    }
  }
  code();
  return { keys, rest };
}
const files = ['public/', 'public/views/', 'public/center/'].flatMap((d) => fs.readdirSync(d).filter((f) => f.endsWith('.js') && f !== 'i18n.js').map((f) => d + f));
const found = files.map((f) => ({ f, ...scan(fs.readFileSync(f, 'utf8')) }));
const used = new Set([...found.flatMap((x) => x.keys), 'Язык']);
const core = fs.readFileSync('supabase/1_core.sql', 'utf8');
// всё, что база показывает игроку: nba.fail(…) и {error: …}
const server = core.split('\n').flatMap((l) => (l.match(/(?:nba\.fail\(|'error',).*/)?.[0].match(/'[^']*'/g) ?? [])).map((x) => x.slice(1, -1)).filter((x) => CYR.test(x))
  .map((x) => { let n = 0; return x.replace(/%s/g, () => `{${n++}}`); });
const slots = (s) => (s.match(/\{\d+\}/g) ?? []).sort().join();

test('Весь русский текст сайта проходит через перевод', () => {
  assert.ok(used.size > 700 && server.length > 50, `${used.size}, ${server.length}`);
  for (const { f, rest } of found) assert.equal(rest.split('\n').filter((l) => CYR.test(l)).join('\n'), '', f);
});
test('У каждого текста есть перевод на три языка', () => {
  // ход игры по-английски показываем словами ESPN, эти правила ему не нужны
  const espn = new Set(scan(fs.readFileSync('public/live.js', 'utf8').split('export function playText')[0]).keys);
  for (const [name, dict] of Object.entries({ uk, be, en })) {
    assert.deepEqual([...used, ...server].filter((k) => !dict[k] && !(name === 'en' && espn.has(k))), [], name);
    assert.deepEqual(Object.keys(dict).filter((k) => !used.has(k) && !server.includes(k)), [], `${name}: лишние`);
  }
});
test('Переводы сохраняют места для чисел, не ломают разметку и написаны нужными буквами', () => {
  for (const [name, dict] of Object.entries({ uk, be, en })) for (const [k, v] of Object.entries(dict)) {
    assert.equal(slots(v), slots(k), `${name}: ${k}`);
    assert.doesNotMatch(v, /["<>&]/, `${name}: ${k}`);
    assert.equal(/^\s|\s$/.test(v), false, `${name}: ${k}`);
    assert.doesNotMatch(v, { uk: /[ыэёъўЫЭЁЪЎ]/, be: /[ищъїєґИЩЪЇЄҐ]/, en: CYR }[name], `${name}: ${k}`);
  }
  assert.equal(fill('{1} и {0}', ['а', 'б']), 'б и а');
});
// язык читается при запуске, поэтому каждый проверяем в своей копии модуля
const store = {}; globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
const load = (l) => { store['nba-lang'] = l; return import(`../public/i18n.js?${l}`); };
test('Выбранный язык, ответы базы и даты', async () => {
  const [ru, e, b, u, bad] = [await load('ru'), await load('en'), await load('be'), await load('uk'), await load('__proto__')];
  assert.deepEqual([ru.lang, e.lang, b.lang, u.lang, bad.lang], ['ru', 'en', 'be', 'uk', 'ru']);
  assert.deepEqual([ru, e, u, b].map((m) => m.tr('Матчи')), ['Матчи', 'Games', 'Матчі', 'Матчы']);
  assert.equal(e.tr`Выбрано ${2} из ${8}`, '2 of 8 chosen');
  assert.equal(e.trServer('Пополнить можно, когда на балансе меньше 10 €'), 'You can top up when your balance is below 10 €');
  assert.equal(e.trServer('Пароль: минимум 6 символов'), 'Password: at least 6 characters');
  assert.equal(e.trServer('76ers – Rockets: приём ставок закрыт'), '76ers – Rockets: betting is closed');
  assert.equal(e.trServer('Новый ответ 5'), 'Новый ответ 5');
  assert.equal(ru.trServer('По твоим правилам ставка ровно 10 €'), 'По твоим правилам ставка ровно 10 €');
  const t = new Date(2026, 11, 31, 12), o = { day: 'numeric', month: 'long' };
  assert.deepEqual([ru, u, b, e].map((m) => m.when(t, o)), ['31 декабря', '31 грудня', '31 снежня', '31 December']);
  assert.equal(b.when(Date.UTC(1995, 0, 2), { ...o, year: 'numeric', timeZone: 'UTC' }), '2 студзеня 1995 г.');
  assert.deepEqual([e.fixed(7.25), u.fixed(7)], ['7.3', '7,0']);
  assert.equal((e.langPicker().match(/data-lang/g) ?? []).length, Object.keys(LANGS).length);
});
