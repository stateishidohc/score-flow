/* 曲一覧と編集画面 */
(() => {
  const $ = id => document.getElementById(id);
  const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  let song = null, sel = null, urls = [], addTo = null, busy = false;

  let tt; const toast = (m, ms = 3500) => { $("toast").textContent = m; $("toast").hidden = false; clearTimeout(tt); tt = setTimeout(() => $("toast").hidden = true, ms); };
  const show = v => ["v-list", "v-edit", "v-play"].forEach(i => $(i).hidden = i !== v);
  const fail = e => { console.error(e); toast(e && e.name === "QuotaExceededError" ? "端末の空き容量が足りません" : "うまくいきませんでした: " + (e && e.message || e), 6000); };
  const save = () => { song.updated = Date.now(); return Store.saveSong(song).catch(fail); };
  const total = s => Core.listBars(s.systems).length;
  const run = async (msg, fn) => { if (busy) return; busy = true; toast(msg, 1e6); try { await fn(); } catch (e) { fail(e); } finally { busy = false; } };

  /* ----- 一覧 ----- */
  async function list() {
    show("v-list"); const songs = (await Store.songs()).sort((a, b) => b.updated - a.updated);
    $("empty").hidden = songs.length > 0; $("backup").disabled = !songs.length;
    $("songs").replaceChildren(...songs.map(s => el("li", {},
      el("div", { className: "name" }, el("b", { textContent: s.title }), el("small", { textContent: `${s.pages.length}ページ・${total(s)}小節・テンポ${s.bpm}` })),
      el("button", { textContent: "編集", onclick: () => edit(s) }),
      el("button", { textContent: "演奏する", className: "primary", onclick: () => { song = s; play("v-list"); } }))));
  }

  async function importFiles(files, title) {
    files = [...files]; if (!files.length) return;
    const target = addTo; addTo = null;
    await run("楽譜を読み取っています", async () => {
      const got = [];
      for (let i = 0; i < files.length; i++) { toast(`楽譜を読み取っています（${i + 1}/${files.length}）`, 1e6); got.push(await Importer.readPage(files[i])); }
      const base = target || { id: Store.uid(), title: title || (files[0].name || "").replace(/\.[^.]+$/, "") || "新しい曲", bpm: 80, beats: 4, count: 1, metro: "count", order: null, barBeats: [], pages: [], systems: [], slots: 0 };
      const next = { ...base, updated: Date.now(), pages: [...base.pages], systems: [...base.systems] };
      got.forEach(({ page, systems }) => { next.pages.push({ id: page.id, w: page.w, h: page.h }); next.systems.push(...systems); });
      await Store.saveAll(next, got.map(g => g.page));
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
      await edit(next);
      const miss = got.filter(g => !g.systems.length).length, n = got.reduce((a, g) => a + g.systems.length, 0);
      toast(miss ? `${miss}ページで段が見つかりませんでした。「段を足す」で指定してください` : `${n}段を見つけました。枠と小節線を確かめてください`, 6000);
    });
  }
  const pick = target => { addTo = target; $("file").value = ""; $("file").click(); };
  $("file").onchange = e => importFiles(e.target.files);
  $("add").onclick = () => pick(null);
  $("paste").onclick = async () => {
    try {
      const out = [];
      for (const it of await navigator.clipboard.read()) { const t = it.types.find(t => t.startsWith("image/")); if (t) out.push(await it.getType(t)); }
      if (out.length) importFiles(out); else toast("コピーされた画像がありません");
    } catch (e) { toast("画像を貼り付けられませんでした。画像を保存してから「楽譜画像から曲を追加」を使ってください", 6000); }
  };
  addEventListener("paste", e => { const f = [...(e.clipboardData ? e.clipboardData.files : [])].filter(f => f.type.startsWith("image/")); if (f.length && !$("v-list").hidden) importFiles(f); });
  $("sample").onclick = async () => {
    try { importFiles(await Promise.all([1, 2].map(async i => (await fetch(`sample/sample-${i}.jpg`)).blob())), "サンプル曲"); } catch (e) { fail(e); }
  };

  /* ----- 書き出し・読み込み ----- */
  const dataURL = b => new Promise((ok, ng) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ng(r.error); r.readAsDataURL(b); });
  $("backup").onclick = () => run("書き出しています", async () => {
    const parts = ['{"app":"score-flow","version":1,"songs":[']; // 1曲ずつ連結してメモリを抑える
    const songs = await Store.songs();
    for (let i = 0; i < songs.length; i++) {
      const images = {}; for (const p of songs[i].pages) images[p.id] = await dataURL((await Store.page(p.id)).blob);
      parts.push((i ? "," : "") + JSON.stringify({ song: songs[i], images }));
    }
    parts.push("]}");
    const a = el("a", { href: URL.createObjectURL(new Blob(parts, { type: "application/json" })), download: `楽譜の控え-${new Date().toLocaleDateString("sv")}.json` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); toast(`${songs.length}曲を書き出しました`);
  });
  $("restore").onclick = () => { $("file-backup").value = ""; $("file-backup").click(); };
  $("file-backup").onchange = e => { const f = e.target.files[0]; if (f) restore(f); };
  const restore = f => run("読み込んでいます", async () => {
    let d; try { d = JSON.parse(await f.text()); } catch (e) { d = null; }
    if (!d || d.app !== "score-flow" || !Array.isArray(d.songs)) throw new Error("このアプリで書き出したファイルではありません");
    const have = new Map((await Store.songs()).map(s => [s.id, s])); let n = 0, skip = 0;
    for (const { song: s, images } of d.songs) {
      if (have.has(s.id) && have.get(s.id).updated >= s.updated) { skip++; continue; } // 端末側が新しければ残す
      const pages = [];
      for (const p of s.pages) {
        if (!/^data:image\//.test(images[p.id] || "")) throw new Error("画像が欠けています");
        pages.push({ id: p.id, w: p.w, h: p.h, blob: await (await fetch(images[p.id])).blob() });
      }
      await Store.saveAll(s, pages); n++;
    }
    await list(); toast(`${n}曲を読み込みました` + (skip ? `（${skip}曲は端末側が同じか新しいため、そのまま）` : ""));
  });

  /* ----- 編集 ----- */
  async function edit(s) {
    song = s; sel = null; show("v-edit"); $("sysbar").hidden = true; $("o-form").hidden = true;
    $("title").value = s.title; $("beats").value = s.beats; $("count").value = s.count; $("metro").value = s.metro;
    urls.forEach(URL.revokeObjectURL); urls = [];
    const nodes = [];
    for (const p of s.pages) {
      const u = URL.createObjectURL((await Store.page(p.id)).blob); urls.push(u);
      const d = el("div", { className: "page" }); d.dataset.id = p.id; d.style.aspectRatio = `${p.w}/${p.h}`;
      d.append(el("img", { src: u, alt: "楽譜のページ", draggable: false }), el("button", { textContent: "段を足す", onclick: () => addSystem(p.id) }));
      nodes.push(d);
    }
    $("pages").replaceChildren(...nodes); drawSystems(); side();
  }

  function sortSystems() {
    const pi = Object.fromEntries(song.pages.map((p, i) => [p.id, i]));
    song.systems.sort((a, b) => pi[a.page] - pi[b.page] || a.top - b.top);
  }
  function addSystem(page) {
    const mine = song.systems.filter(s => s.page === page), like = mine[mine.length - 1];
    const h = like ? like.bottom - like.top : 0.15, top = Math.min(1 - h, like ? like.bottom : 0.1);
    const x = like ? [like.bars[0], like.bars[like.bars.length - 1]] : [0.06, 0.94];
    sel = { page, top, bottom: top + h, bars: even(x[0], x[1], 4) };
    song.systems.push(sel); changed();
  }
  const even = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
  function changed() { sortSystems(); drawSystems(); side(); save(); }

  function drawSystems() {
    document.querySelectorAll(".sys").forEach(e => e.remove());
    let no = 1;
    song.systems.forEach((s, i) => {
      const box = el("div", { className: "sys" + (s === sel ? " on" : "") }), page = document.querySelector(`.page[data-id="${s.page}"]`);
      const place = () => { box.style.top = s.top * 100 + "%"; box.style.height = (s.bottom - s.top) * 100 + "%"; }; place();
      s.bars.forEach((x, k) => {
        const b = el("i", { className: "bl" }); b.style.left = x * 100 + "%"; box.append(b);
        if (k < s.bars.length - 1) { const t = el("span", { className: "no", textContent: no++ }); t.style.left = x * 100 + "%"; box.append(t); }
      });
      [["t", "上端", "top"], ["b", "下端", "bottom"]].forEach(([c, label, key]) => {
        const h = el("div", { className: "h " + c, textContent: label });
        h.onclick = e => e.stopPropagation();
        h.onpointerdown = e => {
          e.preventDefault(); e.stopPropagation(); h.setPointerCapture(e.pointerId);
          const y0 = e.clientY, v0 = s[key], H = page.clientHeight;
          h.onpointermove = m => {
            const v = v0 + (m.clientY - y0) / H;
            s[key] = key === "top" ? Math.max(0, Math.min(s.bottom - 0.03, v)) : Math.min(1, Math.max(s.top + 0.03, v)); place();
          };
          h.onpointerup = h.onpointercancel = () => { h.onpointermove = h.onpointerup = h.onpointercancel = null; changed(); };
        };
        box.append(h);
      });
      box.onclick = e => {
        if (s !== sel) { sel = s; drawSystems(); return; }
        // 選択中の段: 線の近くなら消し、離れていれば足す
        const r = box.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, near = 16 / r.width;
        const k = s.bars.findIndex(b => Math.abs(b - x) < near);
        if (k >= 0) { if (s.bars.length <= 2) return toast("1小節より減らせません"); s.bars.splice(k, 1); }
        else { s.bars.push(x); s.bars.sort((a, b) => a - b); }
        changed();
      };
      page.append(box);
      if (s === sel) $("sysname").textContent = `${i + 1}段目・${s.bars.length - 1}小節　段の中をタップすると小節線を足せます。線をタップすると消えます。`;
    });
    $("sysbar").hidden = !sel;
  }
  document.querySelectorAll("[data-bars]").forEach(b => b.onclick = () => {
    const n = sel.bars.length - 1 + +b.dataset.bars; if (n < 1) return;
    sel.bars = even(sel.bars[0], sel.bars[sel.bars.length - 1], n); changed();
  });
  $("sys-del").onclick = () => { song.systems = song.systems.filter(s => s !== sel); sel = null; changed(); };
  $("sys-close").onclick = () => { sel = null; drawSystems(); };

  const num = (v, label, fn, min = 1, max = 999) => { const i = el("input", { type: "number", inputMode: "numeric", value: v, min, max }); i.setAttribute("aria-label", label); i.onchange = () => { const n = Math.round(+i.value); if (n >= min && n <= max) fn(n); side(); save(); }; return i; };
  function side() {
    $("bpm").value = song.bpm;
    const n = total(song), order = Core.normalizeOrder(song.order, n);
    $("order").replaceChildren(...order.map((r, i) => el("li", {},
      num(r.from, "開始小節", v => { order[i].from = v; if (order[i].to < v) order[i].to = v; song.order = order; }, 1, n), "〜",
      num(r.to, "終了小節", v => { order[i].to = v; if (order[i].from > v) order[i].from = v; song.order = order; }, 1, n),
      el("button", { textContent: "消す", disabled: order.length < 2, onclick: () => { order.splice(i, 1); song.order = order; side(); save(); } }))));
    $("odd").replaceChildren(...song.barBeats.map((b, i) => el("li", {}, "小節", num(b.bar, "小節番号", v => b.bar = v), "は", num(b.beats, "拍数", v => b.beats = v, 1, 16), "拍",
      el("button", { textContent: "消す", onclick: () => { song.barBeats.splice(i, 1); side(); save(); } }))));
    const { totalBeats } = Core.buildSteps(song), sec = Math.round(totalBeats * 60 / song.bpm);
    $("summary").textContent = n ? `${order.map(r => `${r.from}〜${r.to}`).join(" → ")}（約${Math.floor(sec / 60)}分${sec % 60}秒）` : "段がまだありません";
    $("play").disabled = !n;
  }
  $("title").onchange = e => { song.title = e.target.value.trim() || "新しい曲"; e.target.value = song.title; save(); };
  const setBpm = v => { song.bpm = Math.min(300, Math.max(20, Math.round(v) || song.bpm)); side(); save(); };
  $("bpm").onchange = e => setBpm(+e.target.value);
  document.querySelectorAll("[data-bpm]").forEach(b => b.onclick = () => setBpm(song.bpm + +b.dataset.bpm));
  let taps = [];
  $("tap").onclick = () => {
    const t = performance.now(); if (taps.length && t - taps[taps.length - 1] > 2500) taps = [];
    taps.push(t); if (taps.length > 8) taps.shift();
    if (taps.length >= 3) setBpm(60000 * (taps.length - 1) / (t - taps[0])); else toast("拍に合わせて続けてタップしてください", 1500);
  };
  $("beats").onchange = e => { song.beats = +e.target.value; side(); save(); };
  $("count").onchange = e => { song.count = +e.target.value; save(); };
  $("metro").onchange = e => { song.metro = e.target.value; save(); };
  $("odd-add").onclick = () => { song.barBeats.push({ bar: 1, beats: 1 }); side(); save(); };
  $("o-add").onclick = () => { const n = total(song); if (!n) return; song.order = [...Core.normalizeOrder(song.order, n), { from: 1, to: n }]; side(); save(); };
  $("o-reset").onclick = () => { song.order = null; side(); save(); };

  function form(fields, apply, err) {
    const f = $("o-form"); f.hidden = false; f.noValidate = true;
    f.replaceChildren(...fields.map(([k, label]) => el("label", {}, label, el("input", { type: "number", inputMode: "numeric", name: k }))),
      el("div", { className: "row" }, el("button", { type: "submit", className: "primary", textContent: "演奏順に入れる" }), el("button", { type: "button", textContent: "やめる", onclick: () => f.hidden = true })));
    f.onsubmit = e => {
      e.preventDefault(); const v = {}; fields.forEach(([k]) => v[k] = Math.round(+f.elements[k].value) || null);
      const o = apply(v, total(song)); if (!o) return toast(err, 5000);
      song.order = o; f.hidden = true; side(); save();
    };
  }
  $("o-rep").onclick = () => form([["a", "繰り返しの最初の小節"], ["b", "繰り返しの最後の小節"], ["e", "1番かっこの最初の小節（あれば）"]],
    (v, n) => v.a && v.b && Core.addRepeat(song.order, n, v.a, v.b, v.e), "小節番号を確かめてください。繰り返しは1つの区間の中に収まる必要があります");
  $("o-ds").onclick = () => form([["j", "D.C.・D.S.のある小節"], ["b", "戻り先の小節"], ["u", "戻ったあと、弾き終わる小節（Fine・to Coda）"], ["c", "Codaの最初の小節（あれば）"]],
    (v, n) => v.j && v.b && v.u && Core.addJump(song.order, n, v.j, v.b, v.u, v.c), "小節番号を確かめてください。戻り先は、D.C.・D.S.の小節より前にします");

  $("back").onclick = () => list().catch(fail);
  $("pg-add").onclick = () => pick(song);
  $("del").onclick = async () => { if (confirm(`「${song.title}」を楽譜ごと削除します。元に戻せません。`)) { try { await Store.remove(song); await list(); } catch (e) { fail(e); } } };

  let from = "v-edit";
  async function play(f) {
    if (!total(song)) return edit(song);
    from = f; show("v-play"); try { await Player.open(song); } catch (e) { fail(e); leave(); }
  }
  const leave = () => { Player.close(); from === "v-list" ? list().catch(fail) : (show("v-edit"), side()); };
  $("play").onclick = () => play("v-edit"); $("p-exit").onclick = leave;

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  window.App = { importFiles, restore }; // 動作確認用
  list().catch(fail);
})();
