import * as C from "../js/core.js";
// synthetic image: colored ring + dot, 160x160 RGBA
const w = 160, h = 160, rgba = new Uint8ClampedArray(w * h * 4);
for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
  const x = (i - 80) / 80, y = (80 - j) / 80, r = Math.hypot(x, y), o = 4 * (j * w + i);
  const on = Math.abs(r - 0.7) < 0.06 || Math.hypot(x - 0.2, y - 0.1) < 0.12;
  rgba[o] = 255 * (x + 1) / 2; rgba[o + 1] = 120; rgba[o + 2] = 255 * (y + 1) / 2; rgba[o + 3] = on ? 255 : 0;
}
const data = C.makeData(rgba, w, h, "alpha");
console.log("pixels", data.n);
for (const [steps, eta] of [[1, 0], [5, 0], [25, 0], [100, 0], [100, 1]]) {
  const t0 = Date.now(), { frames } = C.sample(data, { n: 80000, steps, eta });
  const f = frames.at(-1);
  // fraction of particles landing on the support (within 0.03 of ring or dot)
  let ok = 0; for (let i = 0; i < f.x.length; i++) { const r = Math.hypot(f.x[i], f.y[i]); if (Math.abs(r - 0.7) < 0.09 || Math.hypot(f.x[i] - 0.2, f.y[i] - 0.1) < 0.15) ok++; }
  console.log(`steps ${steps} eta ${eta}: ${(Date.now() - t0)} ms, frames ${frames.length}, on-support ${(ok / f.x.length).toFixed(3)}`);
}
