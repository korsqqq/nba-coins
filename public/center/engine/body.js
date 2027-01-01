// Фигура игрока. Не кубики: тело лепится из гладко слитых объёмов, превращается в сетку и получает веса для скелета.
import * as THREE from '../vendor/three.module.js';
const V = (x, y, z) => new THREE.Vector3(x, y, z), clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const REST_H = 2;
// суставы в позе покоя (рост 2 м, лицом к +Z, правая сторона −X)
const A = 0.6, arm = (s, l) => V(s * (0.2 + Math.sin(A) * l), 1.625 - Math.cos(A) * l, 0);
export const J = { pelvis: V(0, 1.03, 0), belly: V(0, 1.17, 0.005), chest: V(0, 1.36, 0), neck: V(0, 1.69, -0.01), head: V(0, 1.78, 0.01), top: V(0, 2, 0.01), sh: [V(0.2, 1.625, 0), V(-0.2, 1.625, 0)], el: [arm(1, 0.33), arm(-1, 0.33)], wr: [arm(1, 0.62), arm(-1, 0.62)], ha: [arm(1, 0.82), arm(-1, 0.82)], hip: [V(0.098, 1.0, 0), V(-0.098, 1.0, 0)], kn: [V(0.105, 0.545, 0.012), V(-0.105, 0.545, 0.012)], an: [V(0.108, 0.1, -0.02), V(-0.108, 0.1, -0.02)], toe: [V(0.12, 0.05, 0.17), V(-0.12, 0.05, 0.17)] };
// кости: таз, живот, грудь, голова, затем слева и справа: плечо, предплечье, кисть, бедро, голень, стопа
export const BONES = [[J.pelvis, J.belly], [J.belly, J.chest], [J.chest, J.neck], [J.neck, J.top], ...[0, 1].flatMap((s) => [[J.sh[s], J.el[s]], [J.el[s], J.wr[s]], [J.wr[s], J.ha[s]], [J.hip[s], J.kn[s]], [J.kn[s], J.an[s]], [J.an[s], J.toe[s]]])];

const cone = (p, a, b, r1, r2, fx = 1, fz = 1) => { // расстояние до конуса со скруглёнными концами, сечение можно сплющить
  const bx = b.x - a.x, by = b.y - a.y, bz = b.z - a.z, px = p.x - a.x, py = p.y - a.y, pz = p.z - a.z, h = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1);
  return Math.hypot((px - bx * h) / fx, py - by * h, (pz - bz * h) / fz) * Math.min(fx, fz, 1) - (r1 + (r2 - r1) * h);
};
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const mixV = (a, b, u) => a.clone().lerp(b, u);
function field() {
  const torso = [[V(0, 1.02, -0.01), V(0, 1.12, 0), 0.118, 0.115, 1.28, 0.95], [V(0, 1.14, 0.004), V(0, 1.32, 0), 0.112, 0.135, 1.22, 0.92], [V(0, 1.38, 0), V(0, 1.53, -0.005), 0.145, 0.135, 1.3, 0.92], [V(0.06, 1.47, 0.045), V(-0.06, 1.47, 0.045), 0.095, 0.095, 1, 1], [V(0.16, 1.61, -0.008), V(-0.16, 1.61, -0.008), 0.062, 0.062, 1, 1], [V(0, 1.6, -0.02), V(0, 1.68, -0.015), 0.088, 0.064, 1, 1]];
  const arms = [0, 1].map((s) => { const k = s ? -1 : 1, el = J.el[s], wr = J.wr[s], ha = J.ha[s]; return [[J.sh[s], mixV(J.sh[s], el, 0.3), 0.066, 0.06], [mixV(J.sh[s], el, 0.3), el, 0.056, 0.041], [el, mixV(el, wr, 0.3), 0.041, 0.045], [mixV(el, wr, 0.3), wr, 0.045, 0.027], [mixV(wr, ha, 0.12), mixV(wr, ha, 0.5), 0.032, 0.036, 1, 0.7], [mixV(wr, ha, 0.5), ha, 0.034, 0.02, 1, 0.62], [mixV(wr, ha, 0.2).add(V(0, 0, 0.022)), mixV(wr, ha, 0.62).add(V(-0.012 * k, 0, 0.052)), 0.016, 0.013]]; });
  const legs = [0, 1].map((s) => { const k = s ? -1 : 1; return [[J.hip[s], mixV(J.hip[s], J.kn[s], 0.55), 0.093, 0.076], [mixV(J.hip[s], J.kn[s], 0.5), J.kn[s], 0.077, 0.053], [J.kn[s], V(0.108 * k, 0.4, -0.022), 0.052, 0.06], [V(0.108 * k, 0.4, -0.022), J.an[s], 0.06, 0.034]]; });
  const shoes = [0, 1].map((s) => { const k = s ? -1 : 1; return [[V(0.108 * k, 0.06, -0.05), V(0.108 * k, 0.1, -0.03), 0.052, 0.046], [V(0.108 * k, 0.052, -0.045), V(0.122 * k, 0.046, 0.15), 0.05, 0.043, 1.08, 1]]; });
  const shorts = [0, 1].map((s) => [J.hip[s].clone().add(V(0, 0.05, -0.005)), V(s ? -0.118 : 0.118, 0.635, 0), 0.122, 0.118, 1.02, 1]);
  const d = (p, l, k) => l.reduce((m, q) => smin(m, cone(p, ...q), k), 9);
  return (p) => {
    const t = d(p, torso, 0.07), s = p.x > 0 ? 0 : 1, a = d(p, arms[s], 0.028), lg = Math.max(-1, d(p, legs[s], 0.04)), sh = Math.max(d(p, shoes[s], 0.03), 0.008 - p.y);
    const q = V(p.x / 0.82, p.y, p.z); let hd = Math.hypot(q.x, (p.y - 1.868) / 1.17, (p.z - 0.005) / 1.06) - 0.11; hd = smin(hd, cone(p, V(0, 1.81, 0.045), V(0, 1.84, 0.06), 0.046, 0.05, 1.05, 1), 0.06); // череп и челюсть
    hd = smin(hd, cone(p, V(0, 1.862, 0.108), V(0, 1.888, 0.1), 0.012, 0.008), 0.02); hd = Math.min(hd, cone(p, V(Math.sign(p.x || 1) * 0.088, 1.85, 0), V(Math.sign(p.x || 1) * 0.092, 1.885, -0.008), 0.012, 0.016, 0.6, 1)); // нос, уши
    const nk = cone(p, V(0, 1.64, -0.02), V(0, 1.8, 0.0), 0.06, 0.053), st = Math.max(cone(p, ...shorts[s]), 0.63 - p.y), body = smin(t, cone(p, V(0, 1.02, 0), V(0, 1.1, 0), 0.112, 0.112, 1.34, 1), 0.05);
    const cloth = smin(body, st, 0.045), head = smin(hd, nk, 0.035);
    let r = smin(cloth, a, 0.035); r = smin(r, head, 0.03); r = Math.min(r, smin(lg, sh, 0.012));
    return { d: r, arm: a - cloth, head: head - cloth };
  };
}
// «surface nets»: гладкая сетка по знаку поля
function mesh(f, lo, hi, h) {
  const n = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / h) + 1), [X, Y, Z] = n, val = new Float32Array(X * Y * Z), id = (i, j, k) => i + X * (j + Y * k), p = V();
  for (let k = 0; k < Z; k++) for (let j = 0; j < Y; j++) for (let i = 0; i < X; i++) { p.set(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h); val[id(i, j, k)] = f(p).d; }
  const vid = new Int32Array(X * Y * Z).fill(-1), pos = [], idx = [], C = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]], E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < Z - 1; k++) for (let j = 0; j < Y - 1; j++) for (let i = 0; i < X - 1; i++) {
    const v = C.map((c) => val[id(i + c[0], j + c[1], k + c[2])]), m = v.filter((q) => q < 0).length; if (!m || m === 8) continue;
    let x = 0, y = 0, z = 0, c = 0; for (const [a, b] of E) if (v[a] < 0 !== v[b] < 0) { const u = v[a] / (v[a] - v[b]); x += C[a][0] + (C[b][0] - C[a][0]) * u; y += C[a][1] + (C[b][1] - C[a][1]) * u; z += C[a][2] + (C[b][2] - C[a][2]) * u; c++; }
    vid[id(i, j, k)] = pos.length / 3; pos.push(lo[0] + (i + x / c) * h, lo[1] + (j + y / c) * h, lo[2] + (k + z / c) * h);
  }
  const quad = (a, b, c, d, s) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; s ? idx.push(a, b, c, a, c, d) : idx.push(a, c, b, a, d, c); };
  for (let k = 1; k < Z - 1; k++) for (let j = 1; j < Y - 1; j++) for (let i = 1; i < X - 1; i++) {
    const a = val[id(i, j, k)] < 0;
    if (a !== val[id(i + 1, j, k)] < 0) quad(vid[id(i, j - 1, k - 1)], vid[id(i, j, k - 1)], vid[id(i, j, k)], vid[id(i, j - 1, k)], a);
    if (a !== val[id(i, j + 1, k)] < 0) quad(vid[id(i - 1, j, k - 1)], vid[id(i - 1, j, k)], vid[id(i, j, k)], vid[id(i, j, k - 1)], a);
    if (a !== val[id(i, j, k + 1)] < 0) quad(vid[id(i - 1, j - 1, k)], vid[id(i, j - 1, k)], vid[id(i, j, k)], vid[id(i - 1, j, k)], a);
  }
  return { pos: new Float32Array(pos), idx };
}
export function bodyGeometry(h = 0.0145) {
  const f = field(), { pos, idx } = mesh(f, [-0.78, -0.02, -0.24], [0.78, 2.04, 0.3], h), n = pos.length / 3, g = new THREE.BufferGeometry(), nor = new Float32Array(n * 3), reg = new Float32Array(n * 2), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), p = V(), q = V(), e = 0.006;
  for (let i = 0; i < n; i++) {
    p.fromArray(pos, i * 3); const c = f(p); reg[i * 2] = c.arm; reg[i * 2 + 1] = c.head;
    q.set(f(V(p.x + e, p.y, p.z)).d - f(V(p.x - e, p.y, p.z)).d, f(V(p.x, p.y + e, p.z)).d - f(V(p.x, p.y - e, p.z)).d, f(V(p.x, p.y, p.z + e)).d - f(V(p.x, p.y, p.z - e)).d).normalize().toArray(nor, i * 3);
    const arm = c.arm < 0.0 && p.y > 0.75 && Math.abs(p.x) > 0.17, side = p.x > 0 ? 0 : 1, w = BONES.map(([a, b], k) => {
      if (k >= 4) { const s = k >= 10 ? 1 : 0, l = (k - 4) % 6; if (s !== side) return 0; if (l < 3 && !arm && (l > 0 || p.y < 1.1)) return 0; if (l >= 3 && (arm || p.y > 1.12)) return 0; if (l === 0 && Math.abs(p.x) < 0.13) return 0; } else { if (arm && (k < 2 || k === 3)) return 0; if (k === 3 && p.y < 1.66) return 0; if (k < 3 && p.y < 0.8) return 0; }
      const r = Math.max(0.008, cone(p, a, b, 0, 0) - (k < 3 ? 0.05 : k >= 4 && (k - 4) % 6 === 3 ? 0.02 : 0)); return (k >= 4 && (k - 4) % 6 === 0 && !arm ? clamp((p.y - 1.5) / 0.12, 0, 1) : 1) / r ** 5;
    }), top = w.map((v, k) => [v, k]).sort((a, b) => b[0] - a[0]).slice(0, 4), sum = top.reduce((a, b) => a + b[0], 0);
    top.forEach(([v, k], j) => { si[i * 4 + j] = k; sw[i * 4 + j] = v / sum; });
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('region', new THREE.BufferAttribute(reg, 2)); g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); g.setIndex(idx); return g;
}
function numberMap(num, ink, edge) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256; const x = c.getContext('2d'); x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '900 190px "Arial Narrow", Arial, sans-serif'; x.lineJoin = 'round';
  x.lineWidth = 22; x.strokeStyle = edge; x.strokeText(num, 128, 138); x.fillStyle = ink; x.fillText(num, 128, 138); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
export const SKIN = '#9a6a4c';
export function bodyMaterial(num, kit) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0 }), C = (c) => ({ value: new THREE.Color(c) });
  const u = { uKit: C(kit.main), uTrim: C(kit.trim), uSkin: C(SKIN), uShoe: C(kit.shoe), uNum: { value: numberMap(num, kit.ink, kit.edge) }, uGlow: { value: 0 }, uGlowC: C('#ff8a2b') }; m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 region; varying vec3 vR; varying vec2 vG;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvR = position; vG = region;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vR; varying vec2 vG; uniform vec3 uKit, uTrim, uSkin, uShoe, uGlowC; uniform sampler2D uNum; uniform float uGlow; float cloth;')
      .replace('#include <color_fragment>', `
        vec3 c = uSkin; cloth = 0.; float ax = abs(vR.x), e = .0035;
        float top = smoothstep(-e, e, vG.x + .012) * smoothstep(-e, e, vG.y - .004) * step(.62, vR.y);
        float neck = length(vec2(vR.x, (vR.y - 1.69) * .8)) - (vR.z > 0. ? .108 : .086); top *= smoothstep(-e, e, neck);
        if (vR.y > .62 && ax < .36) { c = mix(uSkin, uKit, top); cloth = top;
          float rimT = (1. - smoothstep(.0, .016, neck)) + (1. - smoothstep(.0, .02, vG.x)) * step(1.2, vR.y); c = mix(c, uTrim, clamp(rimT, 0., 1.) * top);
          float side = smoothstep(.02, .012, abs(vR.z + .005)) * step(.1, ax); c = mix(c, uTrim, side * top); float belt = smoothstep(.016, .012, abs(vR.y - 1.085)); c = mix(c, uTrim, belt * top); float hem = smoothstep(.655, .65, vR.y); c = mix(c, uTrim, hem * top);
          vec2 q = vR.z > 0. ? vec2(vR.x / .25 + .5, (vR.y - 1.24) / .25) : vec2(-vR.x / .31 + .5, (vR.y - 1.22) / .31); if (q.x > 0. && q.x < 1. && q.y > 0. && q.y < 1. && abs(vR.z) > .035) { vec4 n = texture2D(uNum, q); c = mix(c, n.rgb / max(n.a, .01), n.a * top); } }
        else if (vR.y < .125 && vG.x > -.5) { c = vR.y < .03 ? vec3(.93) : mix(uShoe, uTrim, smoothstep(.008, .0, abs(vR.y - .075 - vR.z * .12)) ); cloth = 1.; }
        else if (vR.y < .25 && ax < .3) { c = vec3(.9); cloth = 1.; }
        float hair = smoothstep(.0, .012, vR.y - 1.912 - max(vR.z, 0.) * .2 + max(-vR.z, 0.) * .75 + smoothstep(.07, .1, ax) * .012); if (vR.y > 1.78) { c = mix(c, vec3(.035, .028, .025), hair); cloth = max(cloth, hair); float eye = smoothstep(.011, .008, length(vec2(ax - .034, (vR.y - 1.893) * 1.7))) * step(.06, vR.z), brow = smoothstep(.005, .003, abs(vR.y - 1.912 + ax * .1)) * step(.016, ax) * step(ax, .052) * step(.06, vR.z), lip = smoothstep(.006, .003, abs(vR.y - 1.826)) * step(ax, .024) * step(.05, vR.z); c = mix(c, vec3(.05, .035, .03), max(eye, brow * .8)); c = mix(c, uSkin * .55, lip); }
        diffuseColor.rgb = c;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(.48, .82, cloth);')
      .replace('#include <emissivemap_fragment>', 'float fr = pow(1. - clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0., 1.), 2.6); totalEmissiveRadiance += uGlowC * uGlow * fr * 1.6 + c * fr * .1;');
  };
  m.customProgramCacheKey = () => 'player'; return m;
}
export function makeBody(geo, num, kit) {
  const bones = BONES.map(() => { const b = new THREE.Bone(); b.matrixAutoUpdate = b.matrixWorldAutoUpdate = false; return b; }), m = new THREE.SkinnedMesh(geo, bodyMaterial(num, kit));
  m.bind(new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4())), new THREE.Matrix4()); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; return { mesh: m, bones };
}
