import * as C from "../js/core.js";
const w = 160, h = 160, rgba = new Uint8ClampedArray(w * h * 4);
for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const x = (i - 80) / 80, y = (80 - j) / 80, o = 4 * (j * w + i); rgba[o] = 200; rgba[o + 3] = (Math.abs(Math.hypot(x, y) - 0.7) < 0.05 || Math.hypot(x - 0.2, y - 0.1) < 0.1) ? 255 : 0; }
const data = C.makeData(rgba, w, h, "alpha");
function sw1(A, B, K = 48) { const n = Math.min(A.x.length, B.x.length), pa = new Float64Array(n), pb = new Float64Array(n); let tot = 0;
  for (let k = 0; k < K; k++) { const th = Math.PI * (k + 0.5) / K, c = Math.cos(th), s = Math.sin(th); for (let i = 0; i < n; i++) { pa[i] = c * A.x[i] + s * A.y[i]; pb[i] = c * B.x[i] + s * B.y[i]; } pa.sort(); pb.sort(); let d = 0; for (let i = 0; i < n; i++) d += Math.abs(pa[i] - pb[i]); tot += d / n; } return tot / K; }
const ref = C.sample(data, { n: 20000, steps: 100, eta: 0, seed: 77 }).frames.at(-1);
for (const [shift, scale] of [[0, 1], [1, 1], [2, 1], [0, 0.5], [0, 2], [1.5, 0.6]]) {
  const row = [0, 1].map((eta) => sw1(C.sample(data, { n: 20000, steps: 50, eta, shift, scale }).frames.at(-1), ref).toFixed(4));
  console.log(`shift ${shift} scale ${scale}: SW ODE ${row[0]}  SDE ${row[1]}`);
}
