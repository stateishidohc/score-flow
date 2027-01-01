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
      if (one.d < 10) digits.push({ s: g.s, a: g.a, b: g.b, g, ...one });
    });
    digits.sort((p, q) => p.s - q.s || p.a - q.a);
    // 線を消したときに左右へ割れた数字(4など)は、つないだ形で判定し直す
    for (let i = 0; i + 1 < digits.length; i++) {
      const p = digits[i], q = digits[i + 1], d = (q.a + q.b - p.a - p.b) / 2; if (p.s !== q.s || d > gap * 0.6 || !p.g || !q.g || p.g === q.g) continue;
      const two = (p.d === 1 || p.d === 2) && p.d * 10 + q.d <= 24, u = classify(features({ ...p.g, px: p.g.px.concat(q.g.px), a: p.a, b: q.b }));
      if (two && !(u.d === 4 && u.p > 0.9 && d < gap * 0.5)) continue;
      digits.splice(i, 2, u.d < 10 && u.p > 0.5 ? { ...p, b: q.b, ...u } : p.p > q.p ? p : q); i--;
    }
    const out = [];
    for (let i = 0; i < digits.length; i++) {
      const p = digits[i], q = digits[i + 1];
      if (q && q.s === p.s && q.a - p.b < gap * 0.38 && (p.d === 1 || p.d === 2) && p.d * 10 + q.d <= 24) {
        out.push({ x: staff.x0 + (p.a + q.b) / 2, s: p.s, f: p.d * 10 + q.d, p: Math.min(p.p, q.p) }); i++;
      } else out.push({ x: staff.x0 + (p.a + p.b) / 2, s: p.s, f: p.d, p: p.p });
    }
    return out.sort((p, q) => p.x - q.x);
  }

  // 丸で囲まれた数字(伸ばす音など)。丸の左右の線を「1」などと読んだものを取り除く
  function dropRings(bin, w, h, staff, notes) {
    const { top, gap } = staff, off = trackLines(bin, w, h, top, gap, staff.x0, staff.x1);
    const ring = n => {
      const cy = top + n.s * gap + off(Math.round(n.x)), D = 32;
      for (let ex = -0.12; ex <= 0.121; ex += 0.06) for (let ey = -0.12; ey <= 0.121; ey += 0.06) for (let r = 0.7; r <= 1.1; r += 0.05) {
        let c = 0, clear = 0;
        for (let k = 0; k < D; k++) {
          const a = k * 2 * Math.PI / D, hit = q => { const x = Math.round(n.x + (ex + q * Math.cos(a)) * gap), y = Math.round(cy + (ey + q * Math.sin(a)) * gap); return x >= 0 && x < w && y >= 0 && y < h && bin[y * w + x]; };
          if (hit(r) || hit(r + 0.05)) c++; if (!hit(r + 0.3)) clear++;
        }
        if (c >= D * 0.92 && clear >= D * 0.5) return true;
      }
      return false;
    };
    const rings = notes.filter(ring); rings.forEach(n => { n.ring = true; });
    return notes.filter(n => rings.includes(n) || !rings.some(o => o.s === n.s && Math.abs(o.x - n.x) < gap * 1.3));
  }

  // 同じ弦・同じフレットが弧で結ばれていれば、後ろはタイ(伸ばすだけ)なので弾き直さない
  function dropTies(bin, w, h, staff, notes) {
    const { top, gap } = staff, off = trackLines(bin, w, h, top, gap, staff.x0, staff.x1), last = new Map(), out = [];
    const lines = (x, y) => Math.abs((y - top - off(x)) / gap - Math.round((y - top - off(x)) / gap)) < 0.22;
    const arc = (p, n) => { // 2つの数字の間に、細くて山なり(谷なり)の線が続いているか
      const a = Math.round(p.x + gap * 0.45), b = Math.round(n.x - gap * 0.45), len = b - a; if (len < gap * 0.6 || len > gap * 14) return false;
      for (const dir of [-1, 1]) {
        let best = 0; const pts = [];
        for (let x = a; x <= b; x++) {
          const yc = top + n.s * gap + off(x); let hit = null;
          for (let t = gap * 0.45; t <= gap * 2.3 && hit === null; t++) {
            const y = Math.round(yc + dir * t); if (y < 1 || y >= h - 1) break;
            if (!bin[y * w + x] || lines(x, y)) continue;
            let u = y, v = y; while (u > 0 && bin[(u - 1) * w + x]) u--; while (v < h - 1 && bin[(v + 1) * w + x]) v++;
            if (v - u + 1 <= gap * 0.6) hit = (u + v) / 2 - yc;
          }
          if (hit !== null) { best++; pts.push([x, hit * dir]); }
        }
        if (best < len * 0.5) continue;
        const avg = (f, t) => { const q = pts.slice(Math.floor(pts.length * f), Math.ceil(pts.length * t)); return q.reduce((c, v) => c + v[1], 0) / q.length; };
        const m = avg(0.35, 0.65), l = avg(0, 0.12), r = avg(0.88, 1);
        if (m > l + gap * 0.06 && m > r + gap * 0.06) return true;
      }
      return false;
    };
    notes.forEach(n => { const p = last.get(n.s); last.set(n.s, n); if (!(p && (p.f === n.f || n.ring) && arc(p, n))) out.push(n); });
    return out;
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

  /* ===== 五線譜: 音を出す位置と長さの手がかり =====
     黒い符頭を探し、符尾・連桁・旗・付点から長さ(4分音符=1)を読む。音の高さは使わない。
     staff: { top(第5線), gap, x0, x1, y1(この行より上だけを見る) } 返り値: [{ x, v(長さ。不明なら0) }] */
  function readOnsets(bin, w, h, staff) {
    const { top, gap: g, x0, x1 } = staff, at = (x, y) => x >= 0 && x < w && y >= 0 && y < h ? bin[y * w + x] : 0;
    // 傾いた楕円がほぼ塗りつぶされている所 = 黒い符頭
    const pts = [], ca = Math.cos(0.38), sa = Math.sin(0.38);
    for (let y = -Math.ceil(g / 2); y <= g / 2; y++) for (let x = -Math.ceil(g * 0.6); x <= g * 0.6; x++) { const u = (x * ca - y * sa) / (g * 0.5), v = (x * sa + y * ca) / (g * 0.34); if (u * u + v * v <= 1) pts.push([x, y]); }
    const cand = [], lim = pts.length * 0.06, yA = Math.max(0, Math.round(top - g * 5)), yB = Math.min(h - 1, Math.round(staff.y1));
    for (let y = yA; y < yB; y++) for (let x = Math.round(x0); x < x1; x++) {
      if (!bin[y * w + x]) continue;
      let miss = 0; for (let k = 0; k < pts.length && miss <= lim; k++) if (!at(x + pts[k][0], y + pts[k][1])) miss++;
      if (miss <= lim) cand.push({ x, y, miss });
    }
    cand.sort((p, q) => p.miss - q.miss);
    const heads = [];
    cand.forEach(c => { // 近い候補の平均を中心にする
      const o = heads.find(v => Math.abs(v.x0 - c.x) < g * 0.75 && Math.abs(v.y0 - c.y) < g * 0.6);
      if (o) { o.sx += c.x; o.sy += c.y; o.n++; } else heads.push({ x0: c.x, y0: c.y, sx: c.x, sy: c.y, n: 1 });
    });
    heads.forEach(o => { o.x = o.sx / o.n; o.y = o.sy / o.n; });
    // 連桁を除く: 中心の少し上と下の両方で、同じ傾きに黒が長く続くもの
    const along = (o, dy, k) => {
      const on = d => { const y = Math.round(o.y + dy * g + k * d); return at(Math.round(o.x + d), y); }; if (!on(0)) return 0;
      let a = 0, b = 0; while (a < g * 3 && on(-a - 1)) a++; while (b < g * 3 && on(b + 1)) b++; return a + b;
    };
    const beam = o => { const q = (o.y - top) / g, e = q > -0.4 && q < 4.4 && Math.abs(q - Math.round(q)) < 0.3 ? 0.3 : 0.17; for (let k = -0.5; k <= 0.51; k += 0.05) if (Math.min(along(o, -e, k), along(o, e, k)) > g * (Math.abs(k) > 0.12 ? 2.7 : 1.9)) return true; // 急な傾きは、左右にずれた2度の符頭のことがある
 return false; };
    const kept = heads.filter(o => !beam(o));

    const stemOf = (o, dir) => { // dir: -1 上向き(右側), 1 下向き(左側)
      let best = null;
      for (let d = 0.3; d <= 0.95; d += 1 / g) {
        const x = Math.round(o.x - dir * d * g); let y = Math.round(o.y + dir * g * 0.35), gap = 0, last = y;
        while (gap <= 1 && Math.abs(y - o.y) < g * 9) { if (at(x, y)) { last = y; gap = 0; } else gap++; y += dir; }
        const len = Math.abs(last - o.y); if (len >= g * 2.2 && (!best || len > best.len + 1)) best = { x, end: last, len };
      }
      return best;
    };
    const flags = (o, st, dir) => {
      let most = 0;
      for (const side of [-1, 1]) for (const off of [0.32, 0.5]) {
        const x = Math.round(st.x + side * off * g), runs = []; let run = 0;
        const stop = o.y + dir * g * 0.7, from = st.end + dir * g * 0.3;
        for (let y = Math.round(from); dir < 0 ? y <= stop + 1 : y >= stop - 1; y -= dir) {
          const nearHead = kept.some(q => q !== o && Math.abs(q.x - x) < g * 0.8 && Math.abs(q.y - y) < g * 0.65);
          const on = !nearHead && at(x, y) && Math.abs(y - st.end) < g * 2.9;
          if (on) run++; else { if (run) runs.push({ n: run, d: Math.abs(y + dir * run - st.end), m: y + dir * (run + 1) / 2 }); run = 0; }
        }
        let c = 0;
        runs.forEach(r => { const t = r.n / g; if (t < 0.28 || (!c && r.d > g * (side > 0 ? 1.1 : 0.45))) return; 
            // 厚い塊は、横へ続いていれば重なった連桁、続いていなければ1本の旗
            let beam = false; for (let d = -0.5; d <= 0.5; d += 0.1) if (at(Math.round(st.x + side * 1.45 * g), Math.round(r.m + d * g)) && at(Math.round(st.x + side * 1.2 * g), Math.round(r.m + d * g))) beam = true;
            c += t < 1.12 || !beam ? 1 : t < 1.75 ? 2 : 3; });
        most = Math.max(most, c);
      }
      return Math.min(3, most);
    };
    const dotted = o => {
      for (let dx = 0.85; dx <= 1.75; dx += 1 / g) for (let dy = -0.65; dy <= 0.65; dy += 1 / g) {
        const cx = o.x + dx * g, cy = o.y + dy * g; if (!at(Math.round(cx), Math.round(cy))) continue;
        let inn = 0, ring = 0;
        for (let k = 0; k < 12; k++) { const c = Math.cos(k * Math.PI / 6), s = Math.sin(k * Math.PI / 6); inn += at(Math.round(cx + c * g * 0.12), Math.round(cy + s * g * 0.12)); ring += at(Math.round(cx + c * g * 0.37), Math.round(cy + s * g * 0.37)); }
        if (inn === 12 && ring <= 1) return true;
      }
      return false;
    };
    kept.forEach(o => {
      const up = stemOf(o, -1), dn = stemOf(o, 1), vs = [];
      [[up, -1], [dn, 1]].forEach(([st, dir]) => { if (st) vs.push([1, 0.5, 0.25, 0.125][flags(o, st, dir)]); });
      o.v = vs.length ? Math.min(...vs) * (dotted(o) ? 1.5 : 1) : 0;
    });
    const out = [];
    kept.sort((p, q) => p.x - q.x).forEach(o => { // 2度の和音などで左右にずれた符頭も1つにまとめる
      const c = out[out.length - 1];
      if (c && o.x - c.x < g * 1.3) { c.h.push(o); } else out.push({ x: o.x, h: [o] });
    });
    const res = out.map(c => { const v = c.h.filter(o => o.v).map(o => o.v), xs = c.h.map(o => o.x); return { x: (Math.min(...xs) + Math.max(...xs)) / 2, v: v.length ? Math.min(...v) : 0 }; });
    res.heads = kept; return res;
  }

  // 1段分を読む。cut(上端, 高さ, 倍率, 曲がり) は切り出した二値画像 { bin, w, h } を返す。線の間隔が20画素になるようにそろえる
  // staffRead: 五線譜の音の高さを読む関数(Staff.read)
  function readSystem(cut, iw, ih, d, bars, texts, staffRead) {
    const G = 20, end = bars[bars.length - 1]; let notes = [], on = [], heads = [], key = null, W = 1, gap = 0, headGap = 0;
    if (d.tab) {
      gap = (d.tab.bottom - d.tab.top) * ih / 5; const k = G / gap, t = cut(d.tab.top * ih - 3 * gap, 11 * gap, k, d.tab.off); W = t.w;
      const staff = { top: 3 * G, gap: G, x0: Math.max(0, Math.round(bars[0] * W)), x1: Math.min(W, Math.round(end * W)) };
      notes = readStaff(t.bin, W, t.h, staff).filter(n => n.p > 0.5);
      if (texts) { // PDFに文字が入っていれば、そちらが正確
        const tx = readText(texts.map(q => ({ str: q.s, x: q.x * W, y: (q.y * ih - d.tab.top * ih) * k + 3 * G, h: q.h * ih * k })), staff);
        if (tx.length >= notes.length * 0.7) notes = tx;
      }
      notes = dropTies(t.bin, W, t.h, staff, dropRings(t.bin, W, t.h, staff, notes));
    }
    if (d.staff && (notes.length || staffRead)) { // 五線譜から、音を出す位置と長さ、音の高さを読む
      const sg = (d.staff.bottom - d.staff.top) * ih / 4, y0 = d.staff.top * ih - 6 * sg, // 五線の下は低いミの加線まで。その下にあるTAB側の連桁を音符と見誤らない
        v = cut(y0, (d.tab ? Math.min(d.tab.top * ih - 0.6 * gap, y0 + 18 * sg) : y0 + 16 * sg) - y0, G / sg, d.staff.off), y1 = Math.min(v.h, 14.6 * G), x0 = Math.max(0, bars[0] * v.w);
      const q = readOnsets(v.bin, v.w, v.h, { top: 6 * G, gap: G, x0: notes.length ? Math.max(0, notes[0].x / W * v.w - G * 1.5) : x0, x1: end * v.w, y1 });
      on = q.map(o => ({ x: o.x / v.w, v: o.v })); headGap = G / v.w;
      if (staffRead) {
        const r = staffRead(v.bin, v.w, v.h, { top: 6 * G, gap: G, x0, x1: end * v.w, y1, loose: !!notes.length }, q.heads); key = r.key;
        heads = r.heads.map(o => ({ x: +(o.x / v.w).toFixed(5), k: o.k, v: o.v, ...(o.a !== undefined ? { a: o.a } : {}), ...(o.tie ? { tie: 1 } : {}) }));
        if (!notes.length) { // 五線だけの段は、白い符頭も含めて発音位置にする
          on = []; heads.forEach(o => { const c = on[on.length - 1]; if (c && o.x - c.x < headGap * 1.3) c.v = c.v && o.v ? Math.min(c.v, o.v) : c.v || o.v; else on.push({ x: o.x, v: o.v }); });
        }
      }
    }
    return { on, heads, key, headGap, tabGap: gap ? gap / iw : 0, notes: notes.map(n => ({ x: n.x / W, s: n.s, f: n.f, ...(n.p < 0.9 ? { q: 1 } : {}) })) };
  }

  /* ===== リズム =====
     notes: { x, s, f, d?(長さ), r?(小節頭の休み) }。tol は線の間隔の0.6倍、on は五線譜の発音位置。
     隣り合う弦の数字は、同時に鳴る音でも横にずらして刷られることがあるので1つの列にまとめる */
  function columns(notes, tol, on) {
    const gap = tol / 0.6, rest = [], cols = [], by = new Map(), firm = new Map();
    const put = (n, o) => { if (!by.has(o)) by.set(o, []); by.get(o).push(n); };
    const near = n => { let b = null; (on || []).forEach(o => { if (!b || Math.abs(o.x - n.x) < Math.abs(b.x - n.x)) b = o; }); return b; };
    const free = (n, o) => !(by.get(o) || []).some(m => m.s === n.s);
    notes.forEach(n => { const o = near(n); if (o && Math.abs(o.x - n.x) <= gap * 0.4 && free(n, o)) { firm.set(n, o); put(n, o); } });
    const far = n => { const o = near(n); return o ? Math.abs(o.x - n.x) : 1e9; };
    notes.filter(n => !firm.has(n)).sort((a, b) => far(a) - far(b)).forEach(n => {
      let b = null;
      firm.forEach((o, m) => { const d = Math.abs(m.x - n.x); if (Math.abs(m.s - n.s) === 1 && d < gap * 1.2 && free(n, o) && (!b || d < b.d)) b = { o, d }; });
      const o = near(n), to = b ? b.o : o && Math.abs(o.x - n.x) < gap && free(n, o) ? o : null;
      if (to) { firm.set(n, to); put(n, to); } else rest.push(n);
    });
    by.forEach((ns, o) => cols.push({ x: o.x, v: o.v, notes: ns }));
    const extra = [];
    rest.sort((a, b) => a.x - b.x).forEach(n => {
      const c = extra[extra.length - 1], d = c ? n.x - c.x : 0;
      if (c && !c.notes.some(m => m.s === n.s) && (d < tol || (d < gap * 1.2 && c.notes.some(m => Math.abs(m.s - n.s) === 1)))) c.notes.push(n);
      else extra.push({ x: n.x, v: 0, notes: [n] });
    });
    return cols.concat(extra).sort((a, b) => a.x - b.x);
  }

  // 1拍=12。compound は8分音符3つで1拍(6/8 など)
  const U = 12, SIMPLE = [3, 6, 9, 12, 18, 24, 36, 48, 4, 8], COMPOUND = [2, 4, 6, 8, 12, 16, 20, 24, 36, 48];
  // 音符の間隔は長さの約0.6乗に比例して刷られる、という浄書の慣習と、五線譜から読んだ長さ(ev)を合わせて推定する
  function guess(xs, end, beats, ev, compound) {
    const n = xs.length, T = Math.round(beats * U); if (!n) return [];
    const DUR = compound ? COMPOUND : SIMPLE, quarter = compound ? 8 : 12, seen = xs.map((_, i) => ev && ev[i] ? ev[i] * quarter : 0);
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
            const d = DUR[k], end_ = pos + d, tri = !compound && k > 7;
            if (end_ > T || (i === n - 1 && end_ !== T)) continue;
            if (!compound && (tri ? q % 4 : q % 3)) continue;
            const r = lg[i] - lu - ld[k];
            let c = cost[st] + r * r * (i === n - 1 ? 1.5 : 6) + (tri ? 0.05 : 0);
            if (seen[i]) { // 次の音までは、いちばん短い音符の長さと同じか、別の声部が入ってそれより短い
              const t = seen[i];
              if (Math.abs(t - d) > 0.6) c += tri && Math.abs(t * 2 / 3 - d) < 0.6 ? 0.15 : d < t ? 0.45 : 0.8;
            } else if (i && k !== last) c += 0.14; // 同じ長さが続きやすい
            if (compound) { if (d >= 8 && q % 4) c += 0.3; if (d >= U && q) c += 0.2; } else {
              if (d >= U && q) c += 0.2;
              if (d >= 6 && !tri && q % 6) c += 0.35;
              if (d === 9 && q) c += 0.2;
            }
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
    if (!best) return xs.map(() => beats / n); // 装飾音などで収まらないときは等分
    // 五線譜の長さの過半数が小節に収まらないときは、連桁などを読み落としたとみなして間隔だけで決める
    const read = seen.filter(Boolean).length, off = seen.filter((t, i) => t && Math.abs(t - best.ds[i] * U) > 0.6).length;
    return read && off * 2 > read ? guess(xs, end, beats, null, compound) : best.ds;
  }

  // 五線譜から読んだ長さの合計が最も多くの小節でそろう拍数。はっきりしなければ 0。bars: 小節ごとの発音位置の配列
  function guessBeats(bars) {
    const sums = bars.map(b => b.filter(o => o.v)).filter(b => b.length > 1).map(b => b.reduce((a, o) => a + o.v, 0)); let best = 0, top = 0;
    for (const n of [2, 3, 4]) { const c = sums.filter(s => Math.abs(s - n) < 0.01).length; if (c > top) { top = c; best = n; } }
    return sums.length >= 3 && top >= sums.length * 0.6 ? best : 0;
  }

  // 1小節分の発音。手で直した長さ(d)がそろっていればそれを使う
  function measure(notes, end, beats, tol, on, compound) {
    let cols = columns(notes, tol, on); const set = cols.length && cols.every(c => c.notes.some(n => n.d > 0));
    let ds, rest = 0;
    if (set) { ds = cols.map(c => c.notes.find(n => n.d > 0).d); rest = cols[0].notes.reduce((a, n) => Math.max(a, n.r || 0), 0); } else if (cols.length) {
      // 五線譜にだけある音符(タイの後ろなど)も拍を数えるために入れ、あとで前の音の長さに足す
      const gap = tol / 0.6, ghost = (on || []).filter(o => o.v && !cols.some(c => Math.abs(c.x - o.x) < gap * 1.1)).map(o => ({ x: o.x, v: o.v, notes: null }));
      const all = cols.concat(ghost).sort((a, b) => a.x - b.x), g = guess(all.map(c => c.x), end, beats, all.map(c => c.v), compound);
      ds = []; cols = []; all.forEach((c, i) => { if (c.notes) { cols.push(c); ds.push(g[i]); } else if (ds.length) ds[ds.length - 1] += g[i]; else rest += g[i]; });
    }
    let t = rest;
    cols.forEach((c, i) => { c.t = t; c.d = ds[i]; t += ds[i]; });
    return { cols, rest, total: t, set: !!set };
  }

  const TUNINGS = { // 1弦→6弦
    "標準": [64, 59, 55, 50, 45, 40], "半音下げ": [63, 58, 54, 49, 44, 39], "1音下げ": [62, 57, 53, 48, 43, 38], "ドロップD": [64, 59, 55, 50, 45, 38],
    "DADGAD": [62, 57, 55, 50, 45, 38], "オープンG": [62, 59, 55, 50, 43, 38], "オープンD": [62, 57, 54, 50, 45, 38],
  };

  const api = { IN, glyphs, features, classify, setModel, decode, readStaff, readText, readOnsets, readSystem, columns, guess, guessBeats, measure, TUNINGS };
  if (typeof module !== "undefined") module.exports = api; else root.Tab = api;
})(typeof self !== "undefined" ? self : this);
