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
    songOrder(song).order.forEach(r => {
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

  /* ===== 楽譜の記号から演奏順を作る =====
     記号は段ごとに { type, x } で持つ。x はページ幅に対する位置なので、小節線を直してもずれない */
  function measureAt(sys, x) {
    let i = 0;
    while (i < sys.bars.length - 2 && x >= sys.bars[i + 1]) i++;
    return i;
  }

  function marksByBar(systems) {
    const out = {}; let n = 1;
    systems.forEach(s => {
      (s.marks || []).forEach(m => { const k = n + measureAt(s, m.x); (out[k] = out[k] || new Set()).add(m.type); });
      n += s.bars.length - 1;
    });
    return out;
  }

  function orderFromMarks(systems, repeatAfterJump) {
    const total = listBars(systems).length, at = marksByBar(systems), warnings = [];
    const has = (n, t) => !!at[n] && at[n].has(t);
    const first = t => { for (let n = 1; n <= total; n++) if (has(n, t)) return n; return 0; };
    const segno = first("segno"), coda = first("coda"), toCoda = first("toCoda"), ds = first("ds"), dc = first("dc"), fine = first("fine");
    if (ds && !segno) warnings.push("D.S.の戻り先がありません。セーニョを置いてください");
    if (segno && !ds) warnings.push("セーニョに戻る場所がありません。D.S.を置いてください");
    if (toCoda && !coda) warnings.push("to Codaの飛び先がありません。Codaを置いてください");
    if (coda && !toCoda) warnings.push("Codaへ飛ぶ場所がありません。to Codaを置いてください");
    if ((toCoda || fine) && !ds && !dc) warnings.push("D.C.かD.S.を置くと、to CodaやFineが使われます");
    if (ds && segno > ds) warnings.push("セーニョがD.S.より後ろにあります");

    const seq = [];
    let pos = 1, loop = 1, pass = 1, jumped = false, atCoda = false;
    while (pos <= total && seq.length < 20000) {
      if (has(pos, "repStart") && pos !== loop) { loop = pos; pass = 1; }
      if (has(pos, "end1") && (pass > 1 || (jumped && !repeatAfterJump))) {
        // 1番かっこを飛ばす。2番かっこが無ければ、反復記号の次の小節へ
        let k = pos + 1;
        while (k <= total && !has(k, "end2") && !has(k - 1, "repEnd")) k++;
        pos = k; loop = k; pass = 1;
        continue;
      }
      seq.push(pos);
      if (has(pos, "repEnd")) {
        if (pass === 1 && (!jumped || repeatAfterJump)) { pass = 2; pos = loop; continue; }
        loop = pos + 1; pass = 1;
      }
      if (jumped && has(pos, "fine")) break;
      if (jumped && coda && !atCoda && has(pos, "toCoda")) { atCoda = true; pos = loop = coda; pass = 1; continue; }
      if (!jumped && ((has(pos, "ds") && segno && segno <= pos) || has(pos, "dc"))) {
        jumped = true; pos = loop = has(pos, "ds") && segno ? segno : 1; pass = 1; continue;
      }
      pos++;
    }
    const order = [];
    seq.forEach(n => { const l = order[order.length - 1]; if (l && n === l.to + 1) l.to = n; else order.push({ from: n, to: n }); });
    return { order, warnings };
  }

  // 手で指定した区間(song.order)があればそれを、なければ記号から作った順を使う
  function songOrder(song) {
    return song.order && song.order.length
      ? { order: normalizeOrder(song.order, listBars(song.systems).length), warnings: [] }
      : orderFromMarks(song.systems, song.repeatAfterJump);
  }

  // PDFの文字から記号を拾う。items: { str, x, y, w, h } (x,y,w,h はページに対する 0..1)
  function marksFromText(items, systems) {
    const words = [];
    items.filter(t => t.str.trim()).forEach(t => { // 1文字ずつに分かれた文字列をつなぐ
      const l = words[words.length - 1];
      if (l && Math.abs(l.y - t.y) < t.h * 0.3 && t.x - (l.x + l.w) > -t.h * 0.3 && t.x - (l.x + l.w) < t.h * 0.5 && !/[\uE000-\uF8FF]/.test(l.str + t.str)) {
        if (t.x - (l.x + l.w) > t.h * 0.15) l.str += " ";
        l.str += t.str; l.w = t.x + t.w - l.x;
      } else words.push({ ...t });
    });
    const found = [];
    words.forEach(t => {
      const s = t.str.trim(); let type = null;
      if (/\uE047/.test(s) || /\u{1D10B}/u.test(s)) type = "segno";
      else if (/\uE048/.test(s) || /\u{1D10C}/u.test(s)) type = "codaSign";
      else if (/\bD\.\s*S\b|dal\s+segno/i.test(s)) type = "ds";
      else if (/\bD\.\s*C\b|da\s+capo/i.test(s)) type = "dc";
      else if (/\bto\s*coda\b/i.test(s)) type = "toCoda";
      else if (/^fine\.?$/i.test(s)) type = "fine";
      else if (/^coda$/i.test(s)) type = "coda";
      if (!type) return;
      const sys = systems.findIndex(v => t.y >= v.top && t.y <= v.bottom);
      if (sys >= 0) found.push({ type, sys, t, x: /segno|coda/.test(type) ? t.x + 0.01 : t.x + t.w / 2 });
    });
    // Coda の記号は、to Coda の文字の隣なら同じもの。文字が無ければ1つ目が飛ぶ場所、2つ目が飛び先
    const near = (a, b) => a.sys === b.sys && Math.abs(a.x - b.x) < 0.15;
    const signs = found.filter(f => f.type === "codaSign" && !found.some(g => (g.type === "toCoda" || g.type === "coda") && near(f, g)));
    const hasTo = found.some(f => f.type === "toCoda"), hasCoda = found.some(f => f.type === "coda");
    signs.forEach((f, i) => { f.type = !hasTo && i === 0 && signs.length + hasCoda > 1 ? "toCoda" : "coda"; });
    const clamp = (s, x) => Math.min(s.bars[s.bars.length - 1] - 0.005, Math.max(s.bars[0] + 0.005, x));
    return found.filter(f => f.type !== "codaSign").map(f => ({ sys: f.sys, type: f.type, x: clamp(systems[f.sys], f.x) }));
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

  // 横に続く線だけを残す。音符や加線の並びを譜表の線と見誤らないため(1px の上下のずれは許す)
  function longRuns(bin, w, h) {
    const out = new Uint8Array(w * h), min = Math.round(w * 0.014);
    for (let y = 1; y < h - 1; y++) {
      let a = -1;
      for (let x = 0; x <= w; x++) {
        const p = y * w + x, on = x < w && (bin[p] || bin[p - w] || bin[p + w]);
        if (on && a < 0) a = x;
        if (!on && a >= 0) { if (x - a >= min) for (let k = a; k < x; k++) out[y * w + k] = bin[y * w + k]; a = -1; }
      }
    }
    return out;
  }

  // 列 xa..xb の範囲で等間隔の線の組を探す
  function findLines(bin, w, h, xa, xb) {
    const prof = new Float64Array(h), n = xb - xa;
    for (let y = 0; y < h; y++) { let c = 0; for (let x = xa; x < xb; x++) c += bin[y * w + x]; prof[y] = c / n; }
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

  // 譜表の線を左右へたどり、上下のずれ off[x] と、線が続く左右の端を求める(紙の曲がりへの対応)
  function track(bin, w, h, s, seed) {
    const g = (s.bottom - s.top) / (s.n - 1), win = Math.max(12, Math.round(g * 2.5)), N = Math.ceil(w / win), off = new Array(N).fill(0), good = new Array(N).fill(false);
    const fit = (i, prev, reach) => {
      const a = i * win, b = Math.min(w, a + win); let best = { d: prev, sc: -1, c: 0 };
      for (let d = prev - reach; d <= prev + reach; d++) {
        let c = 0; const each = [];
        for (let k = 0; k < s.n; k++) {
          const y = Math.round(s.top + k * g + d); let m = 0; if (y < 1 || y >= h - 1) continue;
          for (let x = a; x < b; x++) { const p = y * w + x; m += bin[p] ? 1 : bin[p - w] || bin[p + w] ? 0.6 : 0; }
          each.push(m / (b - a)); c += m / (b - a);
        }
        const sc = c - Math.abs(d - prev) * 0.12;
        if (sc > best.sc) best = { d, sc, c: c / s.n, k: each.filter(v => v > 0.5).length };
      }
      return best;
    };
    const mid = Math.min(N - 1, Math.floor(seed / win)), f0 = fit(mid, 0, 2); off[mid] = f0.d; good[mid] = f0.c > 0.45;
    for (const dir of [-1, 1]) {
      let d = off[mid], lost = 0, drift = 0;
      for (let i = mid + dir; i >= 0 && i < N; i += dir) {
        const want = Math.round(d + Math.max(-1.5, Math.min(1.5, drift))), f = fit(i, want, 2), ok = f.c > 0.45 && f.k >= s.n - 2;
        if (ok && lost < 4) { drift = drift * 0.6 + (f.d - d) * 0.4; d = f.d; good[i] = true; lost = 0; } else lost++;
        off[i] = d;
      }
    }
    const sm = off.map((v, i) => { const a = [off[i - 1] ?? v, v, off[i + 1] ?? v].sort((p, q) => p - q); return a[1]; });
    const at = x => { const t = Math.max(0, Math.min(N - 1, x / win - 0.5)), i = Math.floor(t), j = Math.min(N - 1, i + 1); return sm[i] + (sm[j] - sm[i]) * (t - i); };
    let a = mid, b = mid; while (a > 0 && (good[a - 1] || good[a - 2])) a--; while (b < N - 1 && (good[b + 1] || good[b + 2])) b++;
    // 端は画素単位で詰める
    const ink = x => { let c = 0; for (let k = 0; k < s.n; k++) { const y = Math.round(s.top + k * g + at(x)); for (let d = -1; d <= 1; d++) if (bin[(y + d) * w + x]) { c++; break; } } return c >= s.n - 1; };
    const edge = (x, dir) => { // 外側から見て、線が続き始める所
      for (; x >= 0 && x < w; x += dir) { let c = 0; for (let k = 0; k < 10; k++) { const q = x + dir * k; if (q >= 0 && q < w && ink(q)) c++; } if (c >= 9 && ink(x)) return x; }
      return -1;
    };
    let x0 = edge(Math.max(0, (a - 1) * win), 1), x1 = edge(Math.min(w - 1, (b + 2) * win), -1);
    if (x0 < 0 || x1 <= x0) { x0 = a * win; x1 = Math.min(w - 1, (b + 1) * win); }
    return { ...s, off: at, x0, x1 };
  }

  function findStaves(raw, w, h) {
    const bin = longRuns(raw, w, h), out = [];
    const at = (s, x) => (s.top + s.bottom) / 2 + s.off(x);
    // 曲がったページでは全幅で見ると線がぼやけるので、幅を区切った結果も合わせる
    // 五線のすぐ外に並ぶ音符や加線を6本目と数えないよう、端の線だけ薄ければ外す
    const trim = t => {
      if (t.n < 6) return t;
      const g = (t.bottom - t.top) / (t.n - 1), cov = Array.from({ length: t.n }, (_, k) => { let c = 0; for (let x = Math.ceil(t.x0); x <= t.x1; x++) { const p = Math.round(t.top + k * g + t.off(x)) * w + x; if (bin[p] || bin[p - w] || bin[p + w]) c++; } return c; });
      const m = [...cov].sort((p, q) => p - q)[3], a = cov[0] < m * 0.62, b = cov[5] < m * 0.62;
      if (a === b) return t;
      return { ...t, n: 5, top: a ? t.top + g : t.top, bottom: b ? t.bottom - g : t.bottom };
    };
    for (const [a, b] of [[0, 1], [0.3, 0.7], [0.08, 0.45], [0.55, 0.92]]) {
      findLines(bin, w, h, Math.round(a * w), Math.round(b * w)).forEach(s => {
        if (b - a < 1 && s.n < 5) return;
        const t = trim(track(bin, w, h, s, (a + b) / 2 * w)); if (t.x1 - t.x0 < w * 0.2) return;
        const i = out.findIndex(o => { const x = (Math.max(o.x0, t.x0) + Math.min(o.x1, t.x1)) / 2; return Math.abs(at(o, x) - at(t, x)) < (o.bottom - o.top + t.bottom - t.top) / 2; });
        if (i < 0) out.push(t); else if (t.n > out[i].n || (t.n === out[i].n && t.x1 - t.x0 > (out[i].x1 - out[i].x0) * 1.05)) out[i] = t;
      });
    }
    // ずれの基準をページ中央にそろえる
    out.forEach(s => { const d = s.off(w / 2), f = s.off; s.top += d; s.bottom += d; s.off = x => f(x) - d; });
    return out.sort((p, q) => p.top - q.top);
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
          .some(x => touchesLine(bin, w, Math.round(prev.bottom + prev.off(x)), x) && touchesLine(bin, w, Math.round(s.top + s.off(x)), x));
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
    const span = (s, f) => f(...Array.from({ length: 21 }, (_, i) => s.off(s.x0 + (s.x1 - s.x0) * i / 20)));
    const sys = groups.map(g => { const l = g[g.length - 1]; return { g, t: g[0].top + span(g[0], Math.min), b: l.bottom + span(l, Math.max) }; });
    const cuts = [];
    for (let i = 0; i < sys.length - 1; i++) cuts.push(cutBetween(sys[i].b + 1, sys[i + 1].t - 1));
    const gaps = cuts.map((_, i) => sys[i + 1].t - sys[i].b).sort((a, b) => a - b);
    const edge = gaps.length ? gaps[gaps.length >> 1] * 0.6 : w * 0.06;

    // TAB譜(6線)の位置。数字で線が途切れて5本しか見つからないときは、もう1本を探して補う
    const row = y => { let b = 0; for (let d = -2; d <= 2; d++) { const v = ink[Math.round(y) + d] || 0; if (v > b) b = v; } return b / w; };
    const bend = v => Array.from({ length: 41 }, (_, i) => +(v.off(w * i / 40) / h).toFixed(5)); // 幅を40等分した位置での上下のずれ
    const tabOf = g => {
      const t = g.find(v => v.n === 6); if (t) return { top: t.top / h, bottom: t.bottom / h, off: bend(t) };
      const l = g[g.length - 1], p = (l.bottom - l.top) / (l.n - 1);
      if (g.length < 2 || l.n !== 5 || p < (g[0].bottom - g[0].top) / (g[0].n - 1) * 1.12) return null;
      return row(l.top - p) > row(l.bottom + p) ? { top: (l.top - p) / h, bottom: l.bottom / h, off: bend(l) } : { top: l.top / h, bottom: (l.bottom + p) / h, off: bend(l) };
    };

    return sys.map((s, i) => {
      let top = i ? cuts[i - 1] : s.t - edge, bottom = i < cuts.length ? cuts[i] : s.b + edge;
      top = Math.max(0, top, s.t - w * 0.13); bottom = Math.min(h, bottom, s.b + w * 0.1);
      return { top: top / h, bottom: bottom / h, tab: tabOf(s.g), staff: s.g[0].n === 5 ? { top: s.g[0].top / h, bottom: s.g[0].bottom / h, off: bend(s.g[0]) } : null, ...detectBars(bin, w, s.g) };
    });
  }

  // 譜表を上から下まで貫く縦線の列。少し傾いた線も拾う
  function barColumns(bin, w, g) {
    const len = Math.round(g.bottom - g.top) + 1, cols = [];
    for (let x = Math.max(4, g.x0 - 3); x <= Math.min(w - 5, g.x1 + 3); x++) {
      const y0 = Math.round(g.top + g.off(x)); let best = 0;
      for (let k = -3; k <= 3; k++) {
        let c = 0;
        for (let i = 0; i < len; i++) { const p = (y0 + i) * w + x + Math.round(k * (i / len - 0.5)); if (bin[p] || bin[p - 1] || bin[p + 1]) c++; }
        if (c > best) best = c;
      }
      if (best >= len * 0.95) cols.push(x);
    }
    return cols;
  }

  function detectBars(bin, w, group) {
    const last = group[group.length - 1];
    let x0 = Math.min(...group.map(g => g.x0)), x1 = Math.max(...group.map(g => g.x1));
    if (x1 - x0 < w * 0.1) { x0 = Math.round(w * 0.05); x1 = Math.round(w * 0.95); }
    // すべての譜表にある縦線だけを小節線とする。紙が傾いていると上下の譜表で位置がずれるので、その分は許す
    const mid = g => (g.top + g.bottom) / 2;
    let cols = barColumns(bin, w, last);
    group.slice(0, -1).forEach(g => { const c = barColumns(bin, w, g), tol = 2 + (mid(last) - mid(g)) * 0.025; cols = cols.filter(x => c.some(v => Math.abs(v - x) <= tol)); });
    if (!group.some(g => g.n === 6) && group.length === 1) { // 五線だけの段: 五線の上下へはみ出す線は、音符の棒や音部記号
      const gp = (last.bottom - last.top) / (last.n - 1), past = (x, y, dir) => { let c = 0; const n = Math.round(gp * 0.8); for (let k = 2; k <= n; k++) { const p = Math.round(y + dir * k) * w + x; if (bin[p] || bin[p - 1] || bin[p + 1]) c++; } return c >= (n - 1) * 0.7; };
      // 片側の一部の間だけに黒い所が接していれば、符頭のついた棒
      const held = x => [-1, 1].some(side => { let n = 0; for (let i = 0; i < 4; i++) { let hit = 0; for (const f of [0.35, 0.5, 0.65]) for (const q of [0.5, 0.75, 1]) hit += bin[Math.round(last.top + last.off(x) + (i + f) * gp) * w + x + side * Math.round(gp * q)]; if (hit > 7) n += 1 << i; } return n > 0 && n < 15 && n !== 6; }); // 6 = 反復記号の点
      const bad = cols.filter(x => held(x) || past(x, last.top + last.off(x), -1) || past(x, last.bottom + last.off(x), 1)); cols = cols.filter(x => !bad.some(b => Math.abs(b - x) <= 2));
    }
    const xs = [];
    cols.forEach(x => { // 複縦線・反復記号は1本にまとめる
      const l = xs[xs.length - 1];
      if (l && x - l.b < w * 0.022) l.b = x; else xs.push({ a: x, b: x });
    });
    const marks = [];
    xs.forEach(l => repeatDots(bin, w, group, l).forEach(type => marks.push({ type, x: (l.a + l.b) / 2 + (type === "repEnd" ? -0.02 : 0.02) * w, auto: true })));
    let inner = xs.map(l => (l.a + l.b) / 2).filter(x => x > x0 + w * 0.015 && x < x1 - w * 0.03);
    // 音部記号の直後の反復開始線は小節の始まりとみなす
    if (inner.length && inner[0] - x0 < w * 0.075) { const x = inner.shift(); if (group.length > 1 || marks.some(m => Math.abs(m.x - x) < w * 0.03)) x0 = x; } // 五線だけのときは拍子記号の4の縦線かもしれない
    marks.forEach(m => m.x = Math.min(x1 - 2, Math.max(x0 + 2, m.x)) / w);
    return { bars: [x0, ...inner, x1].map(x => x / w), marks };
  }

  // 太い縦線のすぐ隣に、上下2つの点だけがあれば反復記号とみなす
  function repeatDots(bin, w, group, l) {
    for (const g of group) {
      const gap = (g.bottom - g.top) / (g.n - 1);
      if (gap < 5 || l.b - l.a < gap * 0.6) continue;
      const top = g.top + g.off((l.a + l.b) / 2);
      const reach = Math.round(gap * 1.35), pairs = g.n === 6 ? [[1, 3], [2, 2]] : [[1, 2]];
      const space = k => [Math.round(top + gap * k + gap * 0.25), Math.round(top + gap * (k + 1) - gap * 0.25)];
      const scan = (k, dir) => { // 線の外側へ向かって黒い列を調べる
        const [y0, y1] = space(k), cols = [];
        for (let d = 1; d <= reach; d++) {
          const x = dir < 0 ? l.a - d : l.b + d; let c = 0;
          if (x < 0 || x >= w) break;
          for (let y = y0; y <= y1; y++) c += bin[y * w + x];
          if (c >= (y1 - y0 + 1) * 0.4) cols.push(d);
        }
        return cols;
      };
      const isDot = c => c.length >= gap * 0.2 && c.length <= gap * 0.85 && c[c.length - 1] - c[0] < gap * 0.9;
      const out = [];
      for (const [dir, type] of [[-1, "repEnd"], [1, "repStart"]]) {
        const ok = pairs.some(([p, q]) => {
          const a = scan(p, dir), b = scan(q, dir);
          if (!isDot(a) || !isDot(b) || Math.abs(a[0] - b[0]) > gap * 0.35) return false;
          for (let k = 0; k < g.n - 1; k++) if (k !== p && k !== q && scan(k, dir).length > gap * 0.15) return false;
          return true;
        });
        if (ok) out.push(type);
      }
      if (out.length) return out;
    }
    return [];
  }

  const api = { listBars, normalizeOrder, buildSteps, measureAt, orderFromMarks, songOrder, marksFromText, locate, slotSteps, binarize, estimateSkew, detectSystems };
  if (typeof module !== "undefined") module.exports = api; else root.Core = api;
})(typeof self !== "undefined" ? self : this);
