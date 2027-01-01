const test = require("node:test"), assert = require("node:assert"), Staff = require("../js/staff.js");
const bars = [0, 0.5, 1], sys = (heads, notes) => ({ bars, heads, notes, on: heads.map(h => ({ x: h.x, v: 1 })), headGap: 0.01, tabGap: 0.012, key: 1 });
test("五線の段の番号から実音を求める(ギターは記譜の1オクターブ下)", () => {
  assert.deepStrictEqual([0, 2, 7, -2, -7].map(Staff.natural), [52, 55, 64, 48, 40]);
});
test("調号と、小節の中だけ効く臨時記号", () => {
  const s = sys([{ x: 0.1, k: 8 }, { x: 0.2, k: 8, a: 0 }, { x: 0.3, k: 8 }, { x: 0.6, k: 8 }]);
  assert.deepStrictEqual(Staff.pitch(s, 1).map(h => h.m), [66, 65, 65, 66]);
  assert.deepStrictEqual([-1, -2].map(k => Staff.keyAlt(k, 4)), [-1, -1]);
});
test("TABの読み違いは、同じ弦のまま五線譜の音に直して要確認にする", () => {
  const ks = [7, 9, 10, 11, 9, 7, 10, 11], fs = [0, 3, 5, 7, 3, 0, 5, 7], x = i => 0.05 + i * 0.06;
  const s = sys(ks.map((k, i) => ({ x: x(i), k, v: 1 })), fs.map((f, i) => ({ x: x(i), s: 0, f: i === 3 ? 1 : f })));
  const r = Staff.fuse([s]);
  assert.strictEqual(r.tuning, "標準"); assert.deepStrictEqual(s.notes.map(n => n.f), fs); assert.strictEqual(s.notes[3].q, 1); assert.ok(!s.notes[0].q);
});
test("五線だけの段は弦とフレットを割り当て、タイの続きは弾き直さない", () => {
  const s = sys([{ x: 0.1, k: 9, v: 1 }, { x: 0.1, k: -5, v: 1 }, { x: 0.3, k: 9, v: 1, tie: 1 }, { x: 0.6, k: 5, v: 1 }], []);
  Staff.fuse([s]); assert.deepStrictEqual(s.notes.map(n => [n.s, n.f]), [[0, 3], [5, 3], [1, 1]]);
});
