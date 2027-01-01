// Фоновый поток: расчёт движения не мешает показу. Одно задание за раз, лишние ждут в arena3d.js
import { makeSegment, pack } from './segment.js';
onmessage = ({ data: { key, raw, rosters, q, live } }) => {
  const t = performance.now();
  try { const s = makeSegment(raw, rosters, q, live); if (!s) return postMessage({ key, error: 'empty' }); const [msg, move] = pack(s); postMessage({ key, msg, ms: performance.now() - t }, move); }
  catch (e) { postMessage({ key, error: String(e?.message ?? e) }); }
};
