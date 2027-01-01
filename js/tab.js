/* TAB譜の数字の読み取りと、リズムの推定 (DOM非依存) */
(function (root) {
  "use strict";
  const N = 16, IN = N * N + 2;

  /* ===== 数字の切り出し ===== */
  // 6本の線の、場所ごとの上下のずれを追う(紙の湾曲対策)
  function trackLines(bin, w, h, top, gap, x0, x1) {
    const win = Math.max(20, Math.round(gap * 5)), reach = Math.round(gap * 0.4), offs = [];
    let prev = 0;
    for (let a = x0; a < x1; a += win) {
      const b = Math.min(x1, a + win); let best = prev, bs = -1;
      for (let d = -reach; d <= reach; d++) {
        let c = 0;
        for (let s = 0; s < 6; s++) { const y = Math.round(top + s * gap + d); if (y < 0 || y >= h) continue; for (let x = a; x < b; x += 2) c += bin[y * w + x]; }
        const sc = c - Math.abs(d - prev) * (b - a) * 0.03;
        if (sc > bs) { bs = sc; best = d; }
      }
      offs.push(best); prev = best;
    }
    return x => offs[Math.min(offs.length - 1, Math.max(0, Math.floor((x - x0) / win)))] || 0;
  }

  function glyphs(bin, w, h, staff) {
    const { top, gap, x0, x1 } = staff, off = trackLines(bin, w, h, top, gap, x0, x1);
    const at = (x, y) => y >= 0 && y < h && bin[y * w + x];
    // 線の太さ: 線上の縦の長さの中央値
    const runs = [];
    for (let s = 0; s < 6; s++) for (let x = x0; x < x1; x += 5) {
      const y = Math.round(top + s * gap + off(x)); if (!at(x, y)) continue;
      let a = y, b = y; while (at(x, a - 1) && y - a < gap) a--; while (at(x, b + 1) && b - y < gap) b++;
      runs.push(b - a + 1);
    }
    runs.sort((a, b) => a - b);
    const thick = runs.length ? runs[Math.floor(runs.length * 0.4)] : 1, half = Math.round(gap * 0.6), H = 2 * half + 1, W = x1 - x0;
    const out = [];
    for (let s = 0; s < 6; s++) {
      const band = new Uint8Array(W * H);
      // 線が横に長く続く所だけを線とみなす(「4」の横棒などを消さないため)
      const isLine = new Uint8Array(W), hw = Math.ceil(thick / 2);
      for (let i = 0, a = -1; i <= W; i++) {
        let on = 0;
        if (i < W) { const yc = Math.round(top + s * gap + off(x0 + i)); for (let d = -hw; d <= hw; d++) if (at(x0 + i, yc + d)) { on = 1; break; } }
        if (on && a < 0) a = i;
        if (!on && a >= 0) { if (i - a > gap * 1.3) isLine.fill(1, a, i); a = -1; }
      }
      for (let i = 0; i < W; i++) {
        const x = x0 + i, yc = Math.round(top + s * gap + off(x));
        for (let j = 0; j < H; j++) band[j * W + i] = at(x, yc - half + j) ? 1 : 0;
        // 線の消去: 線の太さ程度の短い縦の並びだけを消し、数字の線は残す
        for (let j = half - Math.ceil(thick / 2) - 1; j <= half + Math.ceil(thick / 2) + 1; j++) {
          if (!isLine[i] || !band[j * W + i]) continue;
          let a = j, b = j; while (a > 0 && band[(a - 1) * W + i]) a--; while (b < H - 1 && band[(b + 1) * W + i]) b++;
          if (b - a + 1 <= thick * 1.5 + 1) for (let k = a; k <= b; k++) band[k * W + i] = 0;
          j = b;
        }
        // 小節線・符尾の消去
        if (band[half * W + i]) {
          let a = yc, b = yc; while (at(x, a - 1)) a--; while (at(x, b + 1)) b++;
          if (b - a + 1 > gap * 2.1) for (let j = 0; j < H; j++) band[j * W + i] = 0;
        }
      }
      // 連結成分
      const seen = new Uint8Array(W * H), comps = [], stack = [];
      for (let p = 0; p < W * H; p++) {
        if (!band[p] || seen[p]) continue;
        const c = { a: W, b: 0, t: H, u: 0, n: 0, px: [] }; stack.push(p); seen[p] = 1;
        while (stack.length) {
          const q = stack.pop(), x = q % W, y = (q - x) / W;
          c.n++; c.px.push(q); if (x < c.a) c.a = x; if (x > c.b) c.b = x; if (y < c.t) c.t = y; if (y > c.u) c.u = y;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
            const r = Y * W + X; if (band[r] && !seen[r]) { seen[r] = 1; stack.push(r); }
          }
        }
        if (c.n >= 3) comps.push(c);
      }
      comps.sort((p, q) => p.a - q.a);
      // 線の消去で上下に割れた数字をつなぐ
      const merged = [];
      comps.forEach(c => {
        const m = merged[merged.length - 1];
        const ov = m ? Math.min(m.b, c.b) - Math.max(m.a, c.a) + 1 : 0;
        if (m && ov > 0.5 * Math.min(m.b - m.a + 1, c.b - c.a + 1) && Math.max(m.b, c.b) - Math.min(m.a, c.a) < gap * 1.3) {
          m.a = Math.min(m.a, c.a); m.b = Math.max(m.b, c.b); m.t = Math.min(m.t, c.t); m.u = Math.max(m.u, c.u); m.px = m.px.concat(c.px);
        } else merged.push({ ...c });
      });
      merged.forEach(c => {
        const ch = c.u - c.t + 1, cw = c.b - c.a + 1, cy = (c.t + c.u) / 2 - half;
        if (ch < gap * 0.5 || cw < gap * 0.08 || cw > gap * 2 || Math.abs(cy) > gap * 0.26) return;
        out.push({ s, a: c.a, b: c.b, t: c.t, u: c.u, px: c.px, W, x0, gap });
      });
    }
    return out;
  }

  function features(g, a = g.a, b = g.b) {
    const px = a === g.a && b === g.b ? g.px : g.px.filter(p => p % g.W >= a && p % g.W <= b);
    let t = 1e9, u = -1; a = 1e9; b = -1;
    if (!px.length) return new Float32Array(IN);
    px.forEach(p => { const x = p % g.W, y = (p - x) / g.W; if (x < a) a = x; if (x > b) b = x; if (y < t) t = y; if (y > u) u = y; });
    const ch = u - t + 1, cw = b - a + 1, map = new Uint8Array(cw * ch), f = new Float32Array(IN);
    px.forEach(p => { const x = p % g.W; map[((p - x) / g.W - t) * cw + x - a] = 1; });
    const k = Math.max(ch, cw) / N, ox = (cw - N * k) / 2, oy = (ch - N * k) / 2;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      let c = 0;
      for (let v = 0; v < 4; v++) for (let q = 0; q < 4; q++) {
        const x = Math.floor(ox + (i + (q + 0.5) / 4) * k), y = Math.floor(oy + (j + (v + 0.5) / 4) * k);
        if (x >= 0 && y >= 0 && x < cw && y < ch) c += map[y * cw + x];
      }
      f[j * N + i] = c / 16;
    }
    f[N * N] = cw / ch; f[N * N + 1] = ch / g.gap;
    return f;
  }

  /* ===== 分類器 (入力→中間層→11種類: 0〜9 とその他) ===== */
  let model = null;
  function setModel(m) { model = m; }
  function decode(o) {
    const un = (s, k) => { const b = typeof atob === "function" ? Uint8Array.from(atob(s), c => c.charCodeAt(0)) : new Uint8Array(Buffer.from(s, "base64")); return Float32Array.from(new Int8Array(b.buffer, b.byteOffset, b.length), v => v * k); };
    return { H: o.H, w1: un(o.w1, o.k1), b1: Float32Array.from(o.b1), w2: un(o.w2, o.k2), b2: Float32Array.from(o.b2) };
  }
  function classify(f) {
    const { H, w1, b1, w2, b2 } = model, h = new Float32Array(H), o = new Float64Array(11);
    for (let j = 0; j < H; j++) { let s = b1[j]; for (let i = 0; i < IN; i++) if (f[i]) s += f[i] * w1[j * IN + i]; h[j] = s > 0 ? s : 0; }
    let mx = -1e9, k = 0, z = 0;
    for (let c = 0; c < 11; c++) { let s = b2[c]; for (let j = 0; j < H; j++) s += h[j] * w2[c * H + j]; o[c] = s; if (s > mx) { mx = s; k = c; } }
    for (let c = 0; c < 11; c++) z += Math.exp(o[c] - mx);
    return { d: k, p: 1 / z };
  }

  // 段の先頭の「TAB」の文字と拍子記号の右端。数字と違い、線と線の中間にもインクがある
  function skipClef(bin, w, staff) {
    const { top, gap, x0, x1 } = staff, lim = Math.min(x1, Math.round(x0 + gap * 9));
    const rowInk = (x, c, r) => { for (let y = Math.round(c - r); y <= Math.round(c + r); y++) if (bin[y * w + x]) return 1; return 0; };
    const col = x => { let m = 0, any = 0; for (let k = 0; k < 5; k++) { const c = top + (k + 0.5) * gap; if (rowInk(x, c, gap * 0.07)) m |= 1 << k; if (rowInk(x, c, gap * 0.28)) any = 1; } return { m, any }; };
    let x = Math.round(x0 + gap * 0.35), end = x0, first = true;
    while (x < lim) {
      while (x < lim && !col(x).any) x++;
      if (x >= lim || (first && x > x0 + gap * 2)) break;
      const a = x, n = [0, 0, 0, 0, 0]; let blank = 0;
      for (; x < lim && blank < gap * 0.25; x++) { const c = col(x); blank = c.any ? 0 : blank + 1; for (let k = 0; k < 5; k++) if (c.m >> k & 1) n[k]++; }
      const spaces = n.filter(v => v >= gap * 0.14).length, width = x - blank - a;
      if (width < gap * 0.3 || spaces < (first ? 2 : 4)) break;
      end = x - blank + gap * 0.15; first = false;
    }
    return end;
  }

  // 返り値: [{ x(画素), s(0=1弦), f(フレット), p(確からしさ) }]
  function readStaff(bin, w, h, staff) {
    const { gap } = staff, digits = [], from = skipClef(bin, w, staff) - staff.x0;
    glyphs(bin, w, h, staff).forEach(g => {
      if (g.a < from) return;
      const cw = g.b - g.a + 1, ch = g.u - g.t + 1;
      let one = classify(features(g));
      if (cw > ch * 0.85) { // 2つの数字がくっついている場合
        let best = null;
        for (let x = g.a + Math.round(cw * 0.25); x <= g.a + Math.round(cw * 0.7); x++) {
          const l = classify(features(g, g.a, x)), r = classify(features(g, x + 1, g.b)), p = Math.min(l.p, r.p);
          if ((l.d === 1 || l.d === 2) && r.d < 10 && (!best || p > best.p)) best = { l, r, x, p };
        }
        if (best && best.p > 0.7 && (one.d === 10 || one.p < best.p)) {
          digits.push({ s: g.s, a: g.a, b: best.x, ...best.l }, { s: g.s, a: best.x + 1, b: g.b, ...best.r }); return;
        }
      }
      if (one.d < 10) digits.push({ s: g.s, a: g.a, b: g.b, ...one });
    });
    digits.sort((p, q) => p.s - q.s || p.a - q.a);
    const out = [];
    for (let i = 0; i < digits.length; i++) {
      const p = digits[i], q = digits[i + 1];
      if (q && q.s === p.s && q.a - p.b < gap * 0.38 && (p.d === 1 || p.d === 2) && p.d * 10 + q.d <= 24) {
        out.push({ x: staff.x0 + (p.a + q.b) / 2, s: p.s, f: p.d * 10 + q.d, p: Math.min(p.p, q.p) }); i++;
      } else out.push({ x: staff.x0 + (p.a + p.b) / 2, s: p.s, f: p.d, p: p.p });
    }
    return out.sort((p, q) => p.x - q.x);
  }

  // PDFに文字として入っている数字から読む。単位はすべて画素
  function readText(items, staff) {
    const out = [], { top, gap, x0, x1 } = staff;
    items.forEach(t => {
      if (!/^\d{1,2}$/.test(t.str) || +t.str > 24 || t.x < x0 || t.x > x1) return;
      const k = (t.y - top) / gap, s = Math.round(k);
      if (s >= 0 && s < 6 && Math.abs(k - s) < 0.36 && t.h < gap * 2) out.push({ x: t.x, s, f: +t.str, p: 1 });
    });
    return out.sort((p, q) => p.x - q.x);
  }

  /* ===== リズム =====
     notes: { x, s, f, d?(長さ), r?(小節頭の休み) } の x がほぼ同じものを1つの和音(列)にまとめる */
  function columns(notes, tol) {
    const cols = [];
    [...notes].sort((a, b) => a.x - b.x).forEach(n => {
      const c = cols[cols.length - 1];
      if (c && n.x - c.x < tol && !c.notes.some(m => m.s === n.s)) { c.notes.push(n); c.x = c.notes.reduce((a, m) => a + m.x, 0) / c.notes.length; }
      else cols.push({ x: n.x, notes: [n] });
    });
    return cols;
  }

  const U = 12, DUR = [3, 6, 9, 12, 18, 24, 36, 48, 4, 8]; // 1拍=12。4,8 は3連符
  // 音符の間隔は長さの約0.6乗に比例して刷られる、という浄書の慣習を使って長さを推定する
  function guess(xs, end, beats) {
    const n = xs.length, T = Math.round(beats * U); if (!n) return [];
    const gaps = xs.map((x, i) => Math.max(1e-6, (i + 1 < n ? xs[i + 1] : end) - x));
    const mean = gaps.reduce((a, b) => a + b, 0) / n;
    const lg = gaps.map(Math.log), ld = DUR.map(d => 0.6 * Math.log(d)), K = DUR.length, S = (T + 1) * K;
    let best = null;
    for (let e = -8; e <= 8; e++) {
      const lu = Math.log(mean) + e * 0.15 - 0.6 * Math.log(T / n), layers = [];
      let cost = new Float64Array(S).fill(Infinity); cost[0] = 0;
      for (let i = 0; i < n; i++) { // 状態 = (小節内の位置, 直前の長さ)
        const next = new Float64Array(S).fill(Infinity), from = new Int32Array(S);
        for (let st = 0; st < S; st++) {
          if (cost[st] === Infinity) continue;
          const pos = Math.floor(st / K), last = st % K, q = pos % U;
          for (let k = 0; k < K; k++) {
            const d = DUR[k], end_ = pos + d, tri = k > 7;
            if (end_ > T || (i === n - 1 && end_ !== T) || (tri ? q % 4 : q % 3)) continue;
            const r = lg[i] - lu - ld[k];
            let c = cost[st] + r * r * (i === n - 1 ? 2 : 6) + (tri ? 0.05 : 0);
            if (i && k !== last) c += 0.14; // 同じ長さが続きやすい
            if (d >= U && q) c += 0.2;
            if (d >= 6 && !tri && q % 6) c += 0.35;
            if (d === 9 && q) c += 0.2;
            const to = end_ * K + k; if (c < next[to]) { next[to] = c; from[to] = st; }
          }
        }
        layers.push(from); cost = next;
      }
      for (let k = 0; k < K; k++) {
        let st = T * K + k; const c = cost[st]; if (c === Infinity || (best && c >= best.c)) continue;
        const ds = []; for (let i = n - 1; i >= 0; i--) { ds.unshift(DUR[st % K] / U); st = layers[i][st]; }
        best = { c, ds };
      }
    }
    return best ? best.ds : xs.map(() => beats / n); // 装飾音などで収まらないときは等分
  }

  // 1小節分の発音。手で直した長さ(d)がそろっていればそれを使う
  function measure(notes, end, beats, tol) {
    const cols = columns(notes, tol), set = cols.length && cols.every(c => c.notes.some(n => n.d > 0));
    const ds = set ? cols.map(c => c.notes.find(n => n.d > 0).d) : guess(cols.map(c => c.x), end, beats);
    const rest = set && cols[0].notes.reduce((a, n) => Math.max(a, n.r || 0), 0) || 0;
    let t = rest;
    cols.forEach((c, i) => { c.t = t; c.d = ds[i]; t += ds[i]; });
    return { cols, rest, total: t, set: !!set };
  }

  const TUNINGS = { // 1弦→6弦
    "標準": [64, 59, 55, 50, 45, 40], "半音下げ": [63, 58, 54, 49, 44, 39], "1音下げ": [62, 57, 53, 48, 43, 38], "ドロップD": [64, 59, 55, 50, 45, 38],
    "DADGAD": [62, 57, 55, 50, 45, 38], "オープンG": [62, 59, 55, 50, 43, 38], "オープンD": [62, 57, 54, 50, 45, 38],
  };

  const api = { IN, glyphs, features, classify, setModel, decode, readStaff, readText, columns, guess, measure, TUNINGS };
  if (typeof module !== "undefined") module.exports = api; else root.Tab = api;
})(typeof self !== "undefined" ? self : this);
