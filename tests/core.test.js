// node --test tests/
const test = require("node:test"), assert = require("node:assert");
const C = require("../js/core.js");
const sys = n => ({ bars: Array.from({ length: n + 1 }, (_, i) => i / n) });
const song = o => ({ systems: [sys(4), sys(4), sys(4)], beats: 4, ...o });
const r = (from, to) => ({ from, to });

test("通し演奏", () => {
  const { steps, totalBeats } = C.buildSteps(song());
  assert.deepEqual(steps.map(s => s.sys), [0, 1, 2]);
  assert.equal(totalBeats, 48);
});
test("段の途中へ戻る繰り返し(1番・2番かっこ)", () => {
  const order = C.addRepeat(null, 12, 3, 8, 8);
  assert.deepEqual(order, [r(1, 8), r(3, 7), r(9, 12)]);
  const { steps, totalBeats } = C.buildSteps(song({ order }));
  assert.deepEqual(steps.map(s => [s.sys, s.first, s.last]), [[0,0,3],[1,0,3],[0,2,3],[1,0,2],[2,0,3]]);
  assert.equal(totalBeats, 17 * 4);
});
test("D.S. al Coda", () => {
  assert.deepEqual(C.addJump(null, 12, 10, 3, 6, 11), [r(1, 10), r(3, 6), r(11, 12)]);
  assert.equal(C.addJump(null, 12, 3, 10, 6), null);
});
test("弱起と変拍子", () => {
  const { steps, totalBeats } = C.buildSteps(song({ barBeats: [{ bar: 1, beats: 1 }, { bar: 6, beats: 2 }] }));
  assert.equal(totalBeats, 48 - 3 - 2);
  assert.equal(steps[1].start, 13);
});
test("弾いている段は動かず、次の段は遅くとも段の3割までに見える", () => {
  for (const slots of [2, 3, 4, 5]) for (const count of [1, 3, 7, 20]) {
    for (let k = 0; k < count; k++) {
      const a = C.slotSteps(count, slots, k, 0, 0.3), b = C.slotSteps(count, slots, k, 0.3, 0.3);
      assert.equal(a.indexOf(k), k % slots); assert.equal(b.indexOf(k), k % slots);
      if (k + 1 < count) assert.ok(b.includes(k + 1));
      if (slots > 2 && k + 1 < count) assert.ok(a.includes(k + 1));
      if (k + 1 < count) { // 段が切り替わる瞬間には何も差し替わらない
        assert.deepEqual(C.slotSteps(count, slots, k, 0.99, 0.3), C.slotSteps(count, slots, k + 1, 0, 0.3));
      }
    }
  }
});
