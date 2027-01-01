// Очередь расчётов 3D. Считает фоновый поток, по одной четверти; если пришли данные свежее, старое задание из очереди выбрасывается.
import { unpack } from './engine/segment.js';
export function createEngine({ done, fail }) {
  let worker = null, busy = null, n = 0; const queue = new Map(), stats = { jobs: 0, last: 0, max: 0 };
  function next() { if (busy || !queue.size) return; const [q, job] = queue.entries().next().value; queue.delete(q); busy = { ...job, key: ++n }; worker ??= start(); worker.postMessage({ key: busy.key, raw: job.raw, rosters: job.rosters, q, live: job.live }); }
  function start() { const w = new Worker(new URL('./engine/worker.js', import.meta.url), { type: 'module' }); w.onmessage = ({ data }) => { const j = busy; busy = null; if (!j || data.key !== j.key) return next(); if (data.error) fail(j.q, data.error); else { stats.jobs++; stats.last = Math.round(data.ms); stats.max = Math.max(stats.max, stats.last); done(unpack(data.msg), j); } next(); }; w.onerror = (e) => { const j = busy; busy = null; w.terminate(); worker = null; if (j) fail(j.q, e.message || 'worker'); next(); }; return w; }
  return { ask(q, raw, rosters, live, first = false) { const job = { q, raw, rosters, live }; if (first) { const rest = [...queue].filter(([k]) => k !== q); queue.clear(); queue.set(q, job); for (const [k, v] of rest) queue.set(k, v); } else { queue.delete(q); queue.set(q, job); } next(); }, has: (q) => busy?.q === q || queue.has(q), stats, stop() { worker?.terminate(); worker = null; busy = null; queue.clear(); } };
}
