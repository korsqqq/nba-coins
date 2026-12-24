import { api } from './api.js';
import { $, esc, euro, odd, pickLabel } from './format.js';
import { gamesView } from './views/games.js';
import { betsView } from './views/bets.js';
import { statsView, statsMounted } from './views/stats.js';

const VIEWS = { games: ['Матчи', gamesView], bets: ['Ставки', betsView], stats: ['Статистика', statsView, statsMounted] };
const app = $('#app'), sheet = $('#sheet');
let S = null, auth = 'login', sheetMode = null;
const ui = { tab: 'games', games: 'next', bets: 'all', period: 'all', player: null, pick: null };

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
function renderAuth() {
  closeSheet();
  const reg = auth === 'register';
  app.innerHTML = `<main class="auth"><h1>NBA Coins</h1><p>Прогнозы на НБА с друзьями. На старте 100 виртуальных евро, настоящих денег здесь нет.</p>
    <form class="card"><label>Имя<input name="name" autocomplete="username" required maxlength="20"></label>
    <label>Пароль<input name="password" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" required minlength="6"></label>
    ${reg ? '<label>Код приглашения<input name="invite" autocomplete="off" required></label>' : ''}
    <button class="primary">${reg ? 'Создать аккаунт' : 'Войти'}</button></form>
    <button class="link" data-auth>${reg ? 'У меня уже есть аккаунт' : 'Создать аккаунт'}</button></main>`;
  $('[data-auth]').onclick = () => { auth = reg ? 'login' : 'register'; renderAuth(); };
  $('form', app).onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('.primary', app); btn.disabled = true;
    try { await api[auth](Object.fromEntries(new FormData(e.target))); await load(); }
    catch (err) { toast(err.message); btn.disabled = false; }
  };
}

// ---------- экран ----------
function render(slide = 0) {
  const [, view, mounted] = VIEWS[ui.tab];
  const old = S.now - (S.sync.last ?? 0) > 15 * 60e3;
  app.innerHTML = `<div class="wrap"><header><span class="brand">NBA Coins</span>
    <nav class="tabs" aria-label="Разделы">${Object.entries(VIEWS).map(([k, [n]]) => `<button data-tab="${k}"${ui.tab === k ? ' aria-current="page"' : ''}>${n}</button>`).join('')}</nav>
    <div class="wallet"><b class="num">${euro(S.me.balance)}</b><span>${esc(S.me.name)}</span></div><button class="link" data-out>Выйти</button></header>
    ${canTopup() ? `<div class="card banner"><span>На балансе меньше ${S.rules.below} €. Можно пополнить на ${S.rules.topup} € по коду.</span><button class="primary" data-topup>Пополнить</button></div>` : ''}
    ${old ? '<div class="card banner">Данные о матчах давно не обновлялись. Ставки могут временно не приниматься.</div>' : ''}
    <main${slide ? ` class="slide" style="--from:${slide * 32}px"` : ''}>${view(S, ui)}</main></div>`;
  mounted?.(S, ui, app);
}

// ---------- нижняя панель: ставка или пополнение ----------
function closeSheet() { sheetMode = null; ui.pick = null; sheet.innerHTML = ''; }
function openSheet(mode, html, submit) {
  sheetMode = mode;
  sheet.innerHTML = `<form class="sheet"><button type="button" class="link close" aria-label="Закрыть">✕</button>${html}</form>`;
  $('.close', sheet).onclick = () => { closeSheet(); render(); };
  $('form', sheet).onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('.primary', sheet); btn.disabled = true;
    try { const [state, msg] = await submit(); S = state; closeSheet(); toast(msg); render(); }
    catch (err) { toast(err.message); btn.disabled = false; await load(); }
  };
}
function betSheet() {
  const p = ui.pick, g = S.games.find((x) => x.id === p.gameId), max = Math.floor(S.me.balance / 100);
  if (max < 1) { closeSheet(); render(); return toast('На балансе нет денег'); }
  openSheet('bet', `<div class="what"><b>${esc(pickLabel(p, g))}</b><span>${esc(g.home.name)} – ${esc(g.away.name)}, коэффициент <b class="num">${odd(p.odds)}</b></span></div>
    <div class="row"><input class="num" type="number" inputmode="numeric" min="1" max="${max}" step="1" required aria-label="Сумма ставки в евро" placeholder="Сумма, €" value="${p.stake ?? ''}">
    ${[5, 10, 25].filter((n) => n < max).map((n) => `<button type="button" class="chip" data-amt="${n}">${n} €</button>`).join('')}<button type="button" class="chip" data-amt="${max}">Всё</button></div>
    <div class="row between"><span>Выплата <b class="num" id="win"></b></span><button class="primary">Поставить</button></div>`,
  async () => [await api.bet({ ...p, stake: Number(input.value) }), 'Ставка принята']);
  const input = $('input', sheet);
  const update = () => { const n = Number(input.value); p.stake = n || null; $('#win').textContent = Number.isInteger(n) && n > 0 ? euro(n * p.odds) : '–'; };
  input.oninput = update; update();
  sheet.querySelectorAll('[data-amt]').forEach((b) => { b.onclick = () => { input.value = b.dataset.amt; update(); }; });
}
function topupSheet() {
  closeSheet();
  openSheet('topup', `<div class="what"><b>Пополнить на ${S.rules.topup} €</b><span>Введи код. На прибыль в статистике пополнение не влияет.</span></div>
    <div class="row"><input aria-label="Код пополнения" placeholder="Код" autocomplete="off" autocapitalize="characters" required><button class="primary">Пополнить</button></div>`,
  async () => [await api.topup($('input', sheet).value), `Баланс пополнен на ${S.rules.topup} €`]);
  $('input', sheet).focus();
}
// линия обновилась: открытая ставка не должна молча держать старый коэффициент
function syncPick() {
  const p = ui.pick;
  if (!p) return;
  const g = S.games.find((x) => x.id === p.gameId), o = g?.odds?.[p.market]?.[p.side];
  if (!o || g.start <= Date.now()) { closeSheet(); toast('Приём на эту ставку закрыт'); }
  else if (o.odds !== p.odds || o.line !== p.line) { Object.assign(p, { odds: o.odds, line: o.line }); toast('Коэффициент обновился'); betSheet(); }
}

app.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b || !S) return;
  const { tab, set, pick } = b.dataset;
  if (tab && tab !== ui.tab) {
    const keys = Object.keys(VIEWS), dir = Math.sign(keys.indexOf(tab) - keys.indexOf(ui.tab));
    ui.tab = tab; closeSheet(); render(dir); scrollTo(0, 0);
  } else if (set) {
    const i = set.indexOf(':'); ui[set.slice(0, i)] = set.slice(i + 1); render();
  } else if (pick) {
    const [gameId, market, side] = pick.split('|'), old = ui.pick;
    const o = S.games.find((g) => g.id === gameId)?.odds?.[market]?.[side];
    if (!o || (old && old.gameId === gameId && old.market === market && old.side === side)) { closeSheet(); return render(); }
    ui.pick = { gameId, market, side, odds: o.odds, line: o.line, stake: old?.stake ?? null, key: newKey() };
    render(); betSheet();
  } else if ('topup' in b.dataset) topupSheet();
  else if ('out' in b.dataset) { S = null; await api.logout().catch(() => {}); auth = 'login'; renderAuth(); }
});
let resizeTimer;
addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => S && VIEWS[ui.tab][2]?.(S, ui, app), 150); });

async function load() {
  if (!api.signedIn()) { S = null; if (!$('.auth')) renderAuth(); return; }
  try {
    S = await api.state();
    syncPick();
    if (sheetMode === 'topup' && !canTopup()) closeSheet();
    render();
  } catch (e) {
    if (e.status === 401) { S = null; renderAuth(); }
    else if (!S) {
      app.innerHTML = `<main class="auth"><h1>NBA Coins</h1><p>${esc(e.message)}. Проверь интернет и попробуй снова.</p><button class="primary">Повторить</button></main>`;
      $('.primary', app).onclick = load;
    }
  }
}
load();
setInterval(() => { if (S && !document.hidden) load(); }, 30e3);
document.addEventListener('visibilitychange', () => { if (S && !document.hidden) load(); });
