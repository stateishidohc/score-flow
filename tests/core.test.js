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
// marks: [小節番号, 記号]。1段4小節
const marked = (...ms) => {
  const o = song(); ms.forEach(([bar, type]) => { const s = o.systems[(bar - 1) >> 2]; (s.marks = s.marks || []).push({ type, x: ((bar - 1) % 4 + 0.5) / 4 }); }); return o;
};
const ord = (...ms) => C.songOrder(marked(...ms)).order;

test("繰り返し記号と1番・2番かっこ", () => {
  assert.deepEqual(ord([4, "repEnd"]), [r(1, 4), r(1, 12)]);
  const o = marked([3, "repStart"], [8, "end1"], [8, "repEnd"], [9, "end2"]);
  assert.deepEqual(C.songOrder(o).order, [r(1, 8), r(3, 7), r(9, 12)]);
  const { steps, totalBeats } = C.buildSteps(o);
  assert.deepEqual(steps.map(s => [s.sys, s.first, s.last]), [[0,0,3],[1,0,3],[0,2,3],[1,0,2],[2,0,3]]);
  assert.equal(totalBeats, 17 * 4);
  assert.deepEqual(ord([1, "repStart"], [4, "repEnd"], [5, "repStart"], [8, "repEnd"]), [r(1, 4), r(1, 8), r(5, 12)]);
  assert.deepEqual(ord([4, "end1"], [4, "repEnd"]), [r(1, 4), r(1, 3), r(5, 12)]);
});
test("D.C.・D.S.", () => {
  assert.deepEqual(ord([12, "dc"], [4, "fine"]), [r(1, 12), r(1, 4)]);
  assert.deepEqual(ord([3, "segno"], [12, "ds"], [6, "fine"]), [r(1, 12), r(3, 6)]);
  assert.deepEqual(ord([3, "segno"], [6, "toCoda"], [10, "ds"], [11, "coda"]), [r(1, 10), r(3, 6), r(11, 12)]);
  // 戻ったあとは繰り返さず、2番かっこへ進む
  const m = [[1, "repStart"], [4, "end1"], [4, "repEnd"], [5, "end2"], [8, "dc"], [6, "fine"]];
  assert.deepEqual(ord(...m), [r(1, 4), r(1, 3), r(5, 8), r(1, 3), r(5, 6)]);
  assert.deepEqual(C.songOrder({ ...marked(...m), repeatAfterJump: true }).order, [r(1, 4), r(1, 3), r(5, 8), r(1, 4), r(1, 3), r(5, 6)]);
});
test("記号が足りないときは知らせ、止まらない", () => {
  const a = C.songOrder(marked([10, "ds"])); assert.deepEqual(a.order, [r(1, 12)]); assert.equal(a.warnings.length, 1);
  assert.ok(C.songOrder(marked([3, "toCoda"], [8, "dc"])).warnings[0].includes("Coda"));
  const types = ["repStart", "repEnd", "end1", "end2", "segno", "coda", "toCoda", "fine", "dc", "ds"];
  for (let k = 0; k < 3000; k++) {
    const o = ord(...Array.from({ length: 6 }, () => [1 + Math.floor(Math.random() * 12), types[Math.floor(Math.random() * 10)]]));
    assert.ok(o.length && o.length < 40);
  }
});
test("小節線を直しても記号は同じ場所に残る", () => {
  const s = { ...sys(4), marks: [{ type: "ds", x: 0.9 }] };
  s.bars.splice(1, 1); assert.equal(C.measureAt(s, 0.9), 2);
});
test("手で指定した区間が優先される", () => assert.deepEqual(C.songOrder({ ...marked([4, "repEnd"]), order: [r(2, 5)] }).order, [r(2, 5)]));
test("PDFの文字から記号を拾う", () => {
  const S = [{ ...sys(4), top: 0, bottom: 0.3 }, { ...sys(4), top: 0.3, bottom: 0.6 }, { ...sys(4), top: 0.6, bottom: 1 }];
  const T = (str, x, y, w = 0.05) => ({ str, x, y, w, h: 0.02 });
  const got = C.marksFromText([T("\uE047", 0.5, 0.05, 0.02), T("To Coda", 0.6, 0.35), T("\uE048", 0.66, 0.35, 0.02), T("D", 0.85, 0.55, 0.01), T(".S. al Coda", 0.86, 0.55, 0.1), T("\uE048", 0.02, 0.65, 0.02), T("Finest hour", 0.2, 0.1)], S);
  assert.deepEqual(got.map(m => [m.sys, m.type]), [[0, "segno"], [1, "toCoda"], [1, "ds"], [2, "coda"]]);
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
