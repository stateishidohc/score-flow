/* 画面に依存しない処理: 演奏順の展開・スロット割り当て・画像からの段検出 */
(function (root) {
  "use strict";

  /* ===== 演奏順 ===== */
  // 段の bars は小節の境界 x (0..1)。小節数 = bars.length - 1
  function listBars(systems) {
    const out = [];
    systems.forEach((s, si) => {
      for (let i = 0; i < s.bars.length - 1; i++) out.push({ sys: si, idx: i });
    });
    return out;
  }

  function normalizeOrder(order, total) {
    if (!total) return [];
    const src = order && order.length ? order : [{ from: 1, to: total }];
    return src
      .map(r => ({ from: Math.max(1, Math.round(r.from)), to: Math.min(total, Math.round(r.to)) }))
      .filter(r => r.from <= r.to);
  }

  // 演奏順を「段の中で連続する小節のまとまり(step)」へ展開する
  function buildSteps(song) {
    const bars = listBars(song.systems);
    const special = {};
    (song.barBeats || []).forEach(b => { if (b.beats > 0) special[b.bar] = b.beats; });
    const steps = [];
    let beat = 0;
    normalizeOrder(song.order, bars.length).forEach(r => {
      let cur = null; // 区間が変わったら必ず新しい step にする
      for (let n = r.from; n <= r.to; n++) {
        const b = bars[n - 1];
        const len = special[n] || song.beats;
        if (!cur || cur.sys !== b.sys) {
          cur = { sys: b.sys, first: b.idx, last: b.idx, start: beat, beats: 0, measures: [] };
          steps.push(cur);
        }
        cur.last = b.idx;
        cur.measures.push({ num: n, idx: b.idx, start: beat, beats: len });
        cur.beats += len;
        beat += len;
      }
    });
    return { steps, totalBeats: beat };
  }

  // 1番/2番かっこ対応の繰り返し。ending1 は1番かっこの最初の小節(なければ null)
  function addRepeat(order, total, from, to, ending1) {
    const list = normalizeOrder(order, total);
    const i = list.findIndex(r => r.from <= from && to <= r.to);
    if (i < 0 || from > to || (ending1 && (ending1 <= from || ending1 > to))) return null;
    const r = list[i];
    const parts = [{ from: r.from, to }, { from, to: ending1 ? ending1 - 1 : to }];
    if (to < r.to) parts.push({ from: to + 1, to: r.to });
    list.splice(i, 1, ...parts);
    return list;
  }

  // D.C./D.S.: jump の小節の後に back へ戻り、until まで弾いて coda(あれば)から最後まで
  function addJump(order, total, jump, back, until, coda) {
    const list = normalizeOrder(order, total);
    let i = -1;
    list.forEach((r, k) => { if (r.from <= jump && jump <= r.to) i = k; });
    if (i < 0 || back < 1 || back > jump || until < back || until > total) return null;
    if (coda && (coda < 1 || coda > total)) return null;
    const out = list.slice(0, i).concat({ from: list[i].from, to: jump }, { from: back, to: until });
    if (coda) out.push({ from: coda, to: total });
    return out;
  }

  /* ===== 譜めくり ===== */
  function locate(steps, beat) {
    let c = 0;
    while (c < steps.length - 1 && beat >= steps[c + 1].start) c++;
    const s = steps[c];
    const p = Math.min(1, Math.max(0, (beat - s.start) / s.beats));
    let m = 0;
    while (m < s.measures.length - 1 && beat >= s.measures[m + 1].start) m++;
    return { step: c, progress: p, measure: m };
  }

  // 弾いている段は動かさず、弾き終えた場所だけを先の段に差し替える。
  // 戻り値: 場所(slot)ごとに表示する step 番号(-1 は空)
  function slotSteps(count, slots, step, progress, swapAt) {
    const out = new Array(slots).fill(-1);
    if (count <= slots) { for (let i = 0; i < count; i++) out[i] = i; return out; }
    const first = step > 0 && progress < swapAt ? step - 1 : step;
    for (let k = first; k < first + slots; k++) if (k < count) out[k % slots] = k;
    // 終わり近くは空けずに、弾き終えた段を残す
    for (let i = 0; i < slots; i++) {
      if (out[i] < 0) { let k = count - 1; while (k % slots !== i) k--; out[i] = k; }
    }
    return out;
  }

  /* ===== 画像解析 ===== */
  // 影のある写真でも効くよう、周囲の明るさと比べて二値化する
  function binarize(gray, w, h) {
    const W = w + 1, integ = new Float64Array(W * (h + 1));
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) {
        row += gray[y * w + x];
        integ[(y + 1) * W + x + 1] = integ[y * W + x + 1] + row;
      }
    }
    const r = Math.max(8, Math.round(w / 50)), out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
        const mean = (integ[y1 * W + x1] - integ[y0 * W + x1] - integ[y1 * W + x0] + integ[y0 * W + x0]) / ((x1 - x0) * (y1 - y0));
        out[y * w + x] = gray[y * w + x] < mean * 0.86 - 2 ? 1 : 0;
      }
    }
    return out;
  }

  // 傾き(度)。行方向の濃淡差が最も大きくなる角度を探す。補正は -angle の回転
  function estimateSkew(bin, w, h) {
    const pts = [];
    for (let y = 0; y < h; y++) for (let x = (y * 7) % 3; x < w; x += 3) if (bin[y * w + x]) pts.push(x, y);
    if (pts.length < 200) return 0;
    const score = deg => {
      const t = Math.tan(deg * Math.PI / 180), pad = Math.ceil(Math.abs(t) * w) + 2;
      const acc = new Float64Array(h + 2 * pad);
      for (let i = 0; i < pts.length; i += 2) acc[Math.round(pts[i + 1] - pts[i] * t) + pad]++;
      let s = 0;
      for (let i = 0; i < acc.length; i++) s += acc[i] * acc[i];
      return s;
    };
    let best = 0, bs = score(0) * 1.01; // わずかな差なら補正しない
    for (let d = -4; d <= 4.001; d += 0.2) { const s = score(d); if (s > bs) { bs = s; best = d; } }
    const c = best;
    for (let d = c - 0.2; d <= c + 0.201; d += 0.05) { const s = score(d); if (s > bs) { bs = s; best = d; } }
    return Math.abs(best) < 0.04 ? 0 : best;
  }

  function findStaves(bin, w, h) {
    const prof = new Float64Array(h);
    for (let y = 0; y < h; y++) { let c = 0; for (let x = 0; x < w; x++) c += bin[y * w + x]; prof[y] = c / w; }
    // わずかな湾曲で線が2行に分かれるため、隣の行も合わせて見る
    const sm = prof.map((v, y) => v + 0.6 * Math.max(prof[y - 1] || 0, prof[y + 1] || 0));
    const lines = [];
    for (let y = 0; y < h; y++) {
      if (sm[y] < 0.3) continue;
      let e = y, best = y;
      while (e < h && sm[e] >= 0.3) { if (sm[e] > sm[best]) best = e; e++; }
      if (e - y <= Math.max(8, w * 0.012)) lines.push(best);
      y = e;
    }
    const staves = [];
    let i = 0;
    while (i < lines.length - 3) {
      const g0 = lines[i + 1] - lines[i];
      let j = i + 1;
      if (g0 >= 3 && g0 <= w * 0.03) {
        const tol = Math.max(1.6, g0 * 0.25);
        while (j < lines.length - 1 && j - i < 5 && Math.abs(lines[j + 1] - lines[j] - g0) <= tol) j++;
      }
      if (j - i >= 3) { staves.push({ top: lines[i], bottom: lines[j], n: j - i + 1 }); i = j + 1; }
      else i++;
    }
    return staves;
  }

  // 縦線が y0..y1 をほぼ途切れず貫く列 (±1px のずれは許す)
  function fullColumns(bin, w, y0, y1, ratio) {
    const cols = [], len = y1 - y0 + 1;
    for (let x = 1; x < w - 1; x++) {
      let c = 0;
      for (let y = y0; y <= y1; y++) { const p = y * w + x; if (bin[p] || bin[p - 1] || bin[p + 1]) c++; }
      if (c >= len * ratio) cols.push(x);
    }
    return cols;
  }

  function touchesLine(bin, w, y, x) {
    const n = Math.round(w * 0.05);
    const run = dir => {
      let c = 0;
      for (let k = 1; k <= n; k++) {
        const p = y * w + x + dir * k;
        if (x + dir * k >= 0 && x + dir * k < w && (bin[p] || bin[p - w] || bin[p + w])) c++;
      }
      return c >= n * 0.85;
    };
    return run(1) || run(-1);
  }

  function detectSystems(bin, w, h) {
    const staves = findStaves(bin, w, h);
    if (!staves.length) return [];
    const groups = [];
    staves.forEach(s => {
      const g = groups[groups.length - 1];
      const prev = g && g[g.length - 1];
      let join = false;
      if (prev && s.top - prev.bottom < w * 0.2) {
        const tabPair = g.length === 1 && prev.n === 5 && s.n === 6;
        // 紙の縁の影を連結線と誤認しないよう、両方の譜表の線に接する縦線だけを見る
        join = tabPair || fullColumns(bin, w, prev.bottom + 1, s.top - 1, 0.95)
          .some(x => touchesLine(bin, w, prev.bottom, x) && touchesLine(bin, w, s.top, x));
      }
      if (join) g.push(s); else groups.push([s]);
    });

    const ink = new Float64Array(h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) ink[y] += bin[y * w + x];
    // 段と段の間の余白のうち、中央に近く広いところで切る
    const cutBetween = (a, b) => {
      const mid = (a + b) / 2, half = (b - a) / 2;
      let best = mid, bs = 0;
      for (let y = a; y <= b; y++) {
        if (ink[y] > w * 0.002) continue;
        let e = y; while (e <= b && ink[e] <= w * 0.002) e++;
        const c = (y + e) / 2, sc = (e - y) * (1.1 - Math.abs(c - mid) / half);
        if (sc > bs) { bs = sc; best = c; }
        y = e;
      }
      return best;
    };
    const sys = groups.map(g => ({ g, t: g[0].top, b: g[g.length - 1].bottom }));
    const cuts = [];
    for (let i = 0; i < sys.length - 1; i++) cuts.push(cutBetween(sys[i].b + 1, sys[i + 1].t - 1));
    const gaps = cuts.map((_, i) => sys[i + 1].t - sys[i].b).sort((a, b) => a - b);
    const edge = gaps.length ? gaps[gaps.length >> 1] * 0.6 : w * 0.06;

    return sys.map((s, i) => {
      let top = i ? cuts[i - 1] : s.t - edge, bottom = i < cuts.length ? cuts[i] : s.b + edge;
      top = Math.max(0, top, s.t - w * 0.13); bottom = Math.min(h, bottom, s.b + w * 0.1);
      return { top: top / h, bottom: bottom / h, bars: detectBars(bin, w, s.g) };
    });
  }

  function detectBars(bin, w, group) {
    // 左右の端: 五線の線上で最初と最後に黒が続く位置
    const st = group[0];
    const cover = new Uint8Array(w);
    for (let x = 0; x < w; x++) for (let d = -2; d <= 2; d++) {
      if (bin[Math.max(0, st.bottom + d) * w + x] || bin[Math.max(0, st.top + d) * w + x]) { cover[x] = 1; break; }
    }
    const run = Math.round(w * 0.03);
    let x0 = 0, x1 = w - 1;
    const solid = (a, dir) => { let c = 0; for (let k = 0; k < run; k++) c += cover[a + dir * k] || 0; return c >= run * 0.95; };
    while (x0 < w - run && !(cover[x0] && solid(x0, 1))) x0++;
    while (x1 > run && !(cover[x1] && solid(x1, -1))) x1--;
    if (x1 - x0 < w * 0.1) { x0 = Math.round(w * 0.05); x1 = Math.round(w * 0.95); }

    let cols = null;
    group.forEach(g => {
      const set = new Set();
      fullColumns(bin, w, g.top, g.bottom, 0.96).forEach(x => { set.add(x); set.add(x - 1); set.add(x + 1); });
      cols = cols ? cols.filter(x => set.has(x)) : [...set].sort((a, b) => a - b);
    });
    const xs = [];
    cols.forEach(x => { // 複縦線・反復記号は1本にまとめる
      const l = xs[xs.length - 1];
      if (l && x - l.b < w * 0.022) l.b = x; else xs.push({ a: x, b: x });
    });
    let inner = xs.map(l => (l.a + l.b) / 2).filter(x => x > x0 + w * 0.015 && x < x1 - w * 0.03);
    // 音部記号の直後の反復開始線は小節の始まりとみなす
    if (inner.length && inner[0] - x0 < w * 0.075) x0 = inner.shift();
    return [x0, ...inner, x1].map(x => x / w);
  }

  const api = { listBars, normalizeOrder, buildSteps, addRepeat, addJump, locate, slotSteps, binarize, estimateSkew, detectSystems };
  if (typeof module !== "undefined") module.exports = api; else root.Core = api;
})(typeof self !== "undefined" ? self : this);
