// Единственное место, где сайт общается с Supabase.
import cfg from './config.js';
import { collector } from './parts.js';
import { tr, trServer } from './i18n.js';

const KEY = 'nba-token';
let memory = null; // запасной вариант, если браузер запретил localStorage
const token = {
  get: () => { try { return localStorage.getItem(KEY) ?? memory; } catch { return memory; } },
  set: (t) => { memory = t; try { t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY); } catch { /* останется в памяти */ } },
};
const fail = (msg, status) => Object.assign(new Error(msg), { status });

async function rpc(fn, args) {
  let res;
  try {
    res = await fetch(`${cfg.url}/rest/v1/rpc/${fn}`, {
      method: 'POST', headers: { 'content-type': 'application/json', apikey: cfg.key },
      body: JSON.stringify(args), signal: AbortSignal.timeout(20000),
    });
  } catch { throw fail(tr('Нет связи с сервером'), 0); }
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401) token.set(null);
    throw fail(res.status < 500 && json?.message ? trServer(json.message) : tr('Ошибка сервера, попробуй ещё раз'), res.status);
  }
  return json;
}
async function enter(fn, args) {
  const r = await rpc(fn, args);
  if (r.error) throw fail(trServer(r.error), 400);
  if (r.token) token.set(r.token);
  return r;
}

const parts = collector();

export const api = {
  signedIn: () => Boolean(token.get()),
  register: (d) => enter('nba_register', { p_name: d.name, p_password: d.password, p_invite: d.invite }),
  login: (d) => enter('nba_login', { p_name: d.name, p_password: d.password }),
  // сброс: временный пароль в ответе, по нему задаётся новый. Вход с временным возвращает { change: true }
  reset: (d) => enter('nba_reset', { p_name: d.name }),
  change: (d) => enter('nba_new_password', { p_name: d.name, p_temp: d.temp, p_password: d.password }),
  logout: async () => { const t = token.get(); token.set(null); if (t) await rpc('nba_logout', { p_token: t }); },
  // обновление экрана: база присылает только изменившиеся части
  state: async () => parts.merge(await rpc('nba_poll', { p_token: token.get(), p_seen: parts.seen() })),
  topup: (code) => rpc('nba_topup', { p_token: token.get(), p_code: code }),
  // avatar: undefined = не менять, '' = убрать
  profile: ({ nick, avatar }) => rpc('nba_profile', { p_token: token.get(), p_nick: nick, p_avatar: avatar ?? null }),
  teams: (list) => rpc('nba_teams', { p_token: token.get(), p_teams: list }), // любимые, по порядку
  forecast: (key, pick, result) => rpc('nba_forecast', { p_token: token.get(), p_key: key, p_pick: pick, p_result: result }), // result: итог, только админ
  official: (id, name) => rpc('nba_official', { p_token: token.get(), p_user: id, p_name: name }), // только админ
  props: (game) => rpc('nba_props', { p_token: token.get(), p_game: game }),
  videos: (game) => rpc('nba_videos', { p_token: token.get(), p_game: game }),
  remove: (id) => rpc('nba_remove', { p_token: token.get(), p_bet: id }),
  // change: номер ставки, которую заменяет эта
  bet: ({ key, legs, stake, change }) => rpc(change ? 'nba_change' : 'nba_place', {
    p_token: token.get(), p_key: key, p_stake: stake, ...(change && { p_bet: change }),
    p_legs: legs.map((l) => ({ game: l.gameId, market: l.market, side: l.side, odds: l.odds, line: l.line, ...(l.player && { player: l.player }) })),
  }),
};
