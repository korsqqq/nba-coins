import { api } from './api.js';
import { $, esc, euro, odd, pickLabel, betLabel, avatar, totalOdds, plural, canBet, time } from './format.js';
import { gamesView } from './views/games.js';
import { betsView } from './views/bets.js';
import { statsView, statsMounted } from './views/stats.js';
import { tableView, tableMounted } from './views/table.js';
import { openTeam } from './views/team.js';
import { openMatch, refreshMatch, closeMatch } from './views/match.js';
import { addPick, findLine, parseProps, quota } from './props.js';
import { newsView } from './views/news.js';
import { meView, lockReason } from './views/me.js';
import { voteView, question, mine as myPick, conf, sortFor } from './views/vote.js';
import { face } from './views/players.js';
import { nba, teamId } from './nba.js';
import { TEAMS, emblem, fan, dress, undress, toggle, setLook } from './teams.js';

const VIEWS = { games: ['Матчи', gamesView], bets: ['Ставки', betsView], table: ['Таблица', tableView, tableMounted], stats: ['Статистика', statsView, statsMounted], vote: ['Прогнозы', voteView], me: ['Кабинет', meView], news: ['Что нового', newsView] };
const TABS = Object.keys(VIEWS).filter((k) => k !== 'me' && k !== 'news'); // в кабинет ведёт имя в шапке, в «Что нового» ссылка внизу
// подзаголовки разделов. У кабинета и новостей заголовок свой
const HEAD = { games: 'Выбери исход. Или собери экспресс.', bets: 'Все ставки, твои и друзей.', table: 'Положение команд и результаты.', stats: 'Кто впереди и на чём.', vote: 'Кто возьмёт титул и награды.' };
const icon = (d) => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = {
  games: icon('<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5v17M6 6c3 3.4 3 8.6 0 12M18 6c-3 3.4-3 8.6 0 12"/>'),
  bets: icon('<path d="M4 7.5A1.5 1.5 0 0 1 5.5 6h13A1.5 1.5 0 0 1 20 7.5V10a2 2 0 0 0 0 4v2.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 16.5V14a2 2 0 0 0 0-4zM14 9v1.5M14 13.5V15"/>'),
  table: icon('<path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/>'),
  stats: icon('<path d="M5 19v-6M12 19V5M19 19v-9"/>'),
  vote: icon('<path d="M7.5 4.5h9V10a4.5 4.5 0 0 1-9 0zM7.5 6H4.5v1.5a3 3 0 0 0 3 3M16.5 6h3v1.5a3 3 0 0 1-3 3M12 14.5V18M8.5 19.5h7"/>'),
};
const logo = (w) => `<img class="coin" src="logo.svg" alt="" width="${w}" height="${w}" decoding="sync">`;
const app = $('#app'), sheet = $('#sheet');
let S = null, auth = 'login', sheetMode = null;
const ui = { tab: 'games', games: 'next', bets: 'all', betsBy: 'date', betsWho: 'all', period: 'all', section: 'main', teamSort: 'profit', open: new Set(['h:champ', 'h:mvp']), player: null, picks: [], stake: null, key: null, change: null, table: 'standings', mine: 'open', vote: 'season', clash: null }; // change: номер ставки, которую меняем
const MAX_LEGS = 10;

let toastTimer;
function toast(msg) {
  $('#toast').innerHTML = `<div>${esc(msg)}</div>`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').innerHTML = ''; }, 4000);
}
// номер попытки: если ответ потерялся и ставку отправили ещё раз, база не создаст вторую
const newKey = () => {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  return [...b].map((v) => v.toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
};
const canTopup = () => S.me.balance < S.rules.below * 100;

// ---------- вход ----------
const known = { name: '', temp: '' }; // переносится между экранами входа и сброса
const AUTH = {
  login: ['Войти', 'Создать аккаунт', 'register'], register: ['Создать аккаунт', 'У меня уже есть аккаунт', 'login'],
  reset: ['Получить временный пароль', 'Вернуться ко входу', 'login'], change: ['Сохранить и войти', 'Вернуться ко входу', 'login'],
};
const AUTH_TEXT = {
  reset: 'Введи имя, под которым входишь. Не ник. Получишь временный пароль и сразу задашь новый.',
  change: 'Придумай новый пароль. Временный действует час, старый перестанет работать после сохранения.',
};
function renderAuth() {
  undress();
  closeSheet();
  const [submit, other, next] = AUTH[auth], fresh = auth === 'register' || auth === 'change';
  app.innerHTML = `<main class="auth">${logo(88)}<h1>NBA <em>Coins</em></h1><p>${AUTH_TEXT[auth] ?? 'Прогнозы на НБА с друзьями. На старте 100 виртуальных евро, настоящих денег здесь нет.'}</p>
    <form class="card"><label>Имя<input name="name" autocomplete="username" required maxlength="20" value="${esc(known.name)}"${auth === 'change' ? ' readonly' : ''}></label>
    ${auth === 'change' ? `<label>Временный пароль<input name="temp" autocomplete="off" required value="${esc(known.temp)}"></label>` : ''}
    ${auth === 'reset' ? '' : `<label>${auth === 'change' ? 'Новый пароль' : 'Пароль'}<input name="password" type="password" autocomplete="${fresh ? 'new-password' : 'current-password'}" required minlength="6"></label>`}
    ${auth === 'register' ? '<label>Код приглашения<input name="invite" autocomplete="off" required></label>' : ''}
    <button class="primary">${submit}</button></form>
    ${auth === 'login' ? '<button class="link" data-auth="reset">Забыли пароль?</button> ' : ''}<button class="link" data-auth="${next}">${other}</button></main>`;
  const go = (to) => { auth = to; renderAuth(); };
  for (const b of app.querySelectorAll('[data-auth]')) b.onclick = () => { known.name = $('[name=name]', app).value; go(b.dataset.auth); };
  $('form', app).onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('.primary', app), d = Object.fromEntries(new FormData(e.target)); btn.disabled = true;
    try {
      const r = await api[auth](d);
      if (r.temp || r.change) { Object.assign(known, { name: d.name, temp: r.temp ?? d.password }); go('change'); return $('[name=password]', app).focus(); }
      Object.assign(known, { name: '', temp: '' }); auth = 'login';
      await load();
    } catch (err) { toast(err.message); btn.disabled = false; }
  };
}

// ---------- экран ----------
function render(slide = 0) {
  dress(S.me.teams, S.me.id);
  const [, view, mounted] = VIEWS[ui.tab];
  const old = S.now - (S.sync.last ?? 0) > 15 * 60e3;
  app.innerHTML = `<div class="wrap"><header><div class="brand"><button data-home title="На главную, к матчам">${logo(34)}<span>NBA <em>Coins</em></span></button></div>
    <nav class="tabs" aria-label="Разделы">${TABS.map((k) => `<button data-tab="${k}"${ui.tab === k ? ' aria-current="page"' : ''}>${ICONS[k]}${VIEWS[k][0]}</button>`).join('')}</nav>
    <button class="wallet" data-tab="me" title="Личный кабинет"${ui.tab === 'me' ? ' aria-current="page"' : ''}><span><b class="num">${euro(S.me.balance)}</b><small>${esc(S.me.name)}</small></span>${avatar(S, S.me)}</button></header>
    ${canTopup() ? `<div class="card banner"><span>На балансе меньше ${S.rules.below} €. Можно пополнить на ${S.rules.topup} € по коду.</span><button class="primary" data-topup>Пополнить</button></div>` : ''}
    ${old ? '<div class="card banner">Данные о матчах давно не обновлялись. Ставки могут временно не приниматься.</div>' : ''}
    <main${slide ? ` class="slide" style="--from:${slide * 32}px"` : ''}>${HEAD[ui.tab] ? `<div class="head"><h1>${VIEWS[ui.tab][0]}</h1><p>${ui.tab === 'games' && S.me.limits?.single ? 'Выбери исход матча.' : HEAD[ui.tab]}</p></div>` : ''}${view(S, ui)}</main>${ui.tab === 'news' ? '' : '<footer><button class="link" data-tab="news">Что нового</button></footer>'}</div>`;
  mounted?.(S, ui, app);
}

// ---------- нижняя панель: ставка или пополнение ----------
function hideSheet() { sheetMode = null; sheet.innerHTML = ''; }
function closeSheet() { hideSheet(); Object.assign(ui, { picks: [], stake: null, key: null, change: null, clash: null }); }
function openSheet(mode, html, submit) {
  const rise = sheet.firstChild ? '' : ' rise'; // выезжает только при появлении, а не при каждом выборе
  sheetMode = mode;
  sheet.innerHTML = `<form class="sheet${rise}"><button type="button" class="link close" aria-label="Закрыть">✕</button>${html}</form>`;
  $('.close', sheet).onclick = () => { closeSheet(); render(); };
  $('form', sheet).onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('.primary', sheet); btn.disabled = true;
    try { const [state, msg] = await submit(); S = state; closeSheet(); toast(msg); render(); }
    catch (err) { toast(err.message); btn.disabled = false; for (const p of ui.picks) props.delete(p.gameId); await load(); }
  };
}
const isLive = () => ui.picks.some((p) => p.live);
let refreshSlip = () => {};
// ставки на игроков: линия матча берётся отдельным запросом и хранится минуту
const props = new Map();
async function getProps(game) {
  const old = props.get(game);
  if (old && Date.now() - old.at < 55e3) return old.data;
  const data = parseProps(await api.props(game));
  props.set(game, { at: Date.now(), data });
  return data;
}
const notStarted = (g) => g?.state === 'pre' && g.start > Date.now() && g.status === 'STATUS_SCHEDULED';
// событие не подошло к купону: прежний выбор на месте, что делать, решает игрок
function clashBox() {
  const c = ui.clash;
  if (!c) return '';
  const label = (p) => esc(pickLabel(p, S.games.find((x) => x.id === p.gameId)));
  const text = c.why === 'game' ? `С этого матча уже выбрано: ${label(c.old)}. Вместе нельзя, с одного матча берётся одно событие.` : c.why === 'live' ? 'Лайв ставится отдельно, вместе с другими событиями нельзя.' : `В экспрессе может быть не больше ${MAX_LEGS} событий.`;
  return `<div class="clash" role="alert"><p>${text}</p>${c.next ? `<button type="button" class="chip" data-swap>Заменить на: ${label(c.next)}</button>` : ''}<button type="button" class="link" data-keep>${c.next ? 'Оставить как было' : 'Понятно'}</button></div>`;
}
const redraw = () => { emptied(); render(); betSheet(); refreshMatch(); };
const slip = {
  picks: () => ui.picks, props: getProps,
  choose: (next) => { const r = addPick(ui.picks, next, S.me.limits?.single ? 1 : MAX_LEGS); ui.picks = r.picks; ui.clash = r.clash ?? null; redraw(); },
  swap: () => { if (ui.clash?.after) ui.picks = ui.clash.after; ui.clash = null; redraw(); },
  keep: () => { ui.clash = null; redraw(); },
  open: () => { closeMatch(); betSheet(); $('input', sheet)?.focus(); },
  bar: () => clashBox() || (ui.picks.length ? `<div class="row between"><span>В купоне ${ui.picks.length} ${plural(ui.picks.length, 'событие', 'события', 'событий')}, кэф <b class="num">${odd(totalOdds(ui.picks))}</b></span><button class="primary" data-slip>К купону</button></div>` : ''),
};
function betSheet() {
  const change = ui.change && S.bets.find((b) => b.id === ui.change), n = ui.picks.length;
  const max = Math.floor(S.me.balance / 100) + (change?.stake ?? 0); // деньги старой ставки вернутся
  if (!n && change) return openSheet('bet', '<div class="what"><b>Изменение ставки</b><span>Выбери событие в списке матчей. Крестик оставит ставку как была.</span></div>');
  if (!n) return hideSheet();
  const fixed = S.me.limits?.stake, q = quota(S, change?.id); // личные правила
  if (max < (fixed ?? 1)) { closeSheet(); render(); return toast(fixed ? `На балансе меньше ${fixed} €` : 'На балансе нет денег'); }
  const scroll = $('.slip', sheet)?.scrollTop ?? 0;
  ui.key = newKey(); // новый состав купона, новая попытка
  const live = isLive(), old = $('input', sheet)?.value;
  const legs = ui.picks.map((p) => {
    const g = S.games.find((x) => x.id === p.gameId);
    return `<li data-leg="${esc(p.gameId)}"><div><b>${esc(pickLabel(p, g))}</b><small>${esc(g.home.name)} – ${esc(g.away.name)}</small></div><b class="num">${odd(p.odds)}</b><button type="button" class="link" data-drop="${esc(p.gameId)}" aria-label="Убрать ${esc(pickLabel(p, g))}">✕</button></li>`;
  }).join('');
  openSheet('bet', `<div class="what"><b>${change ? 'Изменение: ' : ''}${n > 1 ? `Экспресс, ${n} ${plural(n, 'событие', 'события', 'событий')}` : live ? 'Лайв' : 'Ординар'}</b><span>${change ? 'Кэфы текущие. Прежняя ставка в силе, пока не сохранишь' : n > 1 ? 'Должны зайти все события' : live ? 'Примем по текущему кэфу после проверки счёта, обычно до минуты' : S.me.limits?.single ? 'Другой выбор заменит этот' : 'Добавь ещё матч, и получится экспресс'}</span></div>
    ${q ? `<p class="hint">${q.left ? `Осталось ставок за сутки: <b>${q.left} из ${q.day}</b>` : `Лимит ${q.day} за сутки исчерпан. Следующая ставка с <b>${time(q.next)}</b>`}</p>` : ''}
    ${clashBox()}<ul class="slip">${legs}</ul>
    <div class="row"><input class="num" type="number" inputmode="numeric" min="1" max="${max}" step="1" required aria-label="Сумма ставки в евро" placeholder="Сумма"${fixed ? ' readonly' : ''} value="${esc(fixed ?? old ?? ui.stake ?? '')}">
    ${fixed ? '<span>фиксированная</span></div>' : `${[5, 10, 25].filter((v) => v < max).map((v) => `<button type="button" class="chip" data-amt="${v}">${v} €</button>`).join('')}<button type="button" class="chip" data-amt="${max}">Всё</button></div>`}
    <div class="row between"><span>Кэф <b class="num" id="kef"></b>, выплата <b class="num" id="win"></b></span><button class="primary"${q?.left === 0 ? ' disabled' : ''}>${change ? 'Сохранить' : 'Поставить'}</button></div>`,
  async () => [await api.bet({ key: ui.key, legs: ui.picks, stake: Number(input.value), change: change?.id }), change ? 'Ставка изменена' : n > 1 ? 'Экспресс принят' : live ? 'Проверяем счёт, ставка скоро подтвердится' : 'Ставка принята']);
  const input = $('input', sheet);
  const update = () => { const v = Number(input.value), total = totalOdds(ui.picks); $('#kef').textContent = odd(total); ui.stake = v || null; $('#win').textContent = Number.isInteger(v) && v > 0 ? euro(v * total) : '–'; };
  input.oninput = update; update();
  // меняем только числа, чтобы не сбивать ввод суммы
  refreshSlip = () => {
    for (const p of ui.picks) {
      const li = sheet.querySelector(`[data-leg="${CSS.escape(p.gameId)}"]`), g = S.games.find((x) => x.id === p.gameId);
      li.querySelector('div b').textContent = pickLabel(p, g);
      li.querySelector(':scope > b').textContent = odd(p.odds);
    }
    update();
  };
  $('.slip', sheet).scrollTop = scroll;
  if ($('[data-swap]', sheet)) $('[data-swap]', sheet).onclick = slip.swap;
  if ($('[data-keep]', sheet)) $('[data-keep]', sheet).onclick = slip.keep;
  sheet.querySelectorAll('[data-amt]').forEach((b) => { b.onclick = () => { input.value = b.dataset.amt; update(); }; });
  sheet.querySelectorAll('[data-drop]').forEach((b) => { b.onclick = () => { ui.picks = ui.picks.filter((p) => p.gameId !== b.dataset.drop); ui.clash = null; emptied(); render(); betSheet(); }; });
}
// купон опустел: обычный закрываем, а при изменении ставки ждём нового выбора
const emptied = () => { if (!ui.picks.length && !ui.change) closeSheet(); };
async function changeBet(b) {
  closeSheet();
  await Promise.all(b.legs.filter((l) => l.player_id).map((l) => getProps(l.game_id).catch(() => null)));
  const legs = b.legs.map((l) => { if (l.player_id) { const o = props.get(l.game_id)?.data, next = o?.open && findLine(o, { ...l, player: l.player_id }); return next && { gameId: l.game_id, player: l.player_id, name: l.player, market: l.market, side: l.side, odds: next.odds, line: next.line, live: false }; } const g = S.games.find((x) => x.id === l.game_id), o = canBet(g) && !g.odds.live ? g.odds[l.market]?.[l.side] : null; return o && { gameId: l.game_id, market: l.market, side: l.side, odds: o.odds, line: o.line, live: false }; });
  Object.assign(ui, { change: b.id, stake: b.stake, picks: legs.filter(Boolean), tab: 'games', games: 'next' });
  render(); betSheet(); scrollTo(0, 0);
  if (!legs.every(Boolean)) toast('Одного из событий сейчас нет в линии, выбери другое');
  else if (b.legs.some((l, i) => l.odds !== legs[i].odds || l.line !== legs[i].line)) toast('Линия с тех пор изменилась, проверь купон');
}
function removeSheet(b) {
  closeSheet();
  openSheet('remove', `<div class="what"><b>Удалить ставку?</b><span>${esc(betLabel(b))}. На баланс вернётся ${b.stake} €.</span></div>
    <div class="row"><button class="primary">Удалить</button></div>`, async () => [await api.remove(b.id), 'Ставка удалена, деньги вернулись']);
}
function topupSheet() {
  closeSheet();
  openSheet('topup', `<div class="what"><b>Пополнить на ${S.rules.topup} €</b><span>Введи код. На прибыль в статистике пополнение не влияет.</span></div>
    <div class="row"><input aria-label="Код пополнения" placeholder="Код" autocomplete="off" autocapitalize="characters" required><button class="primary">Пополнить</button></div>`,
  async () => [await api.topup($('input', sheet).value), `Баланс пополнен на ${S.rules.topup} €`]);
  $('input', sheet).focus();
}
// квадрат из середины фото, 128 на 128: на сервер уходит несколько килобайт
async function shrink(file) {
  const img = await createImageBitmap(file).catch(() => { throw new Error('Это фото не открывается, попробуй JPG или PNG'); });
  const c = document.createElement('canvas'), n = Math.min(img.width, img.height), x = c.getContext('2d');
  c.width = c.height = 128;
  x.fillStyle = '#fff'; x.fillRect(0, 0, 128, 128);
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, (img.width - n) / 2, (img.height - n) / 2, n, n, 0, 0, 128, 128);
  return c.toDataURL('image/jpeg', 0.85);
}
function profileSheet() {
  closeSheet();
  let photo; // undefined: не меняли, '': убрали
  openSheet('profile', `<div class="what"><b>Ник и фото</b><span>Их видят все игроки. Вход остаётся по имени ${esc(S.me.login)}.</span></div>
    <div class="row"><span id="face"></span><label class="chip file">Выбрать фото<input class="sr" type="file" accept="image/*"></label><button type="button" class="link" data-noface>Убрать</button></div>
    <div class="row"><input id="nick" aria-label="Ник" placeholder="${esc(S.me.login)}" maxlength="20" autocomplete="off" value="${esc(S.me.nick ?? S.me.name)}"><button class="primary">Сохранить</button></div>`,
  async () => [await api.profile({ nick: $('#nick').value, avatar: photo }), 'Профиль сохранён']);
  const show = () => { const src = photo ?? S.faces?.[S.me.id]; $('#face').innerHTML = avatar(S, S.me, 64, src ?? ''); $('[data-noface]', sheet).hidden = !src; };
  show();
  $('[data-noface]', sheet).onclick = () => { photo = ''; show(); };
  $('[type=file]', sheet).onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try { const p = await shrink(file); if (sheetMode === 'profile') { photo = p; show(); } } catch (err) { toast(err.message); }
  };
}
const crests = (list = Object.keys(TEAMS)) => `<div class="crest">${list.map((k) => [k, TEAMS[k]]).map(([k, [name]]) => `<button type="button" data-crest="${k}"><img src="${emblem(k)}" alt="" width="44" height="44" loading="lazy">${name}</button>`).join('')}</div>`;
// топ-3 любимых команд. Номер на эмблеме: место, повторное нажатие снимает выбор
function teamsSheet() {
  closeSheet();
  let mine = [...(S.me.teams ?? [])];
  openSheet('teams', `<div class="what"><b>Твои 3 любимые команды</b><span>${fan.look(S.me.id) ? 'Это голос. Цвета сайта сейчас из твоего дизайна в кабинете.' : 'Сайт будет в цветах одной из них, при каждом заходе случайной.'}</span></div>
    ${crests()}
    <button class="primary"></button>`, async () => [await api.teams(mine), fan.look(S.me.id) ? 'Голос принят' : 'Голос принят, цвета обновлены']);
  const show = () => {
    sheet.querySelectorAll('[data-crest]').forEach((b) => { const n = mine.indexOf(b.dataset.crest); b.setAttribute('aria-pressed', n >= 0); $('i', b)?.remove(); if (n >= 0) b.insertAdjacentHTML('beforeend', `<i>${n + 1}</i>`); });
    const b = $('.primary', sheet); b.disabled = mine.length !== 3; b.textContent = mine.length === 3 ? 'Сохранить' : `Выбрано ${mine.length} из 3`;
  };
  show();
  $('.crest', sheet).onclick = (e) => {
    const k = e.target.closest('button')?.dataset.crest;
    if (!k) return;
    if (mine.includes(k)) mine = mine.filter((x) => x !== k); else if (mine.length < 3) mine.push(k); else return toast('Уже выбраны три, сначала сними одну');
    show();
  };
}
// свой дизайн: одна команда или несколько, на голос за топ-3 не влияет
function lookSheet() {
  closeSheet();
  let mine = [...(fan.look(S.me.id) ?? [])];
  openSheet('look', `<div class="what"><b>Выбери свой дизайн</b><span>Одна команда: сайт всегда в её цветах. Несколько: при каждом заходе случайная из них. На голос за топ-3 не влияет.</span></div>
    ${crests()}
    <button class="primary"></button>`, async () => { setLook(S.me.id, mine); return [S, mine.length ? 'Дизайн обновлён' : 'Свой дизайн снят']; });
  const show = () => {
    sheet.querySelectorAll('[data-crest]').forEach((b) => { const on = mine.includes(b.dataset.crest); b.setAttribute('aria-pressed', on); $('i', b)?.remove(); if (on) b.insertAdjacentHTML('beforeend', '<i aria-hidden="true">✓</i>'); });
    $('.primary', sheet).textContent = mine.length ? `Сохранить (${mine.length})` : S.me.teams ? 'Цвета из топ-3' : 'Обычные синие цвета';
  };
  show();
  $('.crest', sheet).onclick = (e) => {
    const k = e.target.closest('button')?.dataset.crest;
    if (k) { mine = mine.includes(k) ? mine.filter((x) => x !== k) : [...mine, k]; show(); }
  };
}
// прогноз или голос. Игрок выбирается в два шага: команда, потом состав. result: админ вносит итог
function voteSheet(key, result = false) {
  const q = question(key);
  closeSheet();
  let picked = [...((result ? S.votes.results[key] : myPick(S, key)) ?? [])], team = null;
  // убрать можно только выбор этого тура: из прошлых туров вернётся зафиксированный
  const log = S.votes.log[key]?.[S.me.id], turn = S.votes.rounds.find((r) => r.closes === S.votes.until)?.n, old = !result && log && Object.keys(log).some((n) => n < turn);
  const had = picked.length > 0 && (result || !log || Boolean(log[turn])), byTeam = q.kind === 'team';
  openSheet('vote', `<div class="what"><b>${result ? 'Итог: ' : ''}${q.label}</b><span></span></div><div class="options"></div>
    <div class="row"><button class="primary"></button>${had ? `<button type="button" class="link" data-none>${old ? 'Вернуть прошлый' : 'Убрать выбор'}</button>` : ''}</div>`,
  async () => [await api.forecast(key, picked, result), !picked.length ? (old ? 'Вернулся прошлый выбор' : 'Выбор убран') : result ? 'Итог внесён' : 'Выбор сохранён']);
  const box = $('.options', sheet), hint = $('.what span', sheet), save = $('.primary', sheet);
  const mark = () => {
    box.querySelectorAll('[data-crest]').forEach((b) => { const on = byTeam ? picked.includes(b.dataset.crest) : picked[0]?.team === b.dataset.crest; b.setAttribute('aria-pressed', on); $('i', b)?.remove(); if (on) b.insertAdjacentHTML('beforeend', '<i aria-hidden="true">✓</i>'); });
    box.querySelectorAll('[data-man]').forEach((b) => b.setAttribute('aria-pressed', picked[0]?.id === b.dataset.man));
    save.disabled = picked.length !== q.n;
    save.textContent = q.n > 1 && picked.length < q.n ? `Выбрано ${picked.length} из ${q.n}` : byTeam || !picked.length ? 'Сохранить' : `Сохранить: ${picked[0].name}`;
  };
  const teams = () => { team = null; hint.textContent = q.n > 1 ? `Отметь ${q.n} команд.` : byTeam ? 'Выбери команду.' : 'Сначала команда, потом игрок.'; box.innerHTML = crests(conf(q.side)); mark(); };
  const roster = async (t) => {
    team = t; hint.textContent = `${TEAMS[t][0]}: выбери игрока.`;
    const back = '<button type="button" class="link" data-back>‹ Другая команда</button>';
    box.innerHTML = `${back}<p class="empty">Загружаем состав…</p>`;
    const r = await nba.roster(teamId(t)).catch(() => null);
    if (team !== t || !box.isConnected) return;
    box.innerHTML = back + (r ? `<div class="men">${sortFor(q, r.players).map((p) => `<button type="button" data-man="${esc(p.id)}">${face(p, 52)}<span><b>${esc(p.name)}</b><small>${esc([p.role, p.rookie && 'новичок'].filter(Boolean).join(', '))}</small></span></button>`).join('')}</div>` : '<p class="empty">Состав не загрузился. Попробуй ещё раз.</p>');
    mark();
  };
  box.onclick = (e) => {
    const b = e.target.closest('button'), k = b?.dataset.crest;
    if (!b) return;
    if ('back' in b.dataset) teams();
    else if (b.dataset.man) { picked = [{ id: b.dataset.man, name: $('b', b).textContent, team }]; mark(); }
    else if (!byTeam) roster(k);
    else if (picked.includes(k)) { picked = picked.filter((x) => x !== k); mark(); }
    else if (q.n === 1) { picked = [k]; mark(); }
    else if (picked.length < q.n) { picked.push(k); mark(); }
    else toast(`Уже выбрано ${q.n}, сначала сними одну`);
  };
  if (had) $('[data-none]', sheet).onclick = () => { picked = []; save.disabled = false; $('form', sheet).requestSubmit(); };
  teams();
}
// при первом заходе предлагаем сами, один раз. Потом выбор лежит в кабинете
function offerTeams() {
  if (S.me.teams !== null || fan.skipped(S.me.id) || sheetMode || document.querySelector('dialog[open]')) return;
  fan.skip(S.me.id); teamsSheet();
}
function officialSheet(u) {
  closeSheet();
  openSheet('official', `<div class="what"><b>Официальное имя</b><span>${u.nicked ? 'Ник' : 'Логин'} игрока: ${esc(u.nick)}. На сайте будет только имя. Пустое поле вернёт ${u.nicked ? 'ник' : 'логин'}.</span></div>
    <div class="row"><input aria-label="Официальное имя" placeholder="Имя" maxlength="30" autocomplete="off" value="${esc(u.official ?? '')}"><button class="primary">Сохранить</button></div>`,
  async () => [await api.official(u.id, $('input', sheet).value), 'Имя сохранено']);
  $('input', sheet).focus();
}
// линия обновилась: купон не должен молча держать старые коэффициенты
async function syncPicks() {
  await Promise.all([...new Set(ui.picks.filter((p) => p.player).map((p) => p.gameId))].map((k) => getProps(k).catch(() => null)));
  if (!ui.picks.length || !S) return;
  let closed = 0, moved = 0, lines = 0;
  ui.picks = ui.picks.filter((p) => {
    const g = S.games.find((x) => x.id === p.gameId), line = p.player && props.get(p.gameId)?.data, o = p.player ? (line ? line.open && findLine(line, p) : p) : g?.odds?.[p.market]?.[p.side];
    if (!o || (p.player ? !notStarted(g) : !canBet(g) || Boolean(g.odds.live) !== p.live)) { closed++; return false; }
    if (o.odds !== p.odds || o.line !== p.line) { if (o.line !== p.line) lines++; Object.assign(p, { odds: o.odds, line: o.line }); moved++; }
    return true;
  });
  if (!closed && !moved) return;
  if (closed) toast(ui.picks.length ? 'Приём на одно из событий закрыт, оно убрано из купона' : 'Приём на эту ставку закрыт');
  else if (lines) toast('Линия изменилась, проверь купон');
  else if (!isLive()) toast('Коэффициент обновился');
  ui.clash = null;
  emptied();
  if (sheetMode === 'bet') closed ? betSheet() : refreshSlip();
}

app.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b || !S) return;
  const { tab, set, pick, team, match, fold, change, remove, official } = b.dataset;
  if ('home' in b.dataset) { // логотип: всегда к ближайшим матчам, купон остаётся
    const dir = ui.tab === 'games' ? 0 : -1;
    Object.assign(ui, { tab: 'games', games: 'next' }); hideSheet(); render(dir); scrollTo({ top: 0, behavior: dir ? 'instant' : 'smooth' }); betSheet();
  } else if (tab && tab !== ui.tab) {
    const keys = Object.keys(VIEWS), dir = Math.sign(keys.indexOf(tab) - keys.indexOf(ui.tab));
    ui.tab = tab; hideSheet(); render(dir); scrollTo(0, 0);
    if (tab === 'games') betSheet(); // купон не теряется при переходе по вкладкам
  } else if (set) {
    const i = set.indexOf(':'); ui[set.slice(0, i)] = set.slice(i + 1); render();
  } else if (pick) {
    const [gameId, market, side] = pick.split('|');
    const g = S.games.find((x) => x.id === gameId), o = canBet(g) ? g.odds[market]?.[side] : null, live = Boolean(g?.odds?.live);
    if (o) slip.choose({ gameId, market, side, odds: o.odds, line: o.line, live });
    else { ui.picks = ui.picks.filter((p) => p.gameId !== gameId); redraw(); }
  } else if (change || remove) {
    const bet = S.bets.find((x) => x.id === Number(change ?? remove)), why = bet && lockReason(bet);
    if (change) closeMatch();
    if (!bet || why) { toast(why ?? 'Этой ставки уже нет'); render(); } else change ? changeBet(bet) : removeSheet(bet);
  } else if (official) officialSheet(S.users.find((u) => u.id === Number(official)));
  else if (fold) { if (!ui.open.delete(fold)) ui.open.add(fold); render(); } else if (team) openTeam(team); else if (match) openMatch(match, slip);
  else if ('topup' in b.dataset) topupSheet();
  else if ('profile' in b.dataset) profileSheet();
  else if ('teams' in b.dataset) teamsSheet();
  else if (b.dataset.vote) voteSheet(b.dataset.vote);
  else if (b.dataset.result) voteSheet(b.dataset.result, true);
  else if ('look' in b.dataset) lookSheet();
  else if ('calm' in b.dataset) { toggle(); render(); }
  else if ('out' in b.dataset) { S = null; ui.tab = 'games'; await api.logout().catch(() => {}); auth = 'login'; renderAuth(); }
});
let resizeTimer;
addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => S && VIEWS[ui.tab][2]?.(S, ui, app), 150); });

// сообщить, чем закончилась проверка моей лайв-ставки
function announce(before) {
  for (const old of before?.bets ?? []) {
    if (old.status !== 'check' || old.user_id !== S.me.id) continue;
    const now = S.bets.find((b) => b.id === old.id);
    if (now?.status === 'void') toast('Лайв-ставка отменена: счёт изменился. Деньги вернулись');
    else if (now && now.status !== 'check') toast('Лайв-ставка принята');
  }
}
async function load() {
  if (!api.signedIn()) { S = null; if (!$('.auth')) renderAuth(); return; }
  try {
    const before = S;
    S = await api.state();
    announce(before);
    if (ui.change) { // пока меняли ставку, она могла закрыться
      const bet = S.bets.find((b) => b.id === ui.change), why = bet ? lockReason(bet) : 'Ставка уже изменена, проверь её в кабинете';
      if (why) { closeSheet(); toast(why); }
    }
    await syncPicks();
    if (sheetMode === 'topup' && !canTopup()) closeSheet();
    render();
    offerTeams();
  } catch (e) {
    if (e.status === 401) { S = null; renderAuth(); }
    else if (!S) {
      app.innerHTML = `<main class="auth">${logo(88)}<h1>NBA <em>Coins</em></h1><p>${esc(e.message)}. Проверь интернет и попробуй снова.</p><button class="primary">Повторить</button></main>`;
      $('.primary', app).onclick = load;
    }
  }
}
if (api.signedIn()) dress(fan.teams()); // цвета с прошлого раза, чтобы экран не перекрашивался
load();
// во время матчей и проверки лайва обновляемся чаще
let lastLoad = 0;
setInterval(() => {
  if (!S || document.hidden) return;
  const fast = S.games.some((g) => g.state === 'in') || S.bets.some((b) => b.status === 'check');
  if (Date.now() - lastLoad < (fast ? 10e3 : 30e3)) return;
  lastLoad = Date.now(); load();
}, 2e3);
document.addEventListener('visibilitychange', () => { if (S && !document.hidden) load(); });
