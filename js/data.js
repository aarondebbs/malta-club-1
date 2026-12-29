// Loads the real map (terrain, buildings, roads, places) and answers questions about it.
export const TS = 250;                       // world tile size in metres
export const M = {};                         // decoded map
export const STRIP = [14.511914, 35.812297, 14.506372, 35.812032];
const F = ['terrain', 'buildings', 'roads', 'extras'];
const SIZES = { terrain: 3.74e6, buildings: 1.9e6, roads: 1.68e6, extras: .65e6, places: 1.27e6 };

async function bytes(url, on) {
  const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status);
  const rd = r.body.getReader(), parts = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; on(n); }
  return new Blob(parts);
}
async function unpack(blob) {
  const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  const buf = head[0] === 0x1f && head[1] === 0x8b
    ? await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : await blob.arrayBuffer();
  const jl = new DataView(buf).getUint32(0, true), hd = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, jl)));
  const T = { int16: Int16Array, uint16: Uint16Array, uint8: Uint8Array, int32: Int32Array, uint32: Uint32Array }, o = {};
  for (const k in hd) o[k] = new T[hd[k][0]](buf, 4 + jl + hd[k][1], hd[k][2]);
  return o;
}
export async function load(progress) {
  const got = {}, total = Object.values(SIZES).reduce((a, b) => a + b);
  const on = k => n => { got[k] = Math.min(n, SIZES[k]); progress(Object.values(got).reduce((a, b) => a + b, 0) / total); };
  const [t, b, r, x, p] = await Promise.all([...F.map(k => bytes(`data/${k}.bin`, on(k)).then(unpack)), bytes('data/places.json', on('places')).then(v => v.text()).then(JSON.parse)]);
  Object.assign(M, p, { cls: t.cls, sdf: t.sdf });
  M.strip = [...ll(STRIP[0], STRIP[1]), ...ll(STRIP[2], STRIP[3])];
  // terrain rows are stored as deltas in 2 cm steps
  const H = M.H = new Float32Array(M.nx * M.nz);
  for (let j = 0, i = 0; j < M.nz; j++) { let v = 0; for (let k = 0; k < M.nx; k++, i++) { v = (v + (t.hl[i] | t.hh[i] << 8)) << 16 >> 16; H[i] = v / 50; } }
  M.tx = M.nx * M.cs / TS; M.tz = M.nz * M.cs / TS;
  // buildings
  const N = b.n.length, off = new Uint32Array(N + 1); for (let i = 0; i < N; i++) off[i + 1] = off[i] + b.n[i];
  M.b = { N, a: b.a, off, d: b.d, h: b.h, k: b.k, wf: b.wf, base: new Float32Array(N), tiles: bucket(N, i => tileOf(b.a[i * 2], b.a[i * 2 + 1])) };
  for (let i = 0; i < N; i++) {              // sit each building on its lowest corner
    let lo = 1e9; for (let q = off[i]; q < off[i + 1]; q++) lo = Math.min(lo, height(b.a[i * 2] + b.d[q * 2] / 20, b.a[i * 2 + 1] + b.d[q * 2 + 1] / 20));
    let hi = height(b.a[i * 2], b.a[i * 2 + 1]); M.b.base[i] = Math.max(lo, hi - 5, .4);
  }
  // roads
  const E = r.a.length, eo = new Uint32Array(E + 1); for (let i = 0; i < E; i++) eo[i + 1] = eo[i] + r.gn[i];
  const pts = new Float32Array(r.gd.length); for (let i = 0; i < E; i++) for (let q = eo[i]; q < eo[i + 1]; q++) { pts[q * 2] = r.ga[i * 2] + r.gd[q * 2] / 16; pts[q * 2 + 1] = r.ga[i * 2 + 1] + r.gd[q * 2 + 1] / 16; }
  const len = new Float32Array(E); for (let i = 0; i < E; i++) for (let q = eo[i]; q < eo[i + 1] - 1; q++) len[i] += Math.hypot(pts[q * 2 + 2] - pts[q * 2], pts[q * 2 + 3] - pts[q * 2 + 1]);
  const R = M.r = { E, V: r.nx.length, x: Float32Array.from(r.nx, v => v / 10), z: Float32Array.from(r.nz, v => v / 10), a: r.a, b: r.b, cls: r.cls, hw: Float32Array.from(r.hw, v => v / 20), ow: r.ow, nm: r.nm, fl: r.fl, sp: r.sp, off: eo, pts, len, el: Float32Array.from(r.el, v => v / 20), cv: r.cv, up: new Uint8Array(E), dn: new Uint8Array(E) };
  // Roads off the ground: flyover decks above it, tunnels and their ramps below it. Each piece: [ax,az,bx,bz,ya,yb,halfwidth,edge,below,covered,polygon]
  M.deck = new Map(); M.cutN = new Map(); const reg = (s, w) => { for (let i = Math.floor((Math.min(s[0], s[2]) - w) / 20); i <= Math.floor((Math.max(s[0], s[2]) + w) / 20); i++) for (let j = Math.floor((Math.min(s[1], s[3]) - w) / 20); j <= Math.floor((Math.max(s[1], s[3]) + w) / 20); j++) { const k = i * 65536 + j, l = M.deck.get(k); l ? l.push(s) : M.deck.set(k, [s]); } };
  for (let e = 0; e < E; e++) { let m = 0, lo = 0; for (let q = eo[e]; q < eo[e + 1]; q++) { m = Math.max(m, R.el[q]); lo = Math.min(lo, R.el[q]); } const dn = lo < -.04 && r.cls[e] >= 2; if (m <= .35 && !dn) continue; R.up[e] = 1; R.dn[e] = dn ? 1 : 0; if (r.cls[e] < 2) continue; const w = R.hw[e] + .55;
    for (let q = eo[e]; q < eo[e + 1] - 1; q++) { const s = [pts[q * 2], pts[q * 2 + 1], pts[q * 2 + 2], pts[q * 2 + 3], height(pts[q * 2], pts[q * 2 + 1]) + R.el[q], height(pts[q * 2 + 2], pts[q * 2 + 3]) + R.el[q + 1], w, e, 0, 0, null]; if (dn && Math.min(R.el[q], R.el[q + 1]) < -.04) { const na = miter(q, eo[e], eo[e + 1]), nb = miter(q + 1, eo[e], eo[e + 1]); s[8] = 1; s[9] = R.cv[q]; s[10] = [[s[0] + na[0] * w, s[1] + na[1] * w], [s[2] + nb[0] * w, s[3] + nb[1] * w], [s[2] - nb[0] * w, s[3] - nb[1] * w], [s[0] - na[0] * w, s[1] - na[1] * w]]; } reg(s, w + 1); }
    if (dn) for (const [n, q, c] of [[R.a[e], eo[e], eo[e]], [R.b[e], eo[e + 1] - 1, eo[e + 1] - 2]]) if (R.el[q] < -.04) { const o = M.cutN.get(n); if (!o) M.cutN.set(n, { x: pts[q * 2], z: pts[q * 2 + 1], y: height(pts[q * 2], pts[q * 2 + 1]) + R.el[q], w: R.hw[e], cv: R.cv[c], e }); else { o.w = Math.min(o.w, R.hw[e]); o.cv &= R.cv[c]; } } }
  for (const o of M.cutN.values()) { const p = []; for (let i = 0; i < 10; i++) p.push([o.x + Math.cos(i * .6283) * o.w, o.z + Math.sin(i * .6283) * o.w]); reg([o.x, o.z, o.x, o.z, o.y, o.y, o.w, o.e, 1, o.cv, p], o.w + 1); }
  const deg = new Uint32Array(R.V + 1); R.deg = new Uint8Array(R.V);
  for (let i = 0; i < E; i++) { deg[r.a[i] + 1]++; deg[r.b[i] + 1]++; if (r.cls[i] >= 2) { R.deg[r.a[i]]++; R.deg[r.b[i]]++; } }
  for (let i = 0; i < R.V; i++) deg[i + 1] += deg[i];
  const fill = deg.slice(); R.nOff = deg; R.nE = new Uint32Array(E * 2);
  for (let i = 0; i < E; i++) { R.nE[fill[r.a[i]]++] = i; R.nE[fill[r.b[i]]++] = i; }
  R.tiles = Array.from({ length: M.tx * M.tz }, () => []);
  for (let i = 0; i < E; i++) { const s = new Set(); for (let q = eo[i]; q < eo[i + 1] - 1; q++) { const x0 = pts[q * 2], z0 = pts[q * 2 + 1], x1 = pts[q * 2 + 2], z1 = pts[q * 2 + 3], n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 60) || 1; for (let k = 0; k <= n; k++) s.add(tileOf(x0 + (x1 - x0) * k / n, z0 + (z1 - z0) * k / n)); } for (const t of s) if (t >= 0) R.tiles[t].push(i); }
  // walls, painted ground areas, props
  const line = (a, n, d, u) => { const o = []; let q = 0; for (let i = 0; i < n.length; i++) { const P = new Float32Array(n[i] * 2); for (let k = 0; k < n[i]; k++, q++) { P[k * 2] = a[i * 2] + d[q * 2] / u; P[k * 2 + 1] = a[i * 2 + 1] + d[q * 2 + 1] / u; } o.push(P); } return o; };
  M.walls = line(x.wa, x.wn, x.wd, 16); M.wk = x.wk; M.wallTiles = bucket(M.walls.length, i => tileOf(x.wa[i * 2], x.wa[i * 2 + 1]));
  M.areas = line(x.ra, x.rn, x.rd, 8); M.rk = x.rk; M.areaTiles = bucket(M.areas.length, i => tileOf(x.ra[i * 2], x.ra[i * 2 + 1]));
  M.pc = x.pc; M.pxz = Float32Array.from(x.pxz, v => v / 8); M.pTiles = bucket(x.pc.length, i => tileOf(M.pxz[i * 2], M.pxz[i * 2 + 1]));
  M.poiTiles = bucket(M.poi.length, i => tileOf(M.poi[i][2], M.poi[i][3]));
}
export const tileOf = (x, z) => { const i = Math.floor((x - M.x0) / TS), j = Math.floor((z - M.z0) / TS); return i < 0 || j < 0 || i >= M.tx || j >= M.tz ? -1 : j * M.tx + i; };
function bucket(n, f) { const o = Array.from({ length: M.tx * M.tz }, () => []); for (let i = 0; i < n; i++) { const t = f(i); if (t >= 0) o[t].push(i); } return o; }

/** Height of the ground mesh: same triangles as the rendered terrain, so wheels touch what you see. */
export function height(x, z) {
  const u = (x - M.x0) / M.cs - .5, v = (z - M.z0) / M.cs - .5; let i = Math.floor(u), j = Math.floor(v);
  if (i < 0 || j < 0 || i >= M.nx - 1 || j >= M.nz - 1) return -14;
  const f = u - i, g = v - j, k = j * M.nx + i, H = M.H, a = H[k], b = H[k + 1], c = H[k + M.nx], d = H[k + M.nx + 1];
  return f + g < 1 ? a + (b - a) * f + (c - a) * g : d + (c - d) * (1 - f) + (b - d) * (1 - g);
}
export function miter(q, a, b) { const P = M.r.pts; let x = 0, z = 0, lx = 0, lz = 0; for (const [i, j] of [[q - 1, q], [q, q + 1]]) if (i >= a && j < b) { const dx = P[j * 2] - P[i * 2], dz = P[j * 2 + 1] - P[i * 2 + 1], l = Math.hypot(dx, dz) || 1; lx = -dz / l; lz = dx / l; x += lx; z += lz; } const l = Math.hypot(x, z) || 1; x /= l; z /= l; const k = Math.min(1.6, 1 / Math.max(.4, x * lx + z * lz)); return [x * k, z * k]; }
const pieceAt = (s, x, z) => { const dx = s[2] - s[0], dz = s[3] - s[1], L = dx * dx + dz * dz || 1e-6, t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (z - s[1]) * dz) / L)); return [s[4] + (s[5] - s[4]) * t, (s[0] + dx * t - x) ** 2 + (s[1] + dz * t - z) ** 2]; };
/** What a wheel at height y stands on: the ground, a flyover deck it is on or above, or a road dug below the ground. */
export function surf(x, z, y) {
  const g = height(x, z), l = M.deck.get(Math.floor(x / 20) * 65536 + Math.floor(z / 20)); if (!l) return g; let b = g, low = null, near = 1e9;
  for (const s of l) if (s[8]) { const [Y, d] = pieceAt(s, x, z); if (d > s[6] * s[6] || s[9] && (y > Y + 4.6 || y > g - .9)) continue; if (low === null || (Y > low && Y <= y + 1.2) || (low > y + 1.2 && Y < low)) low = Y; }
  if (low !== null) b = low;
  for (const s of l) { if (s[8]) continue; const [Y, d] = pieceAt(s, x, z); if (Y <= b || Y > y + 1.2) continue; if (d <= s[6] * s[6]) b = Y; }
  return b;
}
/** In a dug road? 0 no, 1 open ramp, 2 under a roof. With no height given, asks only whether the ground is cut away here. */
export function dug(x, z, y) { let r = 0; for (const s of M.deck.get(Math.floor(x / 20) * 65536 + Math.floor(z / 20)) || []) { if (!s[8] || (y === undefined && s[9])) continue; const [Y, d] = pieceAt(s, x, z); if (d > (s[6] + (y === undefined ? .3 : 0)) ** 2 || y !== undefined && Math.abs(y - Y) > 4.6) continue; r = Math.max(r, s[9] ? 2 : 1); } return r; }
/** Ground polygons removed over a tile, and the walls round them: [ax,az,bx,bz,yFloorA,yFloorB,kind,nx,nz], kind 0 open cutting, 1 under a roof, 2 the face over a tunnel mouth. */
const cutCache = new Map();
export function cuts3(t) { let o = cutCache.get(t); if (o) return o; o = { open: [], roof: [], walls: [] }; cutCache.set(t, o); const X0 = M.x0 + t % M.tx * TS, Z0 = M.z0 + Math.floor(t / M.tx) * TS, seen = new Set();
  for (let i = Math.floor((X0 - 10) / 20); i <= Math.floor((X0 + TS + 10) / 20); i++) for (let j = Math.floor((Z0 - 10) / 20); j <= Math.floor((Z0 + TS + 10) / 20); j++) for (const s of M.deck.get(i * 65536 + j) || []) if (s[8] && !seen.has(s)) { seen.add(s); (s[9] ? o.roof : o.open).push(s); }
  const inside = (s, a, b, eps) => { // part of segment a-b inside convex piece s
    const P = s[10]; let t0 = 0, t1 = 1, A = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; A += p[0] * q[1] - q[0] * p[1]; } const sg = A > 0 ? 1 : -1;
    for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], ex = q[0] - p[0], ez = q[1] - p[1], l = Math.hypot(ex, ez); if (l < 1e-4) continue; const f = v => sg * (ex * (v[1] - p[1]) - ez * (v[0] - p[0])) / l + eps, u = f(a), w = f(b); if (u < 0 && w < 0) return null; if (u < 0) t0 = Math.max(t0, u / (u - w)); else if (w < 0) t1 = Math.min(t1, u / (u - w)); if (t0 >= t1) return null; } return [t0, t1]; };
  for (const s of seen) { const P = s[10], cx = P.reduce((v, p) => v + p[0], 0) / P.length, cz = P.reduce((v, p) => v + p[1], 0) / P.length; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < .02) continue; const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2; if (tileOf(mx, mz) !== t) continue; let nx = (b[1] - a[1]) / l, nz = -(b[0] - a[0]) / l; if (nx * (cx - mx) + nz * (cz - mz) < 0) { nx = -nx; nz = -nz; } const ya = pieceAt(s, ...a)[0], yb = pieceAt(s, ...b)[0], N = []; for (let u = Math.floor(Math.min(a[0], b[0]) / 20); u <= Math.floor(Math.max(a[0], b[0]) / 20); u++) for (let v = Math.floor(Math.min(a[1], b[1]) / 20); v <= Math.floor(Math.max(a[1], b[1]) / 20); v++) for (const q of M.deck.get(u * 65536 + v) || []) if (q[8] && q !== s && !N.includes(q) && Math.abs(pieceAt(q, mx, mz)[0] - (ya + yb) / 2) < 2.4) N.push(q);
    const left = (list) => { let R_ = [[0, 1]]; for (const q of list) { const h = inside(q, a, b, .03); if (!h) continue; const o2 = []; for (const [u, v] of R_) { if (h[1] <= u || h[0] >= v) { o2.push([u, v]); continue; } if (h[0] - u > .004) o2.push([u, h[0]]); if (v - h[1] > .004) o2.push([h[1], v]); } R_ = o2; } return R_; }, put = (R_, k) => { for (let [u, v] of R_) { if ((v - u) * l < .008) continue; const w_ = .06 / l, L2 = (p, q, f) => p + (q - p) * f; u -= w_; v += w_; o.walls.push([L2(a[0], b[0], u), L2(a[1], b[1], u), L2(a[0], b[0], v), L2(a[1], b[1], v), L2(ya, yb, u), L2(ya, yb, v), k, nx, nz]); } };
    const all = left(N); put(all, s[9] ? 1 : 0); if (!s[9]) { const op = left(N.filter(q => !q[9])), only = []; for (let [u, v] of op) { for (const [c, d_] of all) { if (d_ <= u || c >= v) continue; if (c - u > .004) only.push([u, c]); u = Math.max(u, d_); } if (v - u > .004) only.push([u, v]); } put(only, 2); } } }
  return o; }
/** Height of a road's own surface at distance s along it. */
export function roadY(e, s) { const R = M.r; for (let q = R.off[e]; q < R.off[e + 1] - 1; q++) { const a = q * 2, x = R.pts[a], z = R.pts[a + 1], l = Math.hypot(R.pts[a + 2] - x, R.pts[a + 3] - z) || 1e-6; if (s <= l || q === R.off[e + 1] - 2) { const t = Math.max(0, Math.min(1, s / l)); if (!R.up[e]) return height(x + (R.pts[a + 2] - x) * t, z + (R.pts[a + 3] - z) * t); return (height(x, z) + R.el[q]) * (1 - t) + (height(R.pts[a + 2], R.pts[a + 3]) + R.el[q + 1]) * t; } s -= l; } return 0; }
/** Edges of raised roads: [ax,az,bx,bz,ya,yb,bridge]. Open where another road joins at the same level. */
const railCache = new Map();
export function rails(e) { let o = railCache.get(e); if (o) return o; o = []; const R = M.r, w = R.hw[e] + .55, n0 = R.off[e], n1 = R.off[e + 1] - 1, N = []; for (let q = n0; q <= n1; q++) { let x = 0, z = 0; for (const [i, j] of [[q - 1, q], [q, q + 1]]) if (i >= n0 && j <= n1) { const a = R.pts[j * 2] - R.pts[i * 2], b = R.pts[j * 2 + 1] - R.pts[i * 2 + 1], l = Math.hypot(a, b) || 1; x -= b / l; z += a / l; } const l = Math.hypot(x, z) || 1; N.push([x / l, z / l]); }
  for (const sd of [1, -1]) for (let q = n0; q < n1; q++) { if (Math.max(R.el[q], R.el[q + 1]) < .9) continue; const P = k => [R.pts[k * 2] + N[k - n0][0] * w * sd, R.pts[k * 2 + 1] + N[k - n0][1] * w * sd, height(R.pts[k * 2], R.pts[k * 2 + 1]) + R.el[k]], a = P(q), b = P(q + 1), mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, my = (a[2] + b[2]) / 2; let open = false; for (const s of M.deck.get(Math.floor(mx / 20) * 65536 + Math.floor(mz / 20)) || []) { if (s[7] === e) continue; const dx = s[2] - s[0], dz = s[3] - s[1], t = Math.max(0, Math.min(1, ((mx - s[0]) * dx + (mz - s[1]) * dz) / (dx * dx + dz * dz || 1e-6))); if (Math.hypot(s[0] + dx * t - mx, s[1] + dz * t - mz) < s[6] - .2 && Math.abs(s[4] + (s[5] - s[4]) * t - my) < 1.6) { open = true; break; } } if (!open) o.push([a[0], a[1], b[0], b[1], a[2], b[2], (R.fl[e] & 1) && Math.min(R.el[q], R.el[q + 1]) > 2.6 ? 1 : 0, sd]); }
  railCache.set(e, o); return o; }
/** Columns under a bridge deck: [x,z,groundY,topY,angle]. Never on a road below. */
export function columns(e) { const R = M.r, o = []; if (!(R.fl[e] & 1) || !R.up[e] || R.cls[e] < 2) return o; let c = 9; for (let s = 9; s < R.len[e] - 5; s += 3) { if (s < c) continue; const p = at(e, s), y = roadY(e, s), g = height(p[0], p[1]); if (y - g < 3.4) continue; const r = nearRoad(p[0], p[1], 14, f => f !== e && R.cls[f] >= 1 && (!R.up[f] || roadY(f, 0) < y - 3)); if (r && r.d < R.hw[r.e] + 1.5) continue; o.push([p[0], p[1], g, y - 1.1, Math.atan2(p[2], p[3])]); c = s + 24; } return o; }
/** Roadside barriers that follow a road, as [kind,ax,az,bx,bz,ya,yb]. 0 rubble wall, 1 concrete barrier in the central strip, 2 steel crash barrier, 3 kerb railing.
 *  Malta's map data has almost none of these, so they are placed by the usual road rules, with gaps at every junction, path and gate. */
const sideCache = new Map();
export function sides(e) {
  let o = sideCache.get(e); if (o) return o; o = []; sideCache.set(e, o); const R = M.r, c = R.cls[e], hw = R.hw[e], len = R.len[e]; if (c < 1 || R.up[e] || R.fl[e] & 6 || len < 9) return o;
  const p0 = at(e, len / 2), k0 = M.cls[Math.max(0, cell(p0[0], p0[1]))], town = k0 === 1 || k0 === 8 || k0 === 3, rural = !town && k0 !== 5 && k0 !== 10; if (c < 5) for (const t of [len * .2, len / 2, len * .8]) { const p = at(e, t); if (inParking(p[0], p[1])) return o; }
  const clear = (x, z, r, own, min = 0) => !nearRoad(x, z, r + 9, f => f !== e && f !== own && R.cls[f] >= min && !(R.up[f] && Math.abs(roadY(f, 0) - height(x, z)) > 4) && (() => { const q = nearRoadEdge(f, x, z); return q < R.hw[f] + r; })());
  const run = (kind, sd, off, a, b, st, ok) => { let prev = null; for (let s = a; s <= b + .01; s += st) { const p = at(e, Math.min(s, len)), w = typeof off === 'function' ? off(p, s) : off, x = p[0] - p[3] * w * sd, z = p[1] + p[2] * w * sd, g = w !== null && !onStrip(x, z) && ok(x, z, p, s); if (g && prev && Math.hypot(prev[0] - x, prev[1] - z) > .2) o.push([kind, prev[0], prev[1], x, z, height(prev[0], prev[1]), height(x, z)]); prev = g ? [x, z] : null; } };
  const free = (x, z, r = 1) => insideBuilding(x, z) < 0 && height(x, z) > .6 && clear(x, z, r, -1);
  if (c >= 5) { // carriageways going the other way on our right: concrete barrier in the strip between them
    if (R.ow[e]) { let mate = -1; run(1, 1, p => { const r = nearRoad(p[0] - p[3] * (hw + 4), p[1] + p[2] * (hw + 4), 8, f => f !== e && R.ow[f] && R.cls[f] >= 5 && !R.up[f]); if (!r || r.dx * p[2] + r.dz * p[3] > -.8) return null; const lat = -(r.x - p[0]) * p[3] + (r.z - p[1]) * p[2], gap = lat - hw - R.hw[r.e]; mate = r.e; return gap > .7 && gap < 7 ? hw + gap / 2 : null; }, 3, len - 3, 4, (x, z, p, s) => e < mate && clear(x, z, 1.2, mate, 2)); }
    if (rural || c >= 6) run(2, -1, hw + .75, 5, len - 5, 4, (x, z, p) => free(x, z, .9) && (c >= 6 || height(x + p[3] * 6, z - p[2] * 6) < height(x, z) - .7)); }
  if (town && c >= 4 && c <= 5 && !R.fl[e]) for (const sd of [1, -1]) for (const [n, a, b] of [[R.a[e], 6, 20], [R.b[e], len - 20, len - 6]]) if (R.deg[n] > 2 && len > 30 && h01(e, n, sd) < .5) run(3, sd, hw + .22, a, b, 2, (x, z) => clear(x, z, .5, -1));
  if (rural && c <= 4) for (const sd of [1, -1]) if (h01(e, sd, 8) < (k0 === 2 ? .92 : .5)) run(0, sd, hw + (c >= 3 ? 1.15 : .7), 2, len - 2, 5, (x, z, p, s) => h01(e, s | 0, sd) > .05 && free(x, z, .6) && !wallAt(x, z, 4));
  return o;
}
export function inParking(x, z) { const t = tileOf(x, z); if (t < 0) return false; const ti = t % M.tx, tj = Math.floor(t / M.tx); for (let j = Math.max(0, tj - 1); j <= Math.min(M.tz - 1, tj + 1); j++) for (let i = Math.max(0, ti - 1); i <= Math.min(M.tx - 1, ti + 1); i++) for (const a of M.areaTiles[j * M.tx + i]) { if (M.rk[a] !== 3) continue; const P = M.areas[a]; let q = false; for (let u = 0, v = P.length - 2; u < P.length; v = u, u += 2) if (P[u + 1] > z !== P[v + 1] > z && x < (P[v] - P[u]) * (z - P[u + 1]) / (P[v + 1] - P[u + 1]) + P[u]) q = !q; if (q) return true; } return false; }
function nearRoadEdge(e, x, z) { const R = M.r; let b = 1e9; for (let q = R.off[e]; q < R.off[e + 1] - 1; q++) { const ax = R.pts[q * 2], az = R.pts[q * 2 + 1], dx = R.pts[q * 2 + 2] - ax, dz = R.pts[q * 2 + 3] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1e-6))); b = Math.min(b, (ax + dx * t - x) ** 2 + (az + dz * t - z) ** 2); } return Math.sqrt(b); }
const wallGrid = new Map(); let wallsIn = 0;
function wallAt(x, z, r) { if (!wallsIn) { wallsIn = 1; for (const P of M.walls) for (let q = 0; q < P.length - 2; q += 2) { const l = Math.hypot(P[q + 2] - P[q], P[q + 3] - P[q + 1]), n = Math.ceil(l / 4) || 1; for (let i = 0; i <= n; i++) { const X = P[q] + (P[q + 2] - P[q]) * i / n, Z = P[q + 1] + (P[q + 3] - P[q + 1]) * i / n; wallGrid.set(Math.floor(X / r) * 65536 + Math.floor(Z / r), 1); } } } const i = Math.floor(x / r), j = Math.floor(z / r); for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) if (wallGrid.has(a * 65536 + b)) return true; return false; }
export const along = (e, s) => at(e, s);
const at = (e, s) => { const R = M.r; for (let q = R.off[e]; q < R.off[e + 1] - 1; q++) { const x = R.pts[q * 2], z = R.pts[q * 2 + 1], a = R.pts[q * 2 + 2] - x, b = R.pts[q * 2 + 3] - z, l = Math.hypot(a, b) || 1e-6; if (s <= l || q === R.off[e + 1] - 2) return [x + a * Math.min(1, s / l), z + b * Math.min(1, s / l), a / l, b / l]; s -= l; } };
export function normal(x, z, o) { const e = 1.2, a = height(x + e, z) - height(x - e, z), b = height(x, z + e) - height(x, z - e), l = Math.hypot(a, 2 * e, b); o.x = -a / l; o.y = 2 * e / l; o.z = -b / l; return o; }
export const cell = (x, z) => { const i = Math.floor((x - M.x0) / M.cs), j = Math.floor((z - M.z0) / M.cs); return i < 0 || j < 0 || i >= M.nx || j >= M.nz ? -1 : j * M.nx + i; };
export const ll = (lon, lat) => [(lon - M.lon0) * M.kx, (M.lat0 - lat) * M.kz];

/** Nearest road edge to a point. filter(edge) may reject. */
export function nearRoad(x, z, max = 120, filter = i => M.r.cls[i] >= 2) {
  const R = M.r, i0 = Math.floor((x - M.x0) / TS), j0 = Math.floor((z - M.z0) / TS), n = Math.ceil(max / TS); let best = null, bd = max * max;
  for (let j = j0 - n; j <= j0 + n; j++) for (let i = i0 - n; i <= i0 + n; i++) {
    if (i < 0 || j < 0 || i >= M.tx || j >= M.tz) continue;
    for (const e of R.tiles[j * M.tx + i]) { if (!filter(e)) continue; let s = 0;
      for (let q = R.off[e]; q < R.off[e + 1] - 1; q++) {
        const ax = R.pts[q * 2], az = R.pts[q * 2 + 1], dx = R.pts[q * 2 + 2] - ax, dz = R.pts[q * 2 + 3] - az, L = dx * dx + dz * dz || 1e-6, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L)), px = ax + dx * t, pz = az + dz * t, d = (px - x) ** 2 + (pz - z) ** 2, l = Math.sqrt(L);
        if (d < bd) { bd = d; best = { e, x: px, z: pz, s: s + t * l, dx: dx / l, dz: dz / l }; } s += l; } }
  }
  if (best) best.d = Math.sqrt(bd); return best;
}
/** Shortest drive between two nodes (A*). Returns list of [edge, forward]. */
export function route(from, to, avoid = 0) {
  const R = M.r, g = new Map([[from, 0]]), came = new Map(), done = new Set(), hp = [[0, from]], tx = R.x[to], tz = R.z[to];
  const push = v => { let i = hp.push(v) - 1; while (i) { const p = i - 1 >> 1; if (hp[p][0] <= hp[i][0]) break;[hp[p], hp[i]] = [hp[i], hp[p]]; i = p; } };
  const pop = () => { const r = hp[0], l = hp.pop(); if (hp.length) { hp[0] = l; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= hp.length) break; if (c + 1 < hp.length && hp[c + 1][0] < hp[c][0]) c++; if (hp[i][0] <= hp[c][0]) break;[hp[c], hp[i]] = [hp[i], hp[c]]; i = c; } } return r; };
  while (hp.length) {
    const n = pop()[1]; if (n === to) break; if (done.has(n)) continue; done.add(n);
    for (let q = R.nOff[n]; q < R.nOff[n + 1]; q++) {
      const e = R.nE[q], c = R.cls[e]; if (c < 2) continue; const fwd = R.a[e] === n; if (R.ow[e] && !fwd) continue;
      const m = fwd ? R.b[e] : R.a[e]; if (done.has(m)) continue;
      const w = [0, 0, 3 + avoid, 1.7 + avoid * .5, 1.2, 1.08, 1, 1][c] * (R.hw[e] < 2.1 ? 1.5 : 1), d = g.get(n) + R.len[e] * w + 4;
      if (d < (g.get(m) ?? 1e9)) { g.set(m, d); came.set(m, [n, e, fwd]); push([d + Math.hypot(R.x[m] - tx, R.z[m] - tz), m]); }
    }
  }
  if (!came.has(to)) return null; const out = []; for (let n = to; n !== from;) { const c = came.get(n); out.push([c[1], c[2]]); n = c[0]; } return out.reverse();
}
/** Turn a route into evenly spaced points [x,z,...]. */
export function polyline(rt, step = 6) {
  const R = M.r, P = []; for (const [e, f] of rt) { const n = R.off[e + 1] - R.off[e]; for (let k = 0; k < n; k++) { const q = R.off[e] + (f ? k : n - 1 - k), x = R.pts[q * 2], z = R.pts[q * 2 + 1], w = R.hw[e], l = P[P.length - 1]; if (!l || Math.hypot(l[0] - x, l[1] - z) > .3) P.push([x, z, w, height(x, z) + R.el[q]]); } }
  const o = []; let c = 0; for (let i = 0; i < P.length - 1; i++) { const a = P[i], b = P[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); while (c < L) { const t = c / L; o.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, Math.min(a[2], b[2]), a[3] + (b[3] - a[3]) * t]); c += step; } c -= L; }
  o.push(P[P.length - 1]);
  for (let k = 0; k < 3; k++) for (let i = 1; i < o.length - 1; i++) { o[i][0] = (o[i - 1][0] + o[i][0] * 2 + o[i + 1][0]) / 4; o[i][1] = (o[i - 1][1] + o[i][1] * 2 + o[i + 1][1]) / 4; }
  return o;
}
/** Collision segments near a point, cached per tile: [ax,az,bx,bz,nx,nz,top,solid,bottom,half thickness]. */
const segCache = new Map();
function tileSegs(t) {
  let c = segCache.get(t); if (c) return c; const G = 10, C = TS / G, ox = M.x0 + (t % M.tx) * TS, oz = M.z0 + Math.floor(t / M.tx) * TS; c = Array.from({ length: G * G }, () => []);
  const add = s => { const i0 = Math.max(0, Math.floor((Math.min(s[0], s[2]) - 3 - ox) / C)), i1 = Math.min(G - 1, Math.floor((Math.max(s[0], s[2]) + 3 - ox) / C)), j0 = Math.max(0, Math.floor((Math.min(s[1], s[3]) - 3 - oz) / C)), j1 = Math.min(G - 1, Math.floor((Math.max(s[1], s[3]) + 3 - oz) / C)); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) c[j * G + i].push(s); };
  const seg = (ax, az, bx, bz, top, solid, bot = -1e4, half = 0) => { const L = Math.hypot(bx - ax, bz - az); if (L > .05) add([ax, az, bx, bz, (bz - az) / L, -(bx - ax) / L, top, solid, bot, half]); };
  const B = M.b, ti = t % M.tx, tj = Math.floor(t / M.tx);
  for (let j = Math.max(0, tj - 1); j <= Math.min(M.tz - 1, tj + 1); j++) for (let i = Math.max(0, ti - 1); i <= Math.min(M.tx - 1, ti + 1); i++) { const k = j * M.tx + i;
    for (const b of B.tiles[k]) { if (B.k[b] === 5) continue; const n = B.off[b + 1] - B.off[b]; for (let q = 0; q < n; q++) { const u = (B.off[b] + q) * 2, v = (B.off[b] + (q + 1) % n) * 2, X = B.a[b * 2], Z = B.a[b * 2 + 1]; seg(X + B.d[u] / 20, Z + B.d[u + 1] / 20, X + B.d[v] / 20, Z + B.d[v + 1] / 20, B.base[b] + B.h[b] / 10, 1, Math.min(height(X + B.d[u] / 20, Z + B.d[u + 1] / 20), height(X + B.d[v] / 20, Z + B.d[v + 1] / 20), B.base[b]) - 2.5); } }
    for (const e of M.r.tiles[k]) for (const s of sides(e)) seg(s[1], s[2], s[3], s[4], Math.max(s[5], s[6]) + 1, 0, Math.min(s[5], s[6]) - 2, [.24, .31, .09, .05][s[0]]);
    for (const e of M.r.tiles[k]) if (M.r.up[e] && M.r.cls[e] >= 2) { for (const s of rails(e)) seg(s[0], s[1], s[2], s[3], Math.max(s[4], s[5]) + 1, 0, s[6] ? Math.min(s[4], s[5]) - 1 : -1e4); for (const c of columns(e)) for (const [u, v, a, b] of [[-.7, -.7, .7, -.7], [.7, -.7, .7, .7], [.7, .7, -.7, .7], [-.7, .7, -.7, -.7]]) seg(c[0] + u, c[1] + v, c[0] + a, c[1] + b, c[3], 0); }
    for (const w of M.wallTiles[k]) { const P = M.walls[w]; for (let q = 0; q < P.length - 2; q += 2) for (const s of wallCut(w, q)) seg(...s, 1e4, 0, Math.min(height(s[0], s[1]), height(s[2], s[3])) - 2.5, [.21, .7, .25, .3, .04, .09, .05][M.wk[w]] ?? .31); }
    for (const s of cuts3(k).walls) { const g = Math.max(height(s[0], s[1]), height(s[2], s[3])), y = Math.min(s[4], s[5]); if (s[6] === 0 && g - y < .55) continue; seg(s[0], s[1], s[2], s[3], s[6] === 1 ? Math.max(s[4], s[5]) + 5 : g + .95, 0, s[6] === 2 ? y + 4.6 : -1e4); } }
  if (segCache.size > 160) segCache.delete(segCache.keys().next().value); segCache.set(t, c); return c;
}
/** Walls leave a gap wherever a drivable road runs through them. */
export const onStrip = (x, z) => { const s = M.strip; if (!s) return false; const dx = s[2] - s[0], dz = s[3] - s[1], L = Math.hypot(dx, dz), a = ((x - s[0]) * dx + (z - s[1]) * dz) / L, b = Math.abs((x - s[0]) * dz - (z - s[1]) * dx) / L; return a > -40 && a < 620 && b < 8; }; // the drag strip is kept clear
const cuts = new Map();
export function wallCut(w, q) {
  const key = w * 4096 + q; let o = cuts.get(key); if (o) return o; const P = M.walls[w], ax = P[q], az = P[q + 1], bx = P[q + 2], bz = P[q + 3], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / 3)); o = []; let st = -1;
  for (let k = 0; k <= n; k++) { let ok = false; if (k < n) { const t = (k + .5) / n, r = nearRoad(ax + (bx - ax) * t, az + (bz - az) * t, 12); ok = (!r || r.d > M.r.hw[r.e] + .25) && !onStrip(ax + (bx - ax) * t, az + (bz - az) * t); } if (ok && st < 0) st = k; if (!ok && st >= 0) { o.push([ax + (bx - ax) * st / n, az + (bz - az) * st / n, ax + (bx - ax) * k / n, az + (bz - az) * k / n]); st = -1; } }
  cuts.set(key, o); return o;
}
export function segsNear(x, z) { const t = tileOf(x, z); if (t < 0) return []; const c = tileSegs(t), i = Math.floor((x - M.x0) % TS / 25), j = Math.floor((z - M.z0) % TS / 25); return c[j * 10 + i]; }
export function insideBuilding(x, z) { const t = tileOf(x, z); if (t < 0) return -1; const B = M.b, ti = t % M.tx, tj = Math.floor(t / M.tx);
  for (let j = Math.max(0, tj - 1); j <= Math.min(M.tz - 1, tj + 1); j++) for (let i = Math.max(0, ti - 1); i <= Math.min(M.tx - 1, ti + 1); i++) for (const b of B.tiles[j * M.tx + i]) { const X = x - B.a[b * 2], Z = z - B.a[b * 2 + 1]; if (Math.abs(X) > 200 || Math.abs(Z) > 200) continue; let c = false; for (let q = B.off[b], p = B.off[b + 1] - 1; q < B.off[b + 1]; p = q++) { const xi = B.d[q * 2] / 20, zi = B.d[q * 2 + 1] / 20, xj = B.d[p * 2] / 20, zj = B.d[p * 2 + 1] / 20; if (zi > Z !== zj > Z && X < (xj - xi) * (Z - zi) / (zj - zi) + xi) c = !c; } if (c && B.k[b] !== 5) return b; }
  return -1; }
export const hash = (a, b = 0, c = 0) => { let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1274126177) | 0; h = Math.imul(h ^ h >>> 13, 1103515245); return (h ^ h >>> 16) >>> 0; };
export const h01 = (a, b, c) => (hash(a, b, c) & 65535) / 65536;
/** Which town are we in? Bigger towns pull harder. */
export function locality(x, z) { let b = null, bd = 3500; for (const l of M.loc) { const d = Math.hypot(l[1] - x, l[2] - z) * [0, 1.35, 1, .8][l[3]]; if (d < bd) { bd = d; b = l; } } return b; }
