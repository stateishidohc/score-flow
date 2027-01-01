/* ギターの音を計算で作る (Karplus-Strong 法)。録音素材は使わない */
const Guitar = (() => {
  const bufs = new Map(); let ctx = null, out = null, voices = [];
  function pluck(ac, midi) {
    const key = ac.sampleRate + ":" + midi; if (bufs.has(key)) return bufs.get(key);
    const sr = ac.sampleRate, f = 440 * Math.pow(2, (midi - 69) / 12), damp = Math.max(0.05, 0.38 - (midi - 40) * 0.0105), P = sr / f - damp, n = Math.floor(P), frac = P - n, len = Math.floor(sr * Math.min(4, 2.2 + 60 / midi));
    const b = ac.createBuffer(1, len, sr), y = b.getChannelData(0), line = new Float32Array(n + 1);
    let seed = midi * 7919 + 1, lp = 0; const rnd = () => (seed = (seed * 16807) % 2147483647) / 1073741823.5 - 1;
    const exc = new Float32Array(n + 1), soft = 0.45; for (let i = 0; i <= n; i++) exc[i] = lp += soft * (rnd() - lp);
    const pos = Math.max(1, Math.round(n * 0.2)); // 弦をはじく位置による倍音の欠け
    for (let i = 0; i <= n; i++) line[i] = exc[i] - 0.85 * exc[(i + n + 1 - pos) % (n + 1)];
    const t60 = Math.max(2, 7.5 - (midi - 40) * 0.08), g = Math.pow(0.001, 1 / (f * t60));
    let p = 0, z = 0, peak = 0;
    for (let i = 0; i < len; i++) {
      const a = line[p], q = line[(p + 1) % (n + 1)], v = a * frac + q * (1 - frac); // 端数の遅れを補間して音程を合わせる
      const s = g * ((1 - damp) * v + damp * z); z = v; y[i] = a; line[p] = s; p = (p + 1) % (n + 1); peak = Math.max(peak, Math.abs(a));
    }
    const fade = Math.floor(sr * 0.15); for (let i = 0; i < len; i++) y[i] *= 0.8 / peak * (1 + (midi - 40) * 0.01) * Math.min(1, i / 24, (len - i) / fade);
    bufs.set(key, b); return b;
  }
  function setup(ac) {
    if (ctx === ac) return; ctx = ac; bufs.clear(); voices = [];
    const eq = (type, f, g, q) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.gain.value = g; if (q) b.Q.value = q; return b; };
    const chain = [ac.createGain(), eq("highpass", 65, 0), eq("peaking", 110, 4, 1.4), eq("peaking", 215, 3, 1.6), eq("highshelf", 4200, -7)]; chain[0].gain.value = 1.1;
    chain.reduce((a, b) => (a.connect(b), b)); const last = chain[chain.length - 1];
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.connect(ac.destination); last.connect(comp);
    const n = Math.floor(ac.sampleRate * 0.9), ir = ac.createBuffer(2, n, ac.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3.5); }
    const cv = ac.createConvolver(), wet = ac.createGain(); cv.buffer = ir; wet.gain.value = 0.16; last.connect(cv).connect(wet).connect(comp);
    out = chain[0];
  }
  return {
    context() { // 消音スイッチが入っていても鳴るようにする(iPad)
      try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e) { /* 非対応 */ }
      if (!this.ac) this.ac = new (window.AudioContext || window.webkitAudioContext)();
      this.ac.resume(); return this.ac;
    },
    prepare(ac, midis) { setup(ac); new Set(midis).forEach(m => pluck(ac, m)); },
    play(ac, t, string, midi, vel) {
      setup(ac); this.mute(string, t);
      const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = pluck(ac, midi); g.gain.value = vel; s.connect(g).connect(out); s.start(t);
      const v = { string, s, g, vel }; voices.push(v); s.onended = () => { voices = voices.filter(o => o !== v); };
    },
    mute(string, t) { // 同じ弦の前の音を止める
      voices.filter(v => v.string === string && !v.off).forEach(v => { v.off = true; v.g.gain.setValueAtTime(v.vel, t); v.g.gain.linearRampToValueAtTime(0, t + 0.02); v.s.stop(t + 0.03); });
    },
    stop() { voices.forEach(v => { try { v.g.gain.cancelScheduledValues(0); v.g.gain.setTargetAtTime(0, ctx.currentTime, 0.03); v.s.stop(ctx.currentTime + 0.2); } catch (e) { /* 終了済み */ } }); voices = []; },
  };
})();

/* 読み取った音 → 発音の列 */
const Notes = {
  has: song => song.systems.some(s => s.notes && s.notes.length),
  tol: s => (s.tabGap || 0.009) * 0.6,
  inBar: (s, i) => (s.notes || []).filter(n => n.x < s.bars[s.bars.length - 1] + 0.01 && Core.measureAt(s, n.x) === i),
  midi: (song, n) => (Tab.TUNINGS[song.tuning] || Tab.TUNINGS["標準"])[n.s] + n.f + (song.capo || 0),
  bar(song, s, i, beats) { return Tab.measure(this.inBar(s, i), s.bars[i + 1], beats, this.tol(s), (s.on || []).filter(o => Core.measureAt(s, o.x) === i), song.compound); },
  events(song, steps) {
    const memo = new Map(), ev = [];
    steps.forEach(st => st.measures.forEach(m => {
      const key = st.sys + ":" + m.idx + ":" + m.beats;
      if (!memo.has(key)) memo.set(key, this.bar(song, song.systems[st.sys], m.idx, m.beats));
      memo.get(key).cols.forEach(c => { if (c.t < m.beats - 1e-6) ev.push({ beat: m.start + c.t, strong: c.t === 0, notes: c.notes.map(n => ({ s: n.s, midi: this.midi(song, n) })).sort((a, b) => a.midi - b.midi) }); });
    }));
    return ev;
  },
  fire(ac, t, e) { e.notes.forEach((n, i) => Guitar.play(ac, t + i * 0.007, n.s, n.midi, (e.strong ? 0.95 : 0.8) * (e.notes.length > 3 ? 0.75 : 1) * (n.s > 2 ? 1 : 0.92))); },
};
