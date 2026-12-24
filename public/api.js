// Единственное место, где сайт общается с Supabase.
import cfg from './config.js';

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
  } catch { throw fail('Нет связи с сервером', 0); }
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401) token.set(null);
    throw fail(res.status < 500 && json?.message ? json.message : 'Ошибка сервера, попробуй ещё раз', res.status);
  }
  return json;
}
async function enter(fn, args) {
  const r = await rpc(fn, args);
  if (r.error) throw fail(r.error, 400);
  token.set(r.token);
}

export const api = {
  signedIn: () => Boolean(token.get()),
  register: (d) => enter('nba_register', { p_name: d.name, p_password: d.password, p_invite: d.invite }),
  login: (d) => enter('nba_login', { p_name: d.name, p_password: d.password }),
  logout: async () => { const t = token.get(); token.set(null); if (t) await rpc('nba_logout', { p_token: t }); },
  state: () => rpc('nba_state', { p_token: token.get() }),
  topup: (code) => rpc('nba_topup', { p_token: token.get(), p_code: code }),
  bet: (d) => rpc('nba_place_bet', {
    p_token: token.get(), p_key: d.key, p_game: d.gameId, p_market: d.market, p_side: d.side, p_odds: d.odds, p_line: d.line, p_stake: d.stake,
  }),
};
