import * as C from "./core.js";
let data = null;
onmessage = ({ data: m }) => {
  if (m.type === "image") { data = C.makeData(m.rgba, m.w, m.h, m.mode); postMessage({ type: "ready", n: data.n }); }
  else if (m.type === "run" && data) {
    const runs = [0, 1].map((eta) => C.sample(data, { n: m.n, steps: m.steps, eta, seed: m.seed, shift: m.shift, scale: m.scale, onStep: (k, K) => { if (k % 5 === 0) postMessage({ type: "progress", id: m.id, k: k + eta * K, K: 2 * K }); } }));
    const bufs = runs.flatMap((r) => [r.col.buffer, ...r.frames.flatMap((f) => [f.x.buffer, f.y.buffer, f.hx.buffer, f.hy.buffer])]);
    postMessage({ type: "run", id: m.id, runs }, bufs);
  }
};
