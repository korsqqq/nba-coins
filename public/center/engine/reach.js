// Достижимость: за сколько секунд человек доберётся до точки. Одна и та же модель служит планировщику и самому движению,
// поэтому план не обещает того, чего тело не умеет. Разгон по Хиллу: чем быстрее бежишь, тем слабее ускоряешься.
export const ACC = 6.2, BRAKE = 6, LATERAL = 6.5;
const hyp = Math.hypot, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const topSpeed = (H, dribbling) => (8.1 - clamp(H - 1.98, 0, 0.25) * 4) * (dribbling ? 0.93 : 1); // высокие медленнее, с мячом медленнее
export const pushLimit = (v, vm) => Math.max(0.5, ACC * (1 - v / (vm * 1.06))); // доступное ускорение вперёд на скорости v
// время пройти d метров по прямой: скорость на старте v0, желаемая на финише v1, предел vm
export function runTime(d, v0, v1, vm) {
  let t = 0; v0 = Math.min(v0, vm);
  if (v0 < 0) { t += -v0 / BRAKE; d += (v0 * v0) / (2 * BRAKE); v0 = 0; }
  v1 = clamp(v1, 0, vm); if (d <= 0.02) return t + Math.abs(v0 - v1) / BRAKE * 0.5;
  const stop = Math.max(0, v0 * v0 - v1 * v1) / (2 * BRAKE);
  if (stop > d) { const over = stop - d; return t + (v0 - v1) / BRAKE + 2 * Math.sqrt(over / 3); } // проскочил, надо вернуться
  const vi = vm * 1.06, tau = vi / ACC, at = (v) => -tau * Math.log(1 - v / vi), X = (v) => vi * at(v) - tau * v, x0 = X(v0), t0 = at(v0);
  const need = (p) => X(p) - x0 + Math.max(0, p * p - v1 * v1) / (2 * BRAKE);
  let a = v0, b = vm; if (need(vm) <= d) a = vm; else for (let i = 0; i < 14; i++) { const m = (a + b) / 2; if (need(m) <= d) a = m; else b = m; }
  return t + at(a) - t0 + Math.max(0, a - v1) / BRAKE + Math.max(0, d - need(a)) / Math.max(a, 0.6);
}
// тело {x, y, vx, vy, H} → точка {x, y, vx, vy}
export function eta(a, o, { dribbling = false, H = a.p?.H ?? 2 } = {}) {
  const dx = o.x - a.x, dy = o.y - a.y, d = hyp(dx, dy), vm = topSpeed(H, dribbling); if (d < 0.05) return hyp(a.vx, a.vy) / BRAKE;
  const ux = dx / d, uy = dy / d, v0 = a.vx * ux + a.vy * uy, side = Math.abs(a.vy * ux - a.vx * uy), v1 = (o.vx ?? 0) * ux + (o.vy ?? 0) * uy;
  return runTime(d, v0, v1, vm) + (side / LATERAL) * 0.7;
}
