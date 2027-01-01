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

test("隣り合う弦の数字が横にずれていても同時に鳴らす", () => {
  const tol = 0.006, gap = 0.01, n = (x, s, f) => ({ x, s, f });
  assert.equal(T.columns([n(0.1, 4, 0), n(0.1085, 5, 3), n(0.2, 0, 1)], tol).length, 2); // 五線譜なし
  const on = [{ x: 0.1, v: 0.25 }, { x: 0.116, v: 0.25 }];
  // 五線譜あり: 次の音符のほうが近くても、隣の弦のずれなら前の和音に入れる
  assert.deepEqual(T.columns([n(0.1, 4, 0), n(0.109, 5, 3), n(0.116, 0, 1)], tol, on).map(c => c.notes.length), [2, 1]);
  // 別々の音符の真下にある数字は、隣の弦でも分ける
  assert.equal(T.columns([n(0.1, 4, 0), n(0.111, 5, 3)], tol, [{ x: 0.1, v: 0.25 }, { x: 0.111, v: 0.25 }]).length, 2);
});
test("五線譜の長さを優先し、タイの後ろも数える", () => {
  const n = (x, s) => ({ x, s, f: 0 }), ns = [n(0.1, 0), n(0.14, 1), n(0.17, 0), n(0.2, 1)];
  const on = [{ x: 0.1, v: 1 }, { x: 0.14, v: 0.5 }, { x: 0.17, v: 0.5 }, { x: 0.2, v: 1 }, { x: 0.25, v: 1 }];
  assert.deepEqual(T.measure(ns, 0.3, 4, 0.006, on).cols.map(c => c.t), [0, 1, 1.5, 2]);
  const six = T.measure([0, 1, 2, 3, 4, 5].map(i => n(0.1 + i * 0.03, i % 3)), 0.28, 2, 0.006, [0, 1, 2, 3, 4, 5].map(i => ({ x: 0.1 + i * 0.03, v: 0.5 })), true);
  assert.deepEqual(six.cols.map(c => +(c.t * 3).toFixed(2)), [0, 1, 2, 3, 4, 5]);
});

test("連桁を読み落として全部4分音符に見えても、等間隔なら8分音符にする", () => {
  const xs = [0, 1, 2, 3, 4, 5, 6, 7], ns = xs.map(i => ({ x: 0.1 + i * 0.02, s: i % 6, f: 0 }));
  assert.deepEqual(T.measure(ns, 0.27, 4, 0.006, ns.map(n => ({ x: n.x, v: 1 }))).cols.map(c => c.t), xs.map(i => i / 2));
});

test("五線譜の長さから拍数を推測する", () => {
  const b = (...v) => v.map((v, i) => ({ x: i, v }));
  assert.equal(T.guessBeats([b(.5, .5, .5, .5, .5, .5), b(1, 1, 1), b(.5, .5, 1, 1), b(.25, .25, .5, 1.5)]), 3);
  assert.equal(T.guessBeats([b(1, 1), b(1, 1, 1), b(.5, .5)]), 0);
});
