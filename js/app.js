const $ = (s) => document.querySelector(s);
const STEPS = [2, 5, 10, 25, 100], N = 60000, SRC = 180;

const st = { runShift: 0, pending: [0, 1], shift: 0, spread: 1, color: "noise", steps: 25, seed: 1, run: null, pos: 0, playing: false, id: 0, label: "🌻" };
const views = [0, 1].map((k) => { const fig = $(`#view-${k}`), cv = fig.querySelector("canvas"); return { fig, cv, ctx: cv.getContext("2d"), stat: fig.querySelector(".vstat"), busy: fig.querySelector(".busy"), buf: null }; });
let worker, img = null;

// ---------- image sources ----------
function emojiImage(e) {
  const c = new OffscreenCanvas(SRC, SRC), g = c.getContext("2d");
  g.textAlign = "center"; g.textBaseline = "middle";
  g.font = `${SRC * 0.82}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
  g.fillText(e, SRC / 2, SRC * 0.54);
  return { rgba: g.getImageData(0, 0, SRC, SRC).data, w: SRC, h: SRC, mode: "alpha" };
}
function textImage(t) {
  const W = SRC * 2, Hh = SRC, c = new OffscreenCanvas(W, Hh), g = c.getContext("2d");
  g.textAlign = "center"; g.textBaseline = "middle";
  let fs = Hh * 0.8; g.font = `900 ${fs}px "Arial Black",Helvetica,sans-serif`;
  const wd = g.measureText(t).width; if (wd > W * 0.92) { fs *= (W * 0.92) / wd; g.font = `900 ${fs}px "Arial Black",Helvetica,sans-serif`; }
  const gr = g.createLinearGradient(0, 0, W, 0);
  ["#fbe4ef", "#efbfdc", "#c3b0e8", "#a2e6d0"].forEach((c2, i) => gr.addColorStop(i / 3, c2));
  g.fillStyle = gr; g.fillText(t, W / 2, Hh * 0.54);
  return { rgba: g.getImageData(0, 0, W, Hh).data, w: W, h: Hh, mode: "alpha" };
}
async function fileImage(file) {
  const bmp = await createImageBitmap(file), k = Math.min(1, 220 / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const c = new OffscreenCanvas(w, h), g = c.getContext("2d");
  g.drawImage(bmp, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  let lum = 0, transparent = 0;
  for (let i = 0; i < d.length; i += 4) { lum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; if (d[i + 3] < 250) transparent++; }
  lum /= (d.length / 4) * 255;
  const mode = transparent > d.length / 40 ? "alpha" : lum > 0.5 ? "dark" : "light";
  return { rgba: d, w, h, mode };
}

// ---------- rendering ----------
function size() {
  for (const v of views) {
    const w = Math.round(v.cv.getBoundingClientRect().width * Math.min(2, devicePixelRatio || 1));
    if (w > 0 && v.cv.width !== w) { v.cv.width = v.cv.height = w; v.buf = v.ctx.createImageData(w, w); }
  }
}
const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
// colour by starting noise: hue = angle, lightness = radius (same seed -> same colours in both panels)
function noiseColors(f0, sh = 0, sp = 1) {
  const n = f0.x.length, col = new Uint8Array(3 * n);
  for (let i = 0; i < n; i++) {
    const nx = (f0.x[i] - sh) / sp, ny = f0.y[i] / sp;
    const h = (Math.atan2(ny, nx) / (2 * Math.PI) + 1) % 1, r = Math.min(1, Math.hypot(nx, ny) / 2.2);
    const l = 0.72 - 0.3 * r, c = (1 - Math.abs(2 * l - 1)) * 0.95, hp = h * 6, x = c * (1 - Math.abs((hp % 2) - 1)), m = l - c / 2;
    const [a, b, d] = hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x];
    col[3 * i] = 255 * (a + m); col[3 * i + 1] = 255 * (b + m); col[3 * i + 2] = 255 * (d + m);
  }
  return col;
}
const srcView = (() => { const fig = $("#view-src"), cv = fig.querySelector("canvas"); return { cv, ctx: cv.getContext("2d") }; })();
function drawSource() {
  const { cv, ctx } = srcView, w = Math.round(cv.getBoundingClientRect().width * Math.min(2, devicePixelRatio || 1));
  if (w > 0 && cv.width !== w) cv.width = cv.height = w;
  const W = cv.width;
  ctx.fillStyle = "#03070a"; ctx.fillRect(0, 0, W, W);
  if (!img) return;
  const oc = new OffscreenCanvas(img.w, img.h);
  oc.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(img.rgba), img.w, img.h), 0, 0);
  const V = 1.12, sc = W / (2 * V), k = 2 / Math.max(img.w, img.h);   // same coordinates as the particle panels at t = 0
  const dw = img.w * k * sc, dh = img.h * k * sc;
  ctx.drawImage(oc, W / 2 - dw / 2, W / 2 - dh / 2, dw, dh);
}
function draw() {
  size();
  views.forEach((v, k) => {
    if (!v.buf) return;
    const W = v.cv.width, D = v.buf.data;
    for (let i = 0; i < D.length; i += 4) { D[i] = 3; D[i + 1] = 7; D[i + 2] = 10; D[i + 3] = 255; }
    const run = st.runs && st.runs[k];
    if (run) {
      const F = run.frames, f = st.pos * (F.length - 1), q = Math.min(F.length - 2, Math.floor(f)), u = f - q, A = F[q], B = F[q + 1] || A;
      const t = A.t + u * (B.t - A.t), te = Math.min(1, t * 1.15);
      const V = 1.12 + (1.5 + 0.6 * st.runShift) * te;
      const sc = W / (2 * V), r = W > 700 ? 2 : 1, col = st.noiseCol;
      const gain = (0.3 + 0.38 * (1 - te)) * (r === 1 ? 0.7 : 1.15);
      const AX = A.x, AY = A.y, BX = B.x, BY = B.y;
      for (let i = 0, n = A.x.length; i < n; i++) {
        const x = AX[i] + u * (BX[i] - AX[i]), y = AY[i] + u * (BY[i] - AY[i]);
        const px = ((x + V) * sc) | 0, py = ((V - y) * sc) | 0;
        if (px < 0 || py < 0 || px >= W - r || py >= W - r) continue;
        const cr = (28 + 0.89 * col[3 * i]) * gain, cg = (28 + 0.89 * col[3 * i + 1]) * gain, cb = (34 + 0.87 * col[3 * i + 2]) * gain;
        for (let dy = 0; dy < r; dy++) for (let dx = 0; dx < r; dx++) {
          const o = 4 * ((py + dy) * W + px + dx);
          D[o] += cr; D[o + 1] += cg; D[o + 2] += cb;
        }
      }
      v.stat.textContent = `${st.steps} steps`;
      if (k === 0) $("#t-read").textContent = `t = ${t.toFixed(2)}`;
    }
    v.ctx.putImageData(v.buf, 0, 0);
  });
  $("#scrub").value = Math.round(st.pos * 1000);
}
function play(from = 0) {
  st.playing = true; $("#play").textContent = "❚❚";
  const dur = 4200, t0 = performance.now() - from * dur;
  const tick = (now) => {
    if (!st.playing) return;
    st.pos = Math.max(0, Math.min(1, (now - t0) / dur));
    draw();
    st.pos < 1 ? requestAnimationFrame(tick) : stop();
  };
  requestAnimationFrame(tick);
}
function stop() { st.playing = false; $("#play").textContent = "▶"; }

// ---------- worker ----------
function setImage(im, label) {
  img = im; st.label = label; drawSource();
  worker.postMessage({ type: "image", rgba: im.rgba, w: im.w, h: im.h, mode: im.mode });
  run();
}
function run() {
  if (!img) return;
  st.id++; views.forEach((v) => (v.busy.textContent = "…"));
  worker.postMessage({ type: "run", id: st.id, n: N, steps: st.steps, seed: st.seed, shift: st.shift, scale: st.spread });
  st.pending = [st.shift, st.spread];
}
function onMsg({ data: m }) {
  if (m.type === "progress" && m.id === st.id) views.forEach((v) => (v.busy.textContent = `${Math.round((100 * m.k) / m.K)}%`));
  else if (m.type === "run" && m.id === st.id) {
    views.forEach((v) => (v.busy.textContent = ""));
    st.runs = m.runs; st.runShift = st.pending[0]; st.noiseCol = noiseColors(m.runs[0].frames[0], st.pending[0], st.pending[1]);
    stop(); play();
  }
}

// ---------- equations ----------
function renderEq() {
  const K = window.katex;
  if (!K) return setTimeout(renderEq, 60);
  const tex = (q) => K.renderToString(q, { displayMode: true, throwOnError: false });
  const rows = [
    ["Data", String.raw`p_0(y)\ \propto\ \text{pixel mass at }y,\qquad x_t=\alpha_t x_0+\sigma_t\epsilon`],
    ["Score", String.raw`\hat x_0(x)=\mathbb E[x_0\mid x_t=x]=\frac{(G_{\sigma_t}*\, y\,p_0^{\alpha_t})(x)}{(G_{\sigma_t}*\,p_0^{\alpha_t})(x)},\qquad \nabla\log p_t=\frac{\alpha_t\hat x_0-x}{\sigma_t^2}`],
    ["Start", String.raw`x_1\sim\mathcal N(\mu,\,s^2 I)\ \text{ instead of }\ \mathcal N(0,I)`],
    ["Sample", String.raw`x_s=\alpha_s\hat x_0+\sqrt{\sigma_s^2-c^2}\,\hat\epsilon+c\,z,\qquad c=\eta\,\sigma_s\sqrt{1-\tfrac{\alpha_t^2\sigma_s^2}{\alpha_s^2\sigma_t^2}}`],
  ];
  $("#eq").innerHTML = rows.map(([k, q]) => `<div class="eqrow"><b>${k}</b>${tex(q)}</div>`).join("");
}

// ---------- controls ----------
function pressed(group, btn) { group.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b === btn)); }
function init() {
  worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  worker.onmessage = onMsg;
  $("#steps").innerHTML = "<span>steps</span>" + STEPS.map((s) => `<button data-s="${s}" aria-pressed="${s === st.steps}">${s}</button>`).join("");
  $("#steps").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; pressed($("#steps"), b); st.steps = +b.dataset.s; run(); });
  const startCtl = () => { st.shift = +$("#shift").value; st.spread = +$("#spread").value; $("#shift-out").textContent = st.shift; $("#spread-out").textContent = st.spread; };
  for (const id of ["#shift", "#spread"]) { $(id).addEventListener("input", startCtl); $(id).addEventListener("change", run); }
  $("#reset-start").addEventListener("click", () => { $("#shift").value = 0; $("#spread").value = 1; startCtl(); run(); });
  $("#thumbs").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    pressed($("#thumbs"), b); setImage(emojiImage(b.dataset.e), b.dataset.e);
  });
  let tt;
  $("#text-in").addEventListener("input", (e) => {
    clearTimeout(tt); const v = e.target.value.trim(); if (!v) return;
    tt = setTimeout(() => { pressed($("#thumbs"), null); setImage(textImage(v), v); }, 400);
  });
  const useFile = async (f) => { if (!f || !f.type.startsWith("image/")) return; pressed($("#thumbs"), null); setImage(await fileImage(f), f.name); };
  $("#file").addEventListener("change", (e) => useFile(e.target.files[0]));
  for (const { fig: view, cv } of views) {
    view.addEventListener("dragover", (e) => { e.preventDefault(); view.classList.add("drop"); });
    view.addEventListener("dragleave", () => view.classList.remove("drop"));
    view.addEventListener("drop", (e) => { e.preventDefault(); view.classList.remove("drop"); useFile(e.dataTransfer.files[0]); });
    cv.addEventListener("click", () => { st.seed++; run(); });
  }
  $("#play").addEventListener("click", () => (st.playing ? stop() : play(st.pos >= 1 ? 0 : st.pos)));
  $("#scrub").addEventListener("input", (e) => { stop(); st.pos = +e.target.value / 1000; draw(); });
  addEventListener("resize", () => { drawSource(); draw(); });
  renderEq();
  size(); draw();
  setImage(emojiImage("🌻"), "🌻");
}
init();
