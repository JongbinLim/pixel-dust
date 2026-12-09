// Exact-score sampling for an image treated as a 2D density.
// p0 = image mass (per pixel) smoothed by a tiny Gaussian; x_t = alpha_t x0 + sigma_t eps (cosine VP).
// Tweedie: x0_hat(x) = E[x0 | x_t = x] = blur(m * y) / blur(m), computed on a grid by splatting + Gaussian blur.

export const L = 2.4;          // grid covers [-L, L]^2
export const G = 384;          // grid resolution
const H = (2 * L) / G;
export const sched = (t) => ({ a: Math.cos((Math.PI / 2) * t), s: Math.sin((Math.PI / 2) * t) });
export const T_MAX = 0.995, T_MIN = 0.004;

export function rng(seed) {
  let a = seed >>> 0 || 1, spare = null;
  const u = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const normal = () => {
    if (spare !== null) { const r = spare; spare = null; return r; }
    let p, q, r;
    do { p = 2 * u() - 1; q = 2 * u() - 1; r = p * p + q * q; } while (r >= 1 || r === 0);
    const f = Math.sqrt((-2 * Math.log(r)) / r);
    spare = q * f; return p * f;
  };
  return { u, normal };
}

// image -> list of weighted pixels {x, y, w} and an rgb lookup
export function makeData(rgba, w, h, mode = "alpha") {
  const sc = 2 / Math.max(w, h);                  // longest side spans [-1, 1]
  const xs = [], ys = [], ws = [];
  let tot = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const o = 4 * (j * w + i), A = rgba[o + 3] / 255;
    const lum = (0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2]) / 255;
    let m = mode === "alpha" ? A : mode === "dark" ? A * (1 - lum) : A * lum;
    m = m * m;                                     // sharpen contrast a bit
    if (m < 0.004) continue;
    xs.push((i + 0.5 - w / 2) * sc); ys.push((h / 2 - j - 0.5) * sc); ws.push(m); tot += m;
  }
  const n = ws.length, X = Float32Array.from(xs), Y = Float32Array.from(ys), W = Float32Array.from(ws, (v) => v / tot);
  let mx = 0, my = 0;
  for (let k = 0; k < n; k++) { mx += W[k] * X[k]; my += W[k] * Y[k]; }
  return { n, X, Y, W, mx, my, img: { rgba, w, h, sc } };
}

// colour of the image at data coordinate (x, y)
export function colorAt(data, x, y) {
  const { rgba, w, h, sc } = data.img;
  const i = Math.min(w - 1, Math.max(0, Math.floor(x / sc + w / 2))), j = Math.min(h - 1, Math.max(0, Math.floor(h / 2 - y / sc)));
  const o = 4 * (j * w + i);
  return [rgba[o], rgba[o + 1], rgba[o + 2]];
}

// separable Gaussian blur via 3 box passes (in place, uses tmp)
function boxSizes(sigma) {
  const wIdeal = Math.sqrt((12 * sigma * sigma) / 3 + 1);
  let wl = Math.floor(wIdeal); if (wl % 2 === 0) wl--;
  const m = Math.round((12 * sigma * sigma - 3 * wl * wl - 12 * wl - 9) / (-4 * wl - 4));
  return [0, 1, 2].map((i) => (i < m ? wl : wl + 2));
}
function boxH(src, dst, r) {
  const n = G, iarr = 1 / (r + r + 1);
  for (let j = 0; j < n; j++) {
    const row = j * n; let acc = 0;
    for (let k = -r; k <= r; k++) acc += src[row + Math.min(n - 1, Math.max(0, k))] * (k < 0 || k >= n ? 0 : 1);
    for (let i = 0; i < n; i++) {
      dst[row + i] = acc * iarr;
      const add = i + r + 1, sub = i - r;
      if (add < n) acc += src[row + add];
      if (sub >= 0) acc -= src[row + sub];
    }
  }
}
function boxV(src, dst, r) {
  const n = G, iarr = 1 / (r + r + 1);
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let k = 0; k <= r && k < n; k++) acc += src[k * n + i];
    for (let j = 0; j < n; j++) {
      dst[j * n + i] = acc * iarr;
      const add = j + r + 1, sub = j - r;
      if (add < n) acc += src[add * n + i];
      if (sub >= 0) acc -= src[sub * n + i];
    }
  }
}
function blur(a, tmp, sigmaPx) {
  if (sigmaPx < 0.3) return;
  for (const b of boxSizes(sigmaPx)) { const r = (b - 1) >> 1; if (r < 1) continue; boxH(a, tmp, r); boxV(tmp, a, r); }
}

const S0 = 0.012;    // tiny smoothing of the data, in data units

// x0_hat on the grid at time t: returns {hx, hy} Float32Array(G*G) plus validity via fallback
export function denoiserGrid(data, t) {
  const { a, s } = sched(t), N = G * G;
  const m = new Float32Array(N), mx = new Float32Array(N), my = new Float32Array(N), tmp = new Float32Array(N);
  for (let k = 0; k < data.n; k++) {
    const gx = (a * data.X[k] + L) / H - 0.5, gy = (a * data.Y[k] + L) / H - 0.5;
    const i = Math.floor(gx), j = Math.floor(gy), fx = gx - i, fy = gy - j, w = data.W[k];
    if (i < 0 || j < 0 || i >= G - 1 || j >= G - 1) continue;
    const w00 = w * (1 - fx) * (1 - fy), w10 = w * fx * (1 - fy), w01 = w * (1 - fx) * fy, w11 = w * fx * fy, o = j * G + i;
    m[o] += w00; m[o + 1] += w10; m[o + G] += w01; m[o + G + 1] += w11;
    const X = data.X[k], Y = data.Y[k];
    mx[o] += w00 * X; mx[o + 1] += w10 * X; mx[o + G] += w01 * X; mx[o + G + 1] += w11 * X;
    my[o] += w00 * Y; my[o + 1] += w10 * Y; my[o + G] += w01 * Y; my[o + G + 1] += w11 * Y;
  }
  const sig = Math.sqrt(s * s + a * a * S0 * S0) / H;
  blur(m, tmp, sig); blur(mx, tmp, sig); blur(my, tmp, sig);
  let peak = 0; for (let k = 0; k < N; k++) if (m[k] > peak) peak = m[k];
  const floor = peak * 1e-7;
  for (let k = 0; k < N; k++) {
    if (m[k] > floor) { mx[k] /= m[k]; my[k] /= m[k]; } else { mx[k] = NaN; my[k] = NaN; }
  }
  return { hx: mx, hy: my, a, s };
}

function lookup(g, x, y, data, out) {
  const gx = (x + L) / H - 0.5, gy = (y + L) / H - 0.5;
  const i = Math.floor(gx), j = Math.floor(gy);
  if (i < 0 || j < 0 || i >= G - 1 || j >= G - 1) { out[0] = data.mx; out[1] = data.my; return; }
  const fx = gx - i, fy = gy - j, o = j * G + i;
  let vx = 0, vy = 0, ws = 0;
  const c = [[o, (1 - fx) * (1 - fy)], [o + 1, fx * (1 - fy)], [o + G, (1 - fx) * fy], [o + G + 1, fx * fy]];
  for (const [q, w] of c) { const hx = g.hx[q]; if (hx === hx) { vx += w * hx; vy += w * g.hy[q]; ws += w; } }
  if (ws > 0) { out[0] = vx / ws; out[1] = vy / ws; } else { out[0] = data.mx; out[1] = data.my; }
}

export function timeGrid(steps) {
  // uniform in log-SNR between T_MAX and T_MIN
  const lam = (t) => Math.log(sched(t).a / sched(t).s), l0 = lam(T_MAX), l1 = lam(T_MIN), ts = [];
  for (let k = 0; k <= steps; k++) {
    const target = l0 + ((l1 - l0) * k) / steps;
    let lo = 0, hi = 1;
    for (let it = 0; it < 50; it++) { const mid = (lo + hi) / 2; if (lam(mid) > target) lo = mid; else hi = mid; }
    ts.push((lo + hi) / 2);
  }
  return ts;
}

// Reverse DDIM(eta) leg from given (x, y) at t = T_MAX down to t = 0. Pushes frames {t, x, y, hx, hy}.
// hx/hy = Tweedie prediction x0_hat at that frame.
// Smooth, fixed "network error" field added to eps_hat: sum of random sinusoids in (x, y, t).
export function errField(seed = 7, K = 6) {
  const r = rng(seed), w = [];
  for (let k = 0; k < K; k++) w.push({ fx: 2.5 * r.normal(), fy: 2.5 * r.normal(), ft: 3 * r.normal(), p: 6.283 * r.u(), ax: r.normal(), ay: r.normal() });
  const norm = 1 / Math.sqrt(K / 2);
  return (x, y, t, out) => {
    let ex = 0, ey = 0;
    for (const q of w) { const v = Math.sin(q.fx * x + q.fy * y + q.ft * t + q.p); ex += q.ax * v; ey += q.ay * v; }
    out[0] = ex * norm; out[1] = ey * norm;
  };
}
const FIELD = errField();

function reverseLeg(data, x, y, steps, eta, R, frames, stride, onStep, off = 0, total = steps, err = 0) {
  const e2 = [0, 0];
  const n = x.length, ts = timeGrid(steps), out = [0, 0];
  let hx = new Float32Array(n), hy = new Float32Array(n);
  for (let k = 0; k < steps; k++) {
    const t = ts[k], u = ts[k + 1], g = denoiserGrid(data, t), { a, s } = g, { a: au, s: su } = sched(u);
    const last = k === steps - 1;
    const c = last ? 0 : eta * Math.sqrt(Math.max(0, su * su * (1 - ((a * su) / (au * s)) ** 2)));
    const d = Math.sqrt(Math.max(0, su * su - c * c));
    for (let i = 0; i < n; i++) {
      lookup(g, x[i], y[i], data, out);
      let ex = (x[i] - a * out[0]) / s, ey = (y[i] - a * out[1]) / s;
      if (err) {   // corrupt the noise prediction, keep x0_hat consistent with it
        FIELD(x[i], y[i], t, e2); ex += err * e2[0]; ey += err * e2[1];
        out[0] = (x[i] - s * ex) / a; out[1] = (y[i] - s * ey) / a;
      }
      hx[i] = out[0]; hy[i] = out[1];
      if (last) { x[i] = out[0]; y[i] = out[1]; continue; }
      x[i] = au * out[0] + d * ex + (c ? c * R.normal() : 0);
      y[i] = au * out[1] + d * ey + (c ? c * R.normal() : 0);
    }
    // the frame before this step gets its x0_hat now that we know it
    const prev = frames[frames.length - 1];
    if (!prev.hx) { prev.hx = hx.slice(); prev.hy = hy.slice(); }
    if (last || (k + 1) % stride === 0) frames.push({ t: last ? 0 : u, x: x.slice(), y: y.slice() });
    onStep && onStep(off + k + 1, total);
  }
  const f = frames[frames.length - 1]; f.hx = x.slice(); f.hy = y.slice();
}

function colorsAt(data, x, y) {
  const n = x.length, col = new Uint8Array(3 * n);
  for (let i = 0; i < n; i++) { const c = colorAt(data, x[i], y[i]); col[3 * i] = c[0]; col[3 * i + 1] = c[1]; col[3 * i + 2] = c[2]; }
  return col;
}

// Generate: Gaussian noise -> picture. Colour = picture colour where each particle lands.
export function sample(data, { n = 60000, steps = 50, eta = 0, seed = 1, maxFrames = 32, onStep = null, err = 0, shift = 0, scale = 1 }) {
  const R = rng(seed), x = new Float32Array(n), y = new Float32Array(n);
  for (let i = 0; i < n; i++) { x[i] = scale * R.normal() + shift; y[i] = scale * R.normal(); }
  const stride = Math.max(1, Math.ceil(steps / (maxFrames - 1)));
  const frames = [{ t: 1, x: x.slice(), y: y.slice() }];
  reverseLeg(data, x, y, steps, eta, rng(seed + 1000), frames, stride, onStep, 0, steps, err);
  return { frames, col: colorsAt(data, x, y) };
}

// Round trip: picture -> noise -> picture. ODE goes up by DDIM inversion, SDE by the forward Markov chain.
// Colour = picture colour where each particle started.
export function roundtrip(data, { n = 60000, steps = 50, eta = 0, seed = 1, maxFrames = 32, onStep = null }) {
  const R = rng(seed), x = new Float32Array(n), y = new Float32Array(n);
  // start: exact samples of p0 (weighted pixels + the same tiny smoothing)
  const cdf = new Float64Array(data.n); let acc = 0;
  for (let k = 0; k < data.n; k++) { acc += data.W[k]; cdf[k] = acc; }
  for (let i = 0; i < n; i++) {
    const r = R.u() * acc; let lo = 0, hi = data.n - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cdf[mid] < r) lo = mid + 1; else hi = mid; }
    x[i] = data.X[lo] + S0 * R.normal(); y[i] = data.Y[lo] + S0 * R.normal();
  }
  const x0 = x.slice(), y0 = y.slice(), col = colorsAt(data, x0, y0);
  const ts = timeGrid(steps).reverse();            // T_MIN ... T_MAX
  const stride = Math.max(1, Math.ceil((2 * steps) / (maxFrames - 1)));
  const frames = [{ t: 0, x: x.slice(), y: y.slice(), hx: x.slice(), hy: y.slice() }], out = [0, 0];
  // first nudge to t = T_MIN
  { const { a, s } = sched(ts[0]); for (let i = 0; i < n; i++) { x[i] = a * x[i] + s * R.normal(); y[i] = a * y[i] + s * R.normal(); } }
  for (let k = 0; k < steps; k++) {
    const t = ts[k], u = ts[k + 1], { a, s } = sched(t), { a: au, s: su } = sched(u);
    const g = denoiserGrid(data, t), hx = new Float32Array(n), hy = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      lookup(g, x[i], y[i], data, out); hx[i] = out[0]; hy[i] = out[1];
      if (!eta) {
        const ex = (x[i] - a * out[0]) / s, ey = (y[i] - a * out[1]) / s;
        x[i] = au * out[0] + su * ex; y[i] = au * out[1] + su * ey;          // DDIM inversion step
      } else {
        const r = au / a, sd = Math.sqrt(Math.max(0, su * su - r * r * s * s));
        x[i] = r * x[i] + sd * R.normal(); y[i] = r * y[i] + sd * R.normal(); // forward noising
      }
    }
    const prev = frames[frames.length - 1];
    if (!prev.hx) { prev.hx = hx; prev.hy = hy; }
    if ((k + 1) % stride === 0 || k === steps - 1) frames.push({ t: u, x: x.slice(), y: y.slice() });
    onStep && onStep(k + 1, 2 * steps);
  }
  reverseLeg(data, x, y, steps, eta, R, frames, stride, onStep, steps, 2 * steps);
  let err = 0; for (let i = 0; i < n; i++) err += Math.hypot(x[i] - x0[i], y[i] - y0[i]);
  return { frames, col, err: err / n };
}
