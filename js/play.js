/* 演奏画面 */
const Player = (() => {
  const $ = id => document.getElementById(id);
  const SWAP = 0.3; // 段の3割まで弾いたら、弾き終えた場所を先の段に差し替える
  let song, steps, total, pages, slots, slotH, shown, playing, base, t0, raf, ac, nextClick, gate = 0, events = [], nextEv = 0, acOff = null, lock, opened = false, gen = 0, starting = false;
  const mod = (a, n) => ((a % n) + n) % n;
  const now = () => performance.now() / 1000;
  const lead = () => song.lead === undefined ? 5 : song.lead; // 構えるための準備(秒)。このあと拍のカウントに入る
  const counts = () => (song.count || 1) * song.beats;
  const beatNow = () => playing ? base + (now() - t0) * song.bpm / 60 : base;

  async function open(s) {
    const my = ++gen;
    song = s;
    ({ steps, totalBeats: total } = Core.buildSteps(song));
    events = Notes.events(song, steps); sound();
    pages = {};
    const target = Math.min(1900, Math.max(screen.width, screen.height) * (window.devicePixelRatio || 1));
    for (const p of song.pages) {
      if (!steps.some(st => song.systems[st.sys].page === p.id)) continue;
      const im = await Importer.loadImage((await Store.page(p.id)).blob);
      if (my !== gen) return;
      const k = Math.min(1, target / p.w), c = Importer.canvas(p.w * k, p.h * k);
      const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(im, 0, 0, c.width, c.height);
      pages[p.id] = c;
    }
    playing = false; base = gate = 0; opened = true;
    $("p-slots").value = song.slots || 0;
    layout(); update(); keepAwake();
  }

  function crop(sys) { // 左右の余白を落として大きく見せる
    const c = pages[sys.page], a = Math.max(0, sys.bars[0] - 0.025), b = Math.min(1, sys.bars[sys.bars.length - 1] + 0.02);
    return { c, x: a * c.width, w: (b - a) * c.width, y: sys.top * c.height, h: (sys.bottom - sys.top) * c.height };
  }

  function layout() {
    const st = $("stage"), W = st.clientWidth - 8, H = st.clientHeight;
    const hs = steps.map(s => { const r = crop(song.systems[s.sys]); return r.h * W / r.w; }).sort((a, b) => a - b);
    const typical = hs[Math.floor(hs.length * 0.8)] || H / 2;
    const n = +song.slots || Math.max(2, Math.min(6, Math.floor(H / (typical * 0.97))));
    slots = Math.min(n, Math.max(1, steps.length));
    slotH = Math.min(H / slots, Math.max(typical * 1.25, H / 6));
    st.textContent = ""; shown = new Array(slots).fill(-1);
    for (let i = 0; i < slots; i++) {
      const d = document.createElement("div"); d.className = "slot";
      d.style.top = i * slotH + "px"; d.style.height = slotH + "px"; st.append(d);
      d.addEventListener("click", () => { if (shown[i] >= 0) seek(steps[shown[i]].start); });
    }
  }

  function paint(el, k) {
    const step = steps[k], sys = song.systems[step.sys], r = crop(sys), W = el.clientWidth - 8, H = el.clientHeight;
    const s = Math.min(W / r.w, H / r.h), w = r.w * s, h = r.h * s, x0 = 8 + (W - w) / 2, y0 = (H - h) / 2, dpr = window.devicePixelRatio || 1;
    const c = Importer.canvas(w * dpr, h * dpr); c.style.cssText = `left:${x0}px;top:${y0}px;width:${w}px;height:${h}px`;
    const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(r.c, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
    el.textContent = ""; el.append(c);
    el._x = i => x0 + (sys.bars[i] * r.c.width - r.x) * s;
    const box = (cls, a, b) => { const d = document.createElement("div"); d.className = cls; d.style.cssText = `left:${a}px;width:${Math.max(0, b - a)}px;top:0;bottom:0`; el.append(d); return d; };
    if (step.first > 0) box("off", x0, el._x(step.first)); // この回では弾かない小節を薄くする
    if (step.last < sys.bars.length - 2) box("off", el._x(step.last + 1), x0 + w);
    el._now = box("now", 0, 0); el._m = -1;
    const prev = steps[k - 1];
    if (prev && step.measures[0].num !== prev.measures[prev.measures.length - 1].num + 1) {
      const j = document.createElement("div"); j.className = "jump"; j.textContent = `小節${step.measures[0].num}へ`; el.append(j);
    }
  }

  function update() {
    const b = beatNow(), beat = Math.max(gate, b), L = Core.locate(steps, beat);
    const want = Core.slotSteps(steps.length, slots, L.step, L.progress, SWAP);
    [...$("stage").children].forEach((el, i) => {
      if (want[i] !== shown[i]) { shown[i] = want[i]; if (want[i] >= 0) paint(el, want[i]); }
      const cur = want[i] === L.step;
      el.classList.toggle("cur", cur); el.classList.toggle("next", want[i] === L.step + 1);
      el.classList.toggle("done", want[i] >= 0 && want[i] < L.step);
      const m = cur ? L.measure : -1;
      if (el._now && el._m !== m) {
        el._m = m;
        if (m < 0) el._now.style.width = 0;
        else { const q = steps[L.step].measures[m].idx, a = el._x(q); el._now.style.left = a + "px"; el._now.style.width = el._x(q + 1) - a + "px"; }
      }
    });
    const ci = $("count-in"); ci.hidden = !(playing && b < gate);
    if (!ci.hidden) {
      const ready = gate - counts() - b, wait = ready > 1e-6; ci.classList.toggle("ready", wait);
      const t = wait ? Math.ceil(ready * 60 / song.bpm) : mod(Math.floor(b - gate + 1e-6), song.beats) + 1, left = Math.ceil((gate - b) / song.beats - 1e-6);
      const html = wait ? `<small>構えてください</small>${t}<small>このあと${counts()}拍数えて始まります</small>` : `<small>${left > 1 ? `あと${left}小節` : "次から弾きます"}</small>${t}`;
      if (ci._h !== html) ci.innerHTML = ci._h = html;
    }
    $("p-bar").firstElementChild.style.transform = `scaleX(${Math.min(1, beat / total)})`;
    $("p-pos").textContent = `小節 ${steps[L.step].measures[L.measure].num}`;
    $("p-bpm").textContent = song.bpm;
    $("p-go").textContent = playing ? "一時停止" : base >= total ? "もう一度" : base > 0 ? "再開" : "スタート";
    if (playing && b >= total) { playing = false; base = total; update(); }
  }

  function loop() { if (!opened) return; update(); if (playing) { clicks(); raf = requestAnimationFrame(loop); } }

  // お手本のギター
  function sound() { const b = $("p-snd"); b.setAttribute("aria-pressed", !!song.guitar); b.textContent = song.guitar ? "お手本 入" : "お手本 切"; }
  // 画面の時計と音の時計の差は一度だけ測り、発音の間隔が揺れないようにする
  function when(beat, b, spb) {
    const d = ac.currentTime - now(); if (acOff === null || Math.abs(d - acOff) > 0.04) acOff = d;
    return Math.max(ac.currentTime, acOff + now() + (beat - b) * spb);
  }
  function strum(b, spb) {
    while (nextEv < events.length && events[nextEv].beat < b - 0.1) nextEv++;
    while (nextEv < events.length && (events[nextEv].beat - b) * spb < 0.12) { const e = events[nextEv++]; if (song.guitar) Notes.fire(ac, when(e.beat, b, spb), e); }
  }
  const rewind = at => { Guitar.stop(); nextEv = events.findIndex(e => e.beat >= at - 1e-6); if (nextEv < 0) nextEv = events.length; };

  function clicks() {
    if (!ac || ac.state !== "running") return;
    const b = beatNow(), spb = 60 / song.bpm;
    strum(b, spb);
    if (song.metro === "off") return;
    if (nextClick < b - 0.5) nextClick = Math.ceil(b); // 裏から戻ったとき、過ぎた拍は鳴らさない
    while ((nextClick - b) * spb < 0.12) {
      const k = nextClick++;
      if (k >= total || (k >= gate && song.metro !== "on")) continue;
      const strong = k < gate ? mod(k - gate, song.beats) === 0 : steps[Core.locate(steps, k).step].measures.some(m => m.start === k);
      const t = when(k, b, spb), o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = strong ? 1500 : 1000; g.gain.setValueAtTime(k < gate ? 0.5 : 0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
      o.connect(g).connect(ac.destination); o.start(t); o.stop(t + 0.06);
    }
  }

  async function start() {
    if (starting) return; starting = true; const my = gen;
    if (base >= total) base = 0;
    try { ac = Guitar.context(); Guitar.prepare(ac, events.flatMap(e => e.notes.map(n => n.midi))); } catch (e) { ac = null; }
    // 音の準備が整ってから時計を進める(最初のカウントが鳴らないのを防ぐ)
    if (ac && ac.state !== "running") await Promise.race([ac.resume().catch(() => {}), new Promise(r => setTimeout(r, 800))]);
    starting = false; if (my !== gen || !opened) return;
    // 途中からの再開も小節の頭に戻り、カウントを入れて始める
    const L = Core.locate(steps, Math.max(0, base)), at = steps[L.step].measures[L.measure].start;
    gate = at; base = at - counts() - lead() * song.bpm / 60; // gate より前は準備とカウント
    rewind(at); acOff = null; playing = true; t0 = now(); nextClick = Math.ceil(at - counts()); keepAwake();
    cancelAnimationFrame(raf); loop();
  }
  function pause() { base = gate = Math.max(gate, beatNow()); playing = false; Guitar.stop(); update(); }
  function seek(b) { base = gate = Math.min(Math.max(0, b), total); t0 = now(); nextClick = Math.ceil(base); rewind(base); update(); }
  function move(d) { const L = Core.locate(steps, Math.max(gate, beatNow())); const k = Math.min(steps.length - 1, Math.max(0, L.step + d)); seek(steps[k].start); }
  function tempo(v) { const b = beatNow(); song.bpm = Math.min(300, Math.max(20, v)); if (!opened) return; base = b; t0 = now(); update(); }
  // 演奏画面のメニューで拍子やチューニングを変えたとき、弾いている小節を保ったまま作り直す
  function change(fn) {
    if (!opened) return fn();
    const b = beatNow(), at = Math.max(gate, b), before = playing && b < gate ? b - gate : 0, end = base >= total && !playing, L = Core.locate(steps, at), o = steps[L.step].measures[L.measure], f = (at - o.start) / o.beats;
    fn();
    ({ steps, totalBeats: total } = Core.buildSteps(song)); events = Notes.events(song, steps);
    if (ac) Guitar.prepare(ac, events.flatMap(e => e.notes.map(n => n.midi)));
    const m = steps[L.step].measures[L.measure]; gate = end ? total : m.start + f * m.beats; base = gate + before; t0 = now(); nextClick = Math.ceil(Math.max(base, gate - counts())); rewind(gate); update();
  }
  const relayout = () => { if (opened) { layout(); update(); } };

  async function keepAwake() {
    try { if (opened && navigator.wakeLock && document.visibilityState === "visible" && (!lock || lock.released)) lock = await navigator.wakeLock.request("screen"); } catch (e) { /* 非対応・省電力時 */ }
  }
  function close() { gen++; opened = playing = false; cancelAnimationFrame(raf); Guitar.stop(); if (lock) lock.release().catch(() => {}); lock = null; pages = {}; $("stage").textContent = ""; if (ac) ac.suspend(); }

  $("p-snd").onclick = async () => {
    if (!song.guitar && !Notes.has(song)) {
      if (playing) pause();
      if (!await App.readNotes(song)) return;
      if (!opened) return; events = Notes.events(song, steps);
    }
    song.guitar = !song.guitar; if (!song.guitar) Guitar.stop(); else if (ac) Guitar.prepare(ac, events.flatMap(e => e.notes.map(n => n.midi)));
    sound(); Store.saveSong(song);
  };
  $("p-go").onclick = () => playing ? pause() : start();
  $("p-top").onclick = () => { playing = false; seek(0); };
  $("p-prev").onclick = () => move(-1); $("p-next").onclick = () => move(1);
  $("p-slow").onclick = () => App.setBpm(song.bpm - 2); $("p-fast").onclick = () => App.setBpm(song.bpm + 2);
  $("p-slots").onchange = e => { song.slots = +e.target.value; Store.saveSong(song); layout(); update(); };
  document.addEventListener("visibilitychange", () => { if (!opened) return; if (document.hidden) { if (playing) pause(); } else keepAwake(); });
  let rt; addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { if (opened) { layout(); update(); } }, 150); });
  addEventListener("keydown", e => {
    if (!opened || /SELECT|INPUT/.test(e.target.tagName)) return;
    const f = { " ": () => playing ? pause() : start(), ArrowRight: () => move(1), ArrowDown: () => move(1), PageDown: () => move(1), ArrowLeft: () => move(-1), ArrowUp: () => move(-1), PageUp: () => move(-1) }[e.key];
    if (f) { e.preventDefault(); f(); }
  });
  return { open, close, tempo, change, relayout, state: () => ({ beat: beatNow(), playing, slots, shown: shown && [...shown], steps, total }) };
})();
