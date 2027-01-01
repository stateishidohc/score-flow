// node tools/train_digits.js 学習用フォルダ 評価用フォルダ  → js/tab-model.js
const fs = require("fs"), Core = require("../js/core.js"), Tab = require("../js/tab.js"), H = 64, IN = Tab.IN;
function load(dir) {
  const X = [], Y = [], sets = []; let miss = 0, all = 0;
  JSON.parse(fs.readFileSync(dir + "/meta.json")).forEach((m, n) => {
    const bin = Core.binarize(fs.readFileSync(`${dir}/${n}.raw`), m.w, m.h), G = Tab.glyphs(bin, m.w, m.h, m);
    const exp = []; m.labels.forEach(([, s, t, cs]) => { if (t !== "?") cs.forEach(([x, c]) => exp.push({ x, s, c: +c, used: false })); });
    all += exp.length;
    G.forEach(g => {
      const cx = g.x0 + (g.a + g.b) / 2, near = exp.filter(e => e.s === g.s && Math.abs(e.x - cx) < m.gap * 0.22).sort((a, b) => Math.abs(a.x - cx) - Math.abs(b.x - cx));
      const wide = g.b - g.a + 1 > (g.u - g.t + 1) * 1.05;
      if (wide && exp.some(e => e.s === g.s && Math.abs(e.x - cx) < m.gap)) return; // くっついた数字は学習に使わない
      if (near.length && !near[0].used) near[0].used = true;
      else if (exp.some(e => e.s === g.s && Math.abs(e.x - cx) < m.gap * 0.55)) return;
      X.push(Tab.features(g)); Y.push(near.length ? near[0].c : 10);
    });
    miss += exp.filter(e => !e.used).length; sets.push({ m, bin });
  });
  console.log(dir, "切り出し", X.length, "未検出", miss, "/", all); return { X, Y, sets };
}
const tr = load(process.argv[2]), te = load(process.argv[3]);
let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(6.2832 * rnd());
const P = [new Float32Array(H * IN).map(() => gauss() * 0.09), new Float32Array(H), new Float32Array(11 * H).map(() => gauss() * 0.15), new Float32Array(11)];
const M = P.map(p => new Float32Array(p.length)), idx = tr.X.map((_, i) => i), EP = 24, BS = 32;
const model = () => ({ H, w1: P[0], b1: P[1], w2: P[2], b2: P[3] });
for (let ep = 0; ep < EP; ep++) {
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  const lr = 0.025 * (1 - ep / EP) + 0.0005; let loss = 0;
  for (let b = 0; b + BS <= idx.length; b += BS) {
    const G = P.map(p => new Float32Array(p.length));
    for (let q = 0; q < BS; q++) {
      const f = tr.X[idx[b + q]], y = tr.Y[idx[b + q]], h = new Float32Array(H), o = new Float64Array(11); let mx = -1e9, z = 0;
      for (let j = 0; j < H; j++) { let s = P[1][j]; const r = j * IN; for (let i = 0; i < IN; i++) s += f[i] * P[0][r + i]; h[j] = s > 0 ? s : 0; }
      for (let c = 0; c < 11; c++) { let s = P[3][c]; for (let j = 0; j < H; j++) s += h[j] * P[2][c * H + j]; o[c] = s; mx = Math.max(mx, s); }
      for (let c = 0; c < 11; c++) z += o[c] = Math.exp(o[c] - mx);
      const bh = new Float32Array(H); loss -= Math.log(o[y] / z + 1e-9);
      for (let c = 0; c < 11; c++) { const e = o[c] / z - (c === y); G[3][c] += e; for (let j = 0; j < H; j++) { bh[j] += e * P[2][c * H + j]; G[2][c * H + j] += e * h[j]; } }
      for (let j = 0; j < H; j++) if (h[j] > 0) { const e = bh[j], r = j * IN; G[1][j] += e; for (let i = 0; i < IN; i++) G[0][r + i] += e * f[i]; }
    }
    P.forEach((p, k) => { const g = G[k], m = M[k]; for (let i = 0; i < p.length; i++) { m[i] = 0.9 * m[i] + g[i] / BS + 1e-4 * p[i]; p[i] -= lr * m[i]; } });
  }
  Tab.setModel(model()); let ok = 0; te.X.forEach((f, i) => ok += Tab.classify(f).d === te.Y[i]);
  if (ep % 6 === 5) console.log("ep", ep, "loss", (loss / idx.length).toFixed(4), "未学習の書体", (100 * ok / te.X.length).toFixed(2) + "%");
}
const cf = {}; te.X.forEach((f, i) => { const r = Tab.classify(f); if (r.d !== te.Y[i]) { const k = te.Y[i] + "→" + r.d; cf[k] = (cf[k] || 0) + 1; } }); console.log("誤り", Object.entries(cf).sort((a, b) => b[1] - a[1]).slice(0, 14).join(" "));
const q = a => { const k = Math.max(...Array.from(a, Math.abs)) / 127; return [Buffer.from(Int8Array.from(a, v => Math.round(v / k)).buffer).toString("base64"), k]; };
const [w1, k1] = q(P[0]), [w2, k2] = q(P[2]), o = { H, w1, k1, b1: [...P[1]].map(v => +v.toFixed(4)), w2, k2, b2: [...P[3]].map(v => +v.toFixed(4)) };
fs.writeFileSync(__dirname + "/../js/tab-model.js", `/* tools/train_digits.js が作る数字の分類器 */\n(function(r){const m=${JSON.stringify(o)};if(typeof module!=="undefined")module.exports=m;else r.Tab.setModel(r.Tab.decode(m));})(typeof self!=="undefined"?self:this);\n`);
// 仕上げの評価: 切り出しから2桁の結合まで
Tab.setModel(Tab.decode(o)); let tp = 0, fn = 0, fp = 0; const by = {};
te.sets.forEach(({ m, bin }) => {
  const got = Tab.readStaff(bin, m.w, m.h, m), ex = m.labels.filter(l => l[2] !== "?"); const b = by[m.font] = by[m.font] || [0, 0];
  ex.forEach(([x, s, t]) => { const i = got.findIndex(g => g.s === s && g.f === +t && Math.abs(g.x - x) < m.gap * 0.5); b[1]++; if (i >= 0) { got.splice(i, 1); tp++; b[0]++; } else fn++; }); fp += got.length;
});
console.log(`フレット番号: 正解 ${(100 * tp / (tp + fn)).toFixed(1)}%  余分な検出 ${(100 * fp / (tp + fn)).toFixed(1)}%`); console.log(Object.entries(by).map(([k, v]) => k + " " + (100 * v[0] / v[1]).toFixed(1)).join(" / "));
