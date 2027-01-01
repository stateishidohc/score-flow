/* 五線譜から音の高さを読む(ト音記号・ギターは記譜より1オクターブ低く鳴る)。TABがあれば突き合わせる。DOM非依存 */
(function (root) {
  const Tab = typeof module !== "undefined" ? require("./tab.js") : root.Tab;
  // 段の番号 k: 五線のいちばん下の線(ミ)が0、上へ1つずつ。letter は ド=0…シ=6
  const NAT = [0, 2, 4, 5, 7, 9, 11], letter = k => (((k + 2) % 7) + 7) % 7;
  const natural = k => 52 + NAT[letter(k)] + 12 * Math.floor((k + 2) / 7) - 4; // 実音(midi)。k=0 → 52
  const SHARP = [3, 0, 4, 1, 5, 2, 6], FLAT = [6, 2, 5, 1, 4, 0, 3], KS = [8, 5, 9, 6, 3, 7, 4], KF = [4, 7, 3, 6, 2, 5, 1];
  const keyAlt = (key, k) => key > 0 && SHARP.slice(0, key).includes(letter(k)) ? 1 : key < 0 && FLAT.slice(0, -key).includes(letter(k)) ? -1 : 0;

  /* ----- 画像から ----- */
  // 変化記号の縦線: 短すぎず(音符の棒ほど)長すぎない、細い縦の線
  function strokes(bin, w, h, g, x0, x1, y) {
    x0 = Math.max(2, Math.round(x0)); x1 = Math.min(w - 3, Math.round(x1)); const col = [], skip = Math.round(g * 0.15);
    for (let x = x0; x <= x1; x++) { // かすれて途切れた線もつなぐ
      const on = q => q >= 0 && q < h && (bin[q * w + x] || bin[q * w + x - 1] || bin[q * w + x + 1]); let best = null;
      for (let s = Math.round(y - g * 0.9); s <= y + g * 0.9; s++) {
        if (!on(s)) continue; let a = s, b = s;
        for (let k = 1; k <= skip; k++) if (on(a - k)) { a -= k; k = 0; }
        for (let k = 1; k <= skip; k++) if (on(b + k)) { b += k; k = 0; }
        if (!best || b - a > best.b - best.a) best = { a, b }; s = Math.max(s, b);
      }
      let ink = 0; if (best) for (let q = best.a; q <= best.b; q++) ink += on(q) ? 1 : 0;
      col.push(best && ink >= (best.b - best.a + 1) * 0.8 ? { x, ...best, len: (best.b - best.a) / g } : { x, len: 0 });
    }
    const out = []; let cur = null; // となりより長い列の集まり = 1本の線
    col.forEach((c, i) => {
      const top = Math.max(...col.slice(Math.max(0, i - Math.round(g * 0.2)), i + Math.round(g * 0.2) + 1).map(v => v.len));
      if (c.len < 1.45 || c.len > 3.5 || c.len < top - 0.3) { cur = null; return; }
      if (cur) { cur.x1 = c.x; if (c.len > cur.len) Object.assign(cur, { a: c.a, b: c.b, len: c.len }); } else { cur = { x0: c.x, x1: c.x, a: c.a, b: c.b, len: c.len }; out.push(cur); }
    });
    return out.filter(s => s.x1 - s.x0 < g * 0.6).map(s => ({ x: (s.x0 + s.x1) / 2, a: (s.a - y) / g, b: (s.b - y) / g }));
  }
  // 高さ y の左側 x0..x1 にある変化記号 → { a: 1/-1/0, x } または null
  function accidental(bin, w, h, g, x0, x1, y) {
    const st = strokes(bin, w, h, g, x0, x1, y), at = (x, v) => { x = Math.round(x); v = Math.round(v); return x >= 0 && x < w && v >= 0 && v < h ? bin[v * w + x] : 0; };
    const fill = (xa, xb, ya, yb) => { let n = 0, c = 0; for (let v = ya; v <= yb; v += 0.08) for (let u = xa; u <= xb; u += 0.08) { n++; c += at(u * g + 0, y + v * g); } return c / n; };
    for (let i = st.length - 1; i > 0; i--) for (let j = i - 1; j >= 0; j--) {
      const R = st[i], L = st[j], d = (R.x - L.x) / g; if (d < 0.25 || d > 0.95) continue;
      const mid = (Math.min(L.a, R.a) + Math.max(L.b, R.b)) / 2; if (Math.abs(mid) > 0.42) continue;
      const cx = (L.x + R.x) / 2 / g, up = Math.max(...[-0.7, -0.6, -0.5, -0.4, -0.3].map(v => fill(cx - d * 0.3, cx + d * 0.3, v, v))), dn = Math.max(...[0.3, 0.4, 0.5, 0.6, 0.7].map(v => fill(cx - d * 0.3, cx + d * 0.3, v, v)));
      if (up < 0.6 || dn < 0.6) continue; // 2本の横棒
      if (R.a > L.a + 0.3 && R.b > L.b + 0.3) return { a: 0, x: L.x };
      if (R.a < L.a + 0.25) return { a: 1, x: L.x };
    }
    for (let i = st.length - 1; i >= 0; i--) {
      const s = st[i]; if (s.b < 0.1 || s.b > 1.05 || s.a > -1.15 || s.a < -2.6) continue;
      const X = s.x / g, bowl = Math.max(...[0.35, 0.45, 0.55, 0.65].map(d => fill(X + d, X + d + 0.08, -0.3, 0.2))), low = fill(X + 0.1, X + 0.4, 0.1, 0.6);
      const head = fill(X + 0.1, X + 0.75, -0.25, 0.25), open = fill(X + 0.3, X + 0.6, -1.35, -0.75), left = fill(X - 0.6, X - 0.25, -0.3, 0.3);
      if (bowl > 0.55 && low > 0.3 && head < 0.85 && open < 0.35 && left < 0.45) return { a: -1, x: s.x };
    }
    return null;
  }
  // 白い符頭: 黒い輪に囲まれた小さな白い穴(五線が通ると上下に割れる)
  function hollows(bin, w, h, st) {
    const g = st.gap, seen = new Uint8Array(w * h), holes = [], yA = Math.max(1, Math.round(st.top - g * 5)), yB = Math.min(h - 1, Math.round(st.y1)), xa = Math.max(1, Math.round(st.x0)), xb = Math.min(w - 1, Math.round(st.x1)), lim = g * g;
    for (let y = yA; y < yB; y++) for (let x = xa; x < xb; x++) {
      const p = y * w + x; if (bin[p] || seen[p]) continue;
      const q = [p]; seen[p] = 1; let n = 0, l = x, r = x, t = y, b = y, ok = true;
      while (q.length) {
        const c = q.pop(), cx = c % w, cy = (c - cx) / w; n++;
        if (cx <= xa || cx >= xb - 1 || cy <= yA || cy >= yB - 1) ok = false;
        l = Math.min(l, cx); r = Math.max(r, cx); t = Math.min(t, cy); b = Math.max(b, cy);
        for (const o of [c - 1, c + 1, c - w, c + w]) if (o >= 0 && o < w * h && !bin[o] && !seen[o]) { seen[o] = 1; q.push(o); }
      }
      if (ok && n < lim && n > lim * 0.02 && r - l < g * 1.15 && b - t < g * 0.95) holes.push({ l, r, t, b, n });
    }
    const used = new Set(), out = [];
    holes.forEach((a, i) => {
      if (used.has(i)) return; let m = { ...a };
      holes.forEach((b, j) => { if (j <= i || used.has(j)) return; const gap = Math.max(b.t - m.b, m.t - b.b); if (gap > 0 && gap < g * 0.3 && b.l < m.r + g * 0.25 && b.r > m.l - g * 0.25 && Math.max(b.b, m.b) - Math.min(b.t, m.t) < g * 0.95) { used.add(j); m = { l: Math.min(m.l, b.l), r: Math.max(m.r, b.r), t: Math.min(m.t, b.t), b: Math.max(m.b, b.b), n: m.n + b.n }; } });
      if (m.n < lim * 0.06 || m.r - m.l < g * 0.35) return;
      const x = (m.l + m.r) / 2, y = (m.t + m.b) / 2; let ring = 0;
      for (let k = 0; k < 24; k++) { // 穴の外側は、すぐ黒い輪でなければならない
        const c = Math.cos(k * Math.PI / 12), s = Math.sin(k * Math.PI / 12); let hit = 0;
        for (let r = 0.3; r <= 0.85 && !hit; r += 0.05) { const u = Math.round(x + c * g * r * 1.15), v = Math.round(y + s * g * r * 0.72); if (u > 0 && u < w && v > 0 && v < h && bin[v * w + u]) hit = 1; } ring += hit;
      }
      if (ring >= 22) out.push({ x, y, hollow: true });
    });
    return out;
  }
  // bin は五線の間隔が gap になるよう切り出した画像。返り値は符頭の一覧と、読めた調号(読めなければ null)
  function read(bin, w, h, st, black) {
    const g = st.gap, B = st.top + 4 * g, key = header(bin, w, h, st), from = st.x0 + g * 2.4 + (key ? Math.abs(key) * g * 0.8 : 0);
    const stem = o => { // 白い符頭の棒: 右上か左下に伸びる。左上・右下ならフラットやナチュラルの一部
      const go = (dx, dir) => { let best = 0; for (let d = 0.3; d <= 0.95; d += 1 / g) { const x = Math.round(o.x + dx * d * g); let y = Math.round(o.y), m = 0, last = y; while (m <= 2 && Math.abs(y - o.y) < g * 9) { if (y >= 0 && y < h && bin[y * w + x]) { last = y; m = 0; } else m++; y += dir; } best = Math.max(best, Math.abs(last - o.y)); } return best / g; };
      return { ok: Math.max(go(1, -1), go(-1, 1)), bad: Math.max(go(-1, -1), go(1, 1)) };
    };
    // 黒い符頭らしさ: 少し大きめの楕円の埋まり具合。縦に重なる候補は、いちばん符頭らしいものだけを残す
    const px = (x, y) => { x = Math.round(x); y = Math.round(y); return x >= 0 && x < w && y >= 0 && y < h ? bin[y * w + x] : 0; };
    const full = o => { let n = 0, c = 0; for (let v = -0.5; v <= 0.5; v += 0.05) for (let u = -0.7; u <= 0.7; u += 0.05) { const a = (u * 0.93 - v * 0.37) / 0.64, b = (u * 0.37 + v * 0.93) / 0.44; if (a * a + b * b <= 1) { n++; c += px(o.x + u * g, o.y + v * g); } } return c / n; };
    const block = o => px(o.x - 0.5 * g, o.y - 0.2 * g) && px(o.x + 0.5 * g, o.y + 0.2 * g) && px(o.x - 0.5 * g, o.y + 0.12 * g) && px(o.x + 0.5 * g, o.y - 0.12 * g) && !px(o.x, o.y + 0.55 * g); // 全休符・2分休符の四角
    const blackOk = [], beside = o => { if (o.v) return o.v; const p = black.find(q => q.v && Math.abs(Math.abs(q.x - o.x) - g * 1.12) < g * 0.35 && Math.abs(Math.abs(q.y - o.y) - g / 2) < g * 0.25); return p ? p.v : 0; }; // 2度の和音で棒の反対側にある符頭
    black.forEach(o => { o.v = beside(o); });
    black.filter(o => o.x > from && (o.v || (st.loose && !block(o)))).map(o => ({ o, s: full(o) })).sort((a, b) => b.s - a.s).forEach(({ o }) => { if (!blackOk.some(b => Math.abs(b.x - o.x) < g * 0.6 && Math.abs(b.y - o.y) < g * 0.8)) blackOk.push(o); });
    const holes = hollows(bin, w, h, st), pair = o => holes.some(q => Math.abs(Math.abs(q.x - o.x) - g * 1.12) < g * 0.35 && Math.abs(Math.abs(q.y - o.y) - g / 2) < g * 0.25);
    const white = holes.filter(o => o.x > from && !blackOk.some(b => Math.abs(b.x - o.x) < g * 0.8 && Math.abs(b.y - o.y) < g * 0.5)).filter(o => {
      const s = stem(o); if (s.ok >= 2 || (s.bad >= 2 && pair(o))) o.v = 2; else if (Math.max(s.bad, s.ok) >= 1) return false; else o.v = 4; // 全音符には縦の線がつかない
      return !accidental(bin, w, h, g, o.x - g * 0.75, o.x + g * 0.75, o.y);
    });
    const heads = blackOk.map(o => ({ x: o.x, y: o.y, v: o.v })).concat(white.map(o => ({ x: o.x, y: o.y, v: o.v, hollow: true })));
    heads.forEach(o => { const p = (B - o.y) / (g / 2); o.k = Math.round(p); });
    // 五線から離れた音には加線がある。無ければ文字や記号の見誤り
    const ledger = o => { const ys = []; for (let k = -2; k >= o.k; k -= 2) ys.push(k); for (let k = 10; k <= o.k; k += 2) ys.push(k); return ys.every(k => { const y = B - k * g / 2; for (const s of [-1, 1]) for (let d = -0.22; d <= 0.22; d += 0.05) { const x = Math.round(o.x + s * g * 0.78), v = Math.round(y + d * g); if (x >= 0 && x < w && v >= 0 && v < h && bin[v * w + x]) return true; } return false; }); };
    let good = heads.filter(o => o.k >= -9 && o.k <= 20 && ledger(o)).sort((p, q) => p.x - q.x);
    good.forEach(o => { // 左どなりの符頭との間にある変化記号
      const a = accidental(bin, w, h, g, o.x - g * 2.7, o.x - g * 0.75, o.y); if (a && !good.some(q => q !== o && q.x < o.x - g * 1.3 && q.x > a.x - g * 0.3 && Math.abs(q.y - o.y) < g * 0.6)) { o.a = a.a; o.ax = a.x + g * (a.a < 0 ? 0.35 : 0.25); }
    });
    good = good.filter(q => !good.some(o => o !== q && o.ax !== undefined && Math.abs(q.x - o.ax) < g * 0.55 && Math.abs(q.y - o.y) < g * 0.85)); // にじんだ変化記号そのもの
    const last = new Map(); // タイ: 同じ高さの音を結ぶ弧
    good.forEach(o => { const p = last.get(o.k); last.set(o.k, o); if (p && o.x - p.x > g * 1.5 && o.a === undefined && arc(bin, w, h, g, st.top, p, o)) o.tie = true; });
    return { key, heads: good };
  }
  function arc(bin, w, h, g, top, p, n) {
    const a = Math.round(p.x + g * 0.75), b = Math.round(n.x - g * 0.75), len = b - a; if (len < g * 0.6 || len > g * 18) return false;
    const line = y => { const q = (y - top) / g; return Math.abs(q - Math.round(q)) < 0.16 && q > -5.5 && q < 9; };
    for (const dir of [-1, 1]) {
      const pts = []; let blank = 0;
      for (let x = a; x <= b; x++) {
        let hit = null;
        for (let t = g * 0.25; t <= g * 2 && hit === null; t++) {
          const y = Math.round(p.y + dir * t); if (y < 1 || y >= h - 1) break; if (!bin[y * w + x]) continue;
          let u = y, v = y; while (u > 0 && bin[(u - 1) * w + x]) u--; while (v < h - 1 && bin[(v + 1) * w + x]) v++;
          if (v - u + 1 <= g * 0.45 && !line((u + v) / 2)) hit = ((u + v) / 2 - p.y) * dir; t = Math.max(t, dir > 0 ? v - p.y : p.y - u);
        }
        if (hit !== null) pts.push([x, hit]); else blank++;
      }
      if (pts.length < len * 0.5) continue;
      const avg = (f, t) => { const q = pts.filter(v => v[0] >= a + len * f && v[0] <= a + len * t); return q.length ? q.reduce((c, v) => c + v[1], 0) / q.length : null; };
      const m = avg(0.3, 0.7), l = avg(0, 0.15), r = avg(0.85, 1); if (m === null) continue;
      if ((l === null || m > l + g * 0.05) && (r === null || m > r + g * 0.05) && (l !== null || r !== null)) return true;
    }
    return false;
  }
  function header(bin, w, h, st) {
    const g = st.gap, B = st.top + 4 * g; let best = 0;
    for (const [KP, sign] of [[KS, 1], [KF, -1]]) {
      let x = st.x0 + g * 1.9, to = st.x0 + g * 5.6, n = 0;
      for (; n < 7; n++) { const r = first(bin, w, h, g, x, to, B - KP[n] * g / 2, sign); if (r === null) break; x = r + g * 0.45; to = r + g * 2.3; }
      if (n > Math.abs(best)) best = sign * n;
    }
    return best;
  }
  const first = (bin, w, h, g, x0, x1, y, sign) => { for (let x = x0 + g * 1.05; x <= x1; x += g * 0.25) { const r = accidental(bin, w, h, g, x - g * 1.05, x, y); if (r && r.a === sign) return r.x; } return null; };

  /* ----- 音にする ----- */
  // 調号と、小節の中で効き続ける臨時記号を当てはめて midi を決める
  function pitch(sys, key) {
    let bar = -1, now = null; const hs = sys.heads || [], bars = sys.bars, last = bars.length - 2;
    hs.forEach(o => {
      let b = 0; while (b < last && o.x >= bars[b + 1]) b++; if (b !== bar) { bar = b; now = new Map(); }
      if (o.a !== undefined) now.set(o.k, o.a);
      o.m = natural(o.k) + (now.has(o.k) ? now.get(o.k) : keyAlt(key, o.k)); o.sure = o.a !== undefined;
    });
    return hs;
  }
  // 弦とフレットを割り当てる(TABが無いとき)
  function fret(ms, open, used = []) {
    const out = [], busy = new Set(used);
    [...ms].sort((a, b) => b - a).forEach(m => {
      let s = -1; for (let i = 0; i < 6; i++) if (!busy.has(i) && m >= open[i] && m - open[i] <= 19) { s = i; break; }
      if (s < 0) return; busy.add(s); out.push({ s, f: m - open[s], m });
    });
    return out;
  }
  // 符頭を、いちばん近い発音位置(TABの列と、五線譜だけにある位置)へ振り分ける
  function near(s, cols) {
    const g = s.headGap || 0.008, xs = cols.map(c => c.x).concat((s.on || []).map(o => o.x).filter(x => !cols.some(c => Math.abs(c.x - x) < g * 1.1))), got = cols.map(() => []);
    (s.heads || []).forEach(o => { let b = 0; xs.forEach((x, i) => { if (Math.abs(x - o.x) < Math.abs(xs[b] - o.x)) b = i; }); if (b < cols.length && Math.abs(xs[b] - o.x) < g * 1.5) got[b].push(o); });
    return got;
  }
  const colsOf = s => Tab.columns(s.notes || [], (s.tabGap || 0.009) * 0.6, s.on || []);
  // 曲全体で、TABと五線譜がいちばん合う調とチューニングを探す
  function survey(systems, fixed) {
    const use = systems.filter(s => s.heads && s.heads.length && s.notes && s.notes.length), rows = use.map(s => ({ s, cols: (cs => { const q = near(s, cs); return cs.map((c, i) => ({ c, hs: q[i] })); })(colsOf(s)) }));
    const votes = new Map(); systems.forEach(s => { if (s.key !== null && s.key !== undefined) votes.set(s.key, (votes.get(s.key) || 0) + 1); });
    let best = null, std = null;
    const names = fixed ? [fixed] : Object.keys(Tab.TUNINGS);
    for (let key = -6; key <= 6; key++) {
      use.forEach(s => pitch(s, key)); let all = 0; const hit = Object.fromEntries(names.map(n => [n, 0]));
      rows.forEach(r => r.cols.forEach(({ c, hs }) => { if (!hs.length) return; c.notes.forEach(n => { all++; names.forEach(t => { if (hs.some(o => o.m === Tab.TUNINGS[t][n.s] + n.f)) hit[t]++; }); }); }));
      names.forEach(t => { const v = { key, tuning: t, hit: hit[t], all, score: hit[t] + (votes.get(key) || 0) * 2 + (key === 0 ? 0.1 : 0) }; if (!best || v.score > best.score) best = v; if (t === "標準" && (!std || v.score > std.score)) std = v; });
    }
    // 標準と大差がなければ標準のままにする
    if (best && std && best.tuning !== "標準" && (best.hit < std.hit + Math.max(4, best.all * 0.08))) best = std;
    return best;
  }
  // 五線譜を主にして段の音を決め直す。返り値は { key, tuning, fixed(直した数), added, rate }
  function fuse(systems, tuning) {
    const v = survey(systems, tuning); if (!v) return null;
    const open = Tab.TUNINGS[v.tuning], rate = v.all ? v.hit / v.all : 0, trust = !v.all || rate >= 0.6; let fixed = 0, added = 0;
    systems.forEach(s => {
      if (!s.heads || !s.heads.length) return;
      pitch(s, v.key);
      if (!s.notes || !s.notes.length) { // 五線だけの段
        s.notes = []; groups(s).forEach(c => { const hs = c.hs.filter(o => !o.tie), seen = [...new Set(hs.map(o => o.m))]; fret(seen, open).forEach(n => { s.notes.push({ x: c.x, s: n.s, f: n.f }); added++; }); });
        s.tabGap = s.tabGap || (s.headGap || 0.008) * 1.2; return;
      }
      if (!trust) return; // 音部記号が違う、五線の読み取りが崩れているなど。TABをそのまま使う
      const taken = new Set(), cols = colsOf(s), at = near(s, cols), before = o => s.heads.some(p => p.k === o.k && p.x < o.x - (s.headGap || 0.008) * 1.5 && !s.heads.some(q => q.x > p.x + (s.headGap || 0.008) * 1.5 && q.x < o.x - (s.headGap || 0.008) * 1.5));
      cols.forEach((c, ci) => {
        const hs = at[ci], left = new Set(hs), rest = [];
        c.notes.forEach(n => { const m = open[n.s] + n.f, o = [...left].find(o => o.m === m); if (o) { left.delete(o); taken.add(o); delete n.q; } else rest.push(n); });
        const wait = [];
        rest.forEach(n => { // 半音ちがい: 臨時記号がはっきり読めたときか、数字に自信がないときだけ五線譜に合わせる
          const m = open[n.s] + n.f, o = [...left].find(o => Math.abs(natural(o.k) - m) <= 1); if (!o) return wait.push(n);
          left.delete(o); taken.add(o); const f = o.m - open[n.s]; if (n.q && f >= 0) { n.f = f; fixed++; } else n.q = 1;
        });
        wait.forEach(n => { // 数字の読み違い: 同じ弦で五線譜の音が出るフレットに直す
          let b = null; left.forEach(o => { const f = o.m - open[n.s]; if (f < 0 || f > 19) return; const d = Math.abs(f - n.f) + (looks(f, n.f) ? 0 : 4) + (n.q ? 0 : 1); if (!b || d < b.d) b = { o, f, d }; });
          if (b) { left.delete(b.o); taken.add(b.o); n.f = b.f; n.q = 1; fixed++; } else n.q = 1;
        });
        // 数字が読めていない和音の音を五線譜から足す(タイの続きかもしれない、直前と同じ高さの音は足さない)
        const more = [...left].filter(o => !o.tie && o.v && !before(o) && ![-1, 1].some(d => hs.some(q => taken.has(q) && q.k === o.k + d && Math.abs(q.x - o.x) < (s.headGap || 0.008) * 0.85)) && Math.abs(o.x - c.x) < (s.headGap || 0.008) * 1.1);
        fret([...new Set(more.map(o => o.m))], open, c.notes.map(n => n.s)).forEach(n => { s.notes.push({ x: c.x, s: n.s, f: n.f, q: 1 }); added++; }); more.forEach(o => taken.add(o));
      });
      s.notes.sort((a, b) => a.x - b.x);
    });
    return { key: v.key, tuning: v.tuning, fixed, added, rate, all: v.all };
  }
  // 1桁と2桁の読み違い(12→2 など)や形の似た数字
  const looks = (a, b) => { const x = String(a), y = String(b); return x.endsWith(y) || y.endsWith(x) || x.startsWith(y) || y.startsWith(x) || ["17", "38", "35", "56", "68", "89", "49", "14", "08", "06", "23", "27"].includes([x, y].sort().join("")); };
  const groups = s => { const out = [], t = (s.headGap || 0.008) * 1.3; [...s.heads].sort((a, b) => a.x - b.x).forEach(o => { const c = out[out.length - 1]; if (c && o.x - c.hs[0].x < t) c.hs.push(o); else out.push({ x: o.x, hs: [o] }); }); return out; };

  const api = { read, pitch, survey, fuse, fret, natural, keyAlt, accidental, groups };
  if (typeof module !== "undefined") module.exports = api; else root.Staff = api;
})(typeof self !== "undefined" ? self : this);
