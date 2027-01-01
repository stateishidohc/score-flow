const test = require("node:test"), assert = require("node:assert");
const T = require("../js/tab.js");
// 長さの0.6乗に比例した間隔で音符を置き、元の長さに戻るか
const lay = ds => { let x = 0.1; const xs = ds.map(d => { const v = x; x += 0.03 * Math.pow(d, 0.6); return v; }); return [xs, x]; };
const near = (a, b) => assert.deepEqual(a.map(v => +v.toFixed(3)), b.map(v => +v.toFixed(3)));
test("リズムの推定", () => {
  for (const ds of [[1, 1, 1, 1], [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5], [2, 1, 1], [1, 0.5, 0.5, 2], [1.5, 0.5, 1, 1], [0.25, 0.25, 0.25, 0.25, 1, 2], [4], [1 / 3, 1 / 3, 1 / 3, 1, 2]]) {
    const [xs, e] = lay(ds); near(T.guess(xs, e, 4), ds);
  }
  const [xs, e] = lay([1, 1, 1]); near(T.guess(xs, e, 3), [1, 1, 1]);
});
test("推定は必ず小節の拍数に収まる", () => {
  for (let k = 0; k < 300; k++) { const n = 1 + k % 20, xs = Array.from({ length: n }, () => Math.random()).sort((a, b) => a - b); const s = T.guess(xs, 1.02, 4).reduce((a, b) => a + b, 0); assert.ok(Math.abs(s - 4) < 1e-6); }
});
test("和音をまとめ、手で直した長さを優先する", () => {
  const ns = [{ x: 0.1, s: 5, f: 3 }, { x: 0.101, s: 0, f: 3 }, { x: 0.2, s: 1, f: 0 }];
  assert.equal(T.columns(ns, 0.005).length, 2);
  ns.forEach((n, i) => { n.d = i < 2 ? 3 : 0.5; n.r = 0.5; });
  const m = T.measure(ns, 0.3, 4, 0.005); assert.deepEqual(m.cols.map(c => [c.t, c.d]), [[0.5, 3], [3.5, 0.5]]); assert.equal(m.total, 4);
});
test("PDFの数字を弦に割り当てる", () => {
  const st = { top: 60, gap: 20, x0: 10, x1: 900 }, t = (str, x, y) => ({ str, x, y, h: 18 });
  assert.deepEqual(T.readText([t("12", 100, 61), t("3", 200, 158), t("7", 300, 20), t("45", 400, 60)], st).map(n => [n.s, n.f]), [[0, 12], [5, 3]]);
});
