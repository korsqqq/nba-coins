/* Локальная проверка Match Center без входа и без настоящего матча: node tools/live-demo.mjs [папка с матчами] [порт]
   http://localhost:3140/?game=ID                 законченный матч
   http://localhost:3140/?game=ID&from=720        Live: сервер отдаёт только события, случившиеся к этому моменту (секунда матча), дальше идёт время
   &rate=2 быстрее, &skip=170 сразу на 170 секунд позже, &off=60-90 связь пропадает на 60–90-й секунде, &real=1 настоящий ESPN вместо записей, &fix=40 на 40-й секунде ESPN «исправляет» событие. В public этого нет. */
import http from 'node:http'; import { gunzipSync } from 'node:zlib'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { liveView } from './live-view.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), pub = path.join(here, '..', 'public'), data = process.argv[2] ?? path.join(here, '..', '..', 'nba-sim-lab', 'data', 'games'), port = Number(process.argv[3] ?? 3140), TYPE = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', json: 'application/json' }, runs = new Map(), log = []; let real = false;
const read = (id, n) => { const f = path.join(data, id, n); return JSON.parse(fs.existsSync(`${f}.gz`) ? gunzipSync(fs.readFileSync(`${f}.gz`)) : fs.readFileSync(f)); };
const game = (id) => read(id, 'raw.json');
const send = (res, body, type = 'json', code = 200) => { res.writeHead(code, { 'content-type': `${TYPE[type] ?? type}; charset=utf-8`, 'cache-control': 'no-store' }); res.end(body); };
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), p = decodeURIComponent(u.pathname);
  try {
    if (p === '/save' && req.method === 'POST' && process.env.SAVE && /^[\w.-]+$/.test(u.searchParams.get('name') ?? '')) { const c = []; req.on('data', (b) => c.push(b)).on('end', () => { fs.writeFileSync(path.join(process.env.SAVE, u.searchParams.get('name')), Buffer.concat(c)); send(res, 'ok'); }); return; }
    if (p === '/videos') return send(res, JSON.stringify((process.env.VIDEOS ? JSON.parse(fs.readFileSync(process.env.VIDEOS)) : {})[u.searchParams.get('game')] ?? []));
    if (p === '/log') return send(res, JSON.stringify(log));
    if (p.startsWith('/espn/')) {
      log.push([Date.now(), p.split('/').at(-1), u.searchParams.get('event')]); const team = p.match(/teams\/(\d+)\/roster/)?.[1];
      if (team) { for (const id of fs.readdirSync(data)) { const raw = game(id), i = raw.header.competitions[0].competitors.sort((a) => (a.homeAway === 'home' ? -1 : 1)).findIndex((c) => String(c.team.id) === team); if (i < 0) continue; const r = read(id, 'rosters.json')[i]; return send(res, JSON.stringify({ athletes: r.athletes.map((a) => ({ displayName: '', ...a })) })); } return send(res, '{"athletes":[]}'); }
      const id = u.searchParams.get('event'), run = runs.get(id), raw = game(id); if (!run) return send(res, JSON.stringify(raw)); const s = ((Date.now() - run.t0) / 1000) * run.rate; if (run.off && s >= run.off[0] && s < run.off[1]) return send(res, '{}', 'json', 503);
      return send(res, JSON.stringify(liveView(raw, { from: run.from, seconds: s, now: Date.now(), rate: run.rate, fix: run.fix && s > run.fix })));
    }
    if (p === '/') { real = u.searchParams.has('real'); const id = u.searchParams.get('game') ?? '401910210', q = u.searchParams; if (q.has('from')) runs.set(id, { t0: Date.now() - Number(q.get('skip') ?? 0) * 1000 / Number(q.get('rate') ?? 1), from: Number(q.get('from')), rate: Number(q.get('rate') ?? 1), off: q.get('off')?.split('-').map(Number), fix: Number(q.get('fix') ?? 0) }); else runs.delete(id);
      return send(res, fs.readFileSync(path.join(pub, 'index.html'), 'utf8').replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, (t) => t.replace('connect-src', "connect-src 'self'")).replace('src="app.js"', 'src="/demo.js"'), 'html'); }
    if (p === '/demo.js') return send(res, `import { openMatch } from './views/match.js'; const q = new URLSearchParams(location.search), open = (id) => openMatch(id, { picks: () => [], bar: () => '', props: async () => null, videos: (g) => fetch('/videos?game=' + g).then((r) => r.json()), choose() {}, swap() {}, keep() {}, open() {} }); window.openMatch = open; open(q.get('game') ?? '401910210'); document.querySelector('#match').addEventListener('close', () => { document.querySelector('#app').innerHTML = '<p class="empty"><button class="primary">Match</button></p>'; document.querySelector('#app button').onclick = () => open(q.get('game') ?? '401910210'); });`, 'js');
    const f = path.join(pub, p); if (!f.startsWith(pub) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(res, 'not found', 'text/plain', 404); let b = fs.readFileSync(f); if (p === '/nba.js' && !real) b = b.toString().replace("'https://site.api.espn.com/apis/'", "'/espn/'"); return send(res, b, path.extname(f).slice(1));
  } catch (e) { send(res, String(e), 'text/plain', 500); }
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
