/* 曲一覧と編集画面 */
(() => {
  const $ = id => document.getElementById(id);
  const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const VER = 3; // 段と小節の読み取り方の版。古い曲には読み直しを案内する
  let song = null, sel = null, urls = [], addTo = null, busy = false, placing = false, armed = null;

  let tt; const toast = (m, ms = 3500) => { $("toast").textContent = m; $("toast").hidden = false; clearTimeout(tt); tt = setTimeout(() => $("toast").hidden = true, ms); };
  const show = v => {
    ["v-list", "v-edit", "v-notes", "v-play"].forEach(i => $(i).hidden = i !== v);
    (v === "v-play" ? $("p-body") : document.querySelector(".edit")).prepend($("menu")); menu();
  };
  // 左メニューの開閉。編集画面と演奏画面で別々に覚える
  const shut = {};
  const menuKey = () => $("v-play").hidden ? "edit" : "play";
  function menu(toggle) {
    const k = menuKey();
    if (!(k in shut)) { let v = null; try { v = localStorage.getItem("menu-" + k); } catch (e) { /* 保存不可 */ } shut[k] = v ? v === "shut" : k === "play" && innerWidth <= 950; }
    if (toggle) { shut[k] = !shut[k]; try { localStorage.setItem("menu-" + k, shut[k] ? "shut" : "open"); } catch (e) { /* 保存不可 */ } }
    (k === "play" ? $("p-body") : document.querySelector(".edit")).classList.toggle("shut", shut[k]);
    document.querySelectorAll("[data-menu]").forEach(b => b.setAttribute("aria-expanded", !shut[k]));
    if (toggle) Player.relayout();
  }
  document.querySelectorAll("[data-menu]").forEach(b => b.onclick = () => menu(true));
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

  const isPdf = f => f.type === "application/pdf" || /\.pdf$/i.test(f.name || "");
  const isImage = f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|gif)$/i.test(f.name || "");

  // 長いPDF(曲集など)は、使うページだけを選んでもらう
  function askPages(n) {
    if (n <= 12) return Array.from({ length: n }, (_, i) => i + 1);
    for (let msg = ""; ;) {
      const v = prompt(`${msg}このPDFは${n}ページあります。取り込むページを入力してください（例: 5-8）`, "1-4");
      if (v === null) return [];
      const m = v.normalize("NFKC").match(/^\s*(\d+)\s*(?:[-~〜ー]\s*(\d+))?\s*$/), a = m && +m[1], b = m && +(m[2] || m[1]);
      if (m && a >= 1 && a <= b && b <= n && b - a < 40) return Array.from({ length: b - a + 1 }, (_, i) => a + i);
      msg = "ページの指定を読み取れませんでした（一度に40ページまで）。";
    }
  }

  async function importFiles(files, title, target = null) {
    files = [...files].filter(f => isPdf(f) || isImage(f));
    if (!files.length) return toast("楽譜は、JPEGなどの画像かPDFを選んでください");
    await run("楽譜を読み取っています", async () => {
      const got = [];
      for (let i = 0; i < files.length; i++) {
        const label = files.length > 1 ? `${i + 1}/${files.length}` : "";
        toast(`楽譜を読み取っています${label && `（${label}）`}`, 1e6);
        if (!isPdf(files[i])) { got.push(await Importer.readPage(files[i])); continue; }
        const pdf = await Importer.openPdf(files[i]);
        try {
          const list = askPages(pdf.doc.numPages);
          for (let k = 0; k < list.length; k++) { toast(`PDFを読み取っています（${k + 1}/${list.length}ページ）`, 1e6); got.push(await Importer.readPdfPage(pdf, list[k])); }
        } finally { pdf.close(); }
      }
      if (!got.length) return toast("取り込みをやめました");
      const base = target || { id: Store.uid(), title: title || (files[0].name || "").replace(/\.[^.]+$/, "") || "新しい曲", bpm: 80, beats: 4, count: 1, metro: "count", order: null, barBeats: [], pages: [], systems: [], slots: 0, ver: VER };
      const next = { ...base, updated: Date.now(), pages: [...base.pages], systems: [...base.systems] };
      got.forEach(({ page, systems }) => { next.pages.push({ id: page.id, w: page.w, h: page.h, ...(page.digits ? { digits: page.digits } : {}) }); next.systems.push(...systems); });
      await Store.saveAll(next, got.map(g => g.page));
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
      await edit(next);
      const miss = got.filter(g => !g.systems.length).length, all = got.flatMap(g => g.systems), mk = all.reduce((a, v) => a + v.marks.length, 0);
      toast(miss ? `${miss}ページで段が見つかりませんでした。「段を足す」で指定してください`
        : `${all.length}段${mk ? `と記号${mk}個` : ""}を見つけました。${mk ? "点線の記号が合っているか" : "枠と小節線を"}確かめてください`, 7000);
    });
  }
  const pick = target => { addTo = target; $("file").value = ""; $("file").click(); };
  $("file").onchange = e => { const t = addTo; addTo = null; if (e.target.files.length) importFiles(e.target.files, null, t); };
  $("add").onclick = () => pick(null);
  $("paste").onclick = async () => {
    try {
      const out = [];
      for (const it of await navigator.clipboard.read()) { const t = it.types.find(t => t.startsWith("image/")); if (t) out.push(await it.getType(t)); }
      if (out.length) importFiles(out); else toast("コピーされた画像がありません");
    } catch (e) { toast("画像を貼り付けられませんでした。画像を保存してから「楽譜（画像・PDF）から曲を追加」を使ってください", 6000); }
  };
  addEventListener("paste", e => { const f = [...(e.clipboardData ? e.clipboardData.files : [])].filter(f => f.type.startsWith("image/")); if (f.length && !$("v-list").hidden) importFiles(f); });
  /* ドラッグ&ドロップ: 一覧では新しい曲、編集中はその曲のページとして足す */
  let depth = 0;
  const canDrop = e => e.dataTransfer && [...e.dataTransfer.types].includes("Files") && $("v-play").hidden && !busy;
  const endDrop = () => { depth = 0; $("drop").hidden = true; };
  addEventListener("dragenter", e => { if (!canDrop(e)) return; e.preventDefault(); depth++; $("drop").textContent = $("v-edit").hidden ? "ここに離すと、新しい曲として取り込みます" : `ここに離すと、「${song.title}」にページを足します`; $("drop").hidden = false; });
  addEventListener("dragover", e => { if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) { e.preventDefault(); e.dataTransfer.dropEffect = canDrop(e) ? "copy" : "none"; } });
  addEventListener("dragleave", () => { if (--depth <= 0) endDrop(); });
  addEventListener("drop", e => {
    if (!e.dataTransfer || !e.dataTransfer.files.length) return endDrop();
    e.preventDefault(); const ok = canDrop(e); endDrop(); if (!ok) return;
    const files = [...e.dataTransfer.files].sort((a, b) => a.name.localeCompare(b.name, "ja", { numeric: true })); // ページ順 = 名前順
    const back = files.find(f => /\.json$/i.test(f.name));
    if (back) return $("v-edit").hidden ? restore(back) : toast("控えのファイルは、曲の一覧画面で読み込んでください");
    importFiles(files, null, $("v-edit").hidden ? null : song);
  });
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
  const SEGNO = '<svg viewBox="0 0 24 28" stroke-width="2.6"><path d="M17 8c0-3-2.5-5-5.5-5S6 5 6 7.5c0 6 12 6.5 12 13 0 2.5-2.5 4.5-5.5 4.5S7 23 7 20M20 3 4 25"/><circle class="f" cx="4.5" cy="13" r="1.9"/><circle class="f" cx="19.5" cy="14" r="1.9"/></svg>';
  const CODA = '<svg viewBox="0 0 24 28" stroke-width="2.6"><ellipse cx="12" cy="14" rx="6.5" ry="8.5"/><path d="M12 1v26M1 14h22"/></svg>';
  const rep = d => `<svg viewBox="0 0 24 28"><path d="M${d > 0 ? 5 : 19} 3v22" stroke-width="4"/><path d="M${d > 0 ? 11 : 13} 3v22" stroke-width="1.6"/><circle class="f" cx="${d > 0 ? 17 : 7}" cy="10" r="2.2"/><circle class="f" cx="${d > 0 ? 17 : 7}" cy="18" r="2.2"/></svg>`;
  const MARKS = { // 見た目, 名前, はたらき
    repStart: [rep(1), "繰り返し始め", "ここから"], repEnd: [rep(-1), "繰り返し終わり", "ここまで"],
    end1: ["1.", "1番かっこ", "最初の小節に"], end2: ["2.", "2番かっこ", "最初の小節に"], dc: ["D.C.", "D.C.", "曲の最初へ戻る"],
    ds: ["D.S.", "D.S.", "セーニョへ戻る"], segno: [SEGNO, "セーニョ", "D.S.の戻り先"],
    toCoda: ["to " + CODA, "to Coda", "戻ったあと飛ぶ"], coda: [CODA, "Coda", "飛び先"], fine: ["Fine", "Fine", "戻ったあと終わる"],
  };
  const START = new Set(["repStart", "end1", "end2", "segno", "coda"]), SINGLE = new Set(["dc", "ds", "segno", "toCoda", "coda", "fine"]);

  function place(on) {
    placing = on; armed = null; $("palette").hidden = !on; $("v-edit").classList.toggle("placing", on);
    if (on) { sel = null; drawSystems(); document.getElementById("pages").scrollIntoView({ block: "start" }); }
    arm(null);
  }
  function arm(t) {
    armed = t; [...$("mk-btns").children].forEach(b => b.setAttribute("aria-pressed", b.dataset.t === t));
    $("mk-msg").textContent = t ? `「${MARKS[t][1]}」が書いてある小節をタップ` : "楽譜にある記号を選んでください";
  }
  $("mk-btns").replaceChildren(...Object.entries(MARKS).map(([t, [g, name, what]]) => {
    const b = el("button", { onclick: () => arm(armed === t ? null : t) }, el("span", { className: "g", innerHTML: g }), el("span", {}, name === g ? "" : name, name === g ? "" : el("br"), el("small", { textContent: what })));
    b.dataset.t = t; return b;
  }));
  $("mk-open").onclick = () => {
    if (song.order && song.order.length) {
      if (!confirm("自分で指定した区間をやめて、記号から演奏順を作ります。よろしいですか？")) return;
      song.order = null; $("manual").open = false; side(); save();
    }
    place(true);
  };
  $("mk-done").onclick = () => { place(false); $("summary").scrollIntoView({ block: "center" }); };
  function putMark(s, x) {
    if (!armed) return toast("先に、下から記号を選んでください");
    const i = Core.measureAt(s, x), had = (s.marks || []).some(m => m.type === armed && Core.measureAt(s, m.x) === i);
    if (had) return toast("この小節にはもう置いてあります。消すときは記号をタップします");
    if (SINGLE.has(armed)) song.systems.forEach(v => { v.marks = (v.marks || []).filter(m => m.type !== armed); }); // 1曲に1つの記号は移す
    s.marks = [...(s.marks || []), { type: armed, x: (s.bars[i] + s.bars[i + 1]) / 2 }];
    const t = armed; changed(); arm(null);
    const { order, warnings } = Core.songOrder(song);
    toast(warnings[0] || `「${MARKS[t][1]}」を置きました。演奏順: ${order.map(r => `${r.from}〜${r.to}`).join(" → ")}`, 5000);
  }

  const fill = () => { $("title").value = song.title; $("beats").value = song.beats + (song.compound ? "c" : ""); $("count").value = song.count; $("lead").value = song.lead === undefined ? 5 : song.lead; $("metro").value = song.metro; };
  // 以前に読み取った曲には、手で直した音を残したまま五線譜の情報だけを足す
  async function upgrade(s) {
    const old = s.systems.filter(v => v.notes && !v.on); if (!old.length) return false;
    try {
      for (const p of s.pages) { const mine = old.filter(v => v.page === p.id); if (mine.length) (await Importer.readNotes((await Store.page(p.id)).blob, p, mine)).forEach((r, i) => { mine[i].on = r ? r.on : []; }); }
    } catch (e) { console.error(e); return false; }
    return true;
  }

  async function edit(s) {
    song = s; sel = null; place(false); show("v-edit"); $("sysbar").hidden = true; $("manual").open = !!(s.order && s.order.length);
    fill();
    if (await upgrade(s)) save();
    urls.forEach(URL.revokeObjectURL); urls = [];
    const nodes = [];
    for (const p of s.pages) {
      const u = URL.createObjectURL((await Store.page(p.id)).blob); urls.push(u);
      const d = el("div", { className: "page" }); d.dataset.id = p.id; d.style.aspectRatio = `${p.w}/${p.h}`;
      d.append(el("img", { src: u, alt: "楽譜のページ", draggable: false }), el("button", { textContent: "段を足す", onclick: () => addSystem(p.id) }));
      nodes.push(d);
    }
    $("pages").replaceChildren(...nodes); drawSystems(); side();
    if (s.ver !== VER && s.systems.length) toast("お手本の音を五線譜から読むように改良しました。メニューの「段と小節をすべて読み直す」を押すと、この曲にも反映されます", 9000);
  }

  function sortSystems() {
    const pi = Object.fromEntries(song.pages.map((p, i) => [p.id, i]));
    song.systems.sort((a, b) => pi[a.page] - pi[b.page] || a.top - b.top);
  }
  function addSystem(page) {
    const mine = song.systems.filter(s => s.page === page), like = mine[mine.length - 1];
    const h = like ? like.bottom - like.top : 0.15, top = Math.min(1 - h, like ? like.bottom : 0.1);
    const x = like ? [like.bars[0], like.bars[like.bars.length - 1]] : [0.06, 0.94];
    sel = { page, top, bottom: top + h, bars: even(x[0], x[1], 4), marks: [] };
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
      (s.marks || []).forEach(m => {
        const i = Core.measureAt(s, m.x), same = s.marks.filter(o => Core.measureAt(s, o.x) === i), a = s.bars[i], w = s.bars[i + 1] - a;
        const b = el("button", { className: "mk g" + (m.auto ? " auto" : ""), innerHTML: MARKS[m.type][0], onclick: e => { e.stopPropagation(); s.marks = s.marks.filter(o => o !== m); changed(); toast(`「${MARKS[m.type][1]}」を消しました`); } });
        b.setAttribute("aria-label", `${MARKS[m.type][1]}を消す`);
        // 小節の頭の記号は左、終わりの記号は右に寄せて重なりを避ける
        b.style.left = (a + w * (same.length > 1 ? (same.indexOf(m) + 0.5) / same.length : START.has(m.type) ? 0.25 : 0.75)) * 100 + "%"; box.append(b);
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
      // 左右の端。内側へ動かして追い越した小節線は消える
      [["l", "左端"], ["r", "右端"]].forEach(([c, label]) => {
        const h = el("div", { className: "h " + c, textContent: label }), left = c === "l", at = v => { h.style.left = Math.min(0.975, Math.max(0.025, v)) * 100 + "%"; }, edge = () => left ? s.bars[0] : s.bars[s.bars.length - 1]; at(edge());
        h.onclick = e => e.stopPropagation();
        h.onpointerdown = e => {
          e.preventDefault(); e.stopPropagation(); h.setPointerCapture(e.pointerId);
          const x0 = e.clientX, v0 = edge(), W = page.clientWidth, other = left ? s.bars[s.bars.length - 1] : s.bars[0], lines = box.querySelectorAll(".bl"), line = lines[left ? 0 : lines.length - 1]; let v = v0;
          h.onpointermove = m => { v = v0 + (m.clientX - x0) / W; v = left ? Math.min(other - 0.05, Math.max(0, v)) : Math.max(other + 0.05, Math.min(1, v)); at(v); line.style.left = v * 100 + "%"; };
          h.onpointerup = h.onpointercancel = () => {
            h.onpointermove = h.onpointerup = h.onpointercancel = null; if (Math.abs(v - v0) < 0.001) return;
            const inner = s.bars.slice(1, -1).filter(b => left ? b > v + 0.01 : b < v - 0.01); s.bars = left ? [v, ...inner, other] : [other, ...inner, v]; changed();
          };
        };
        box.append(h);
      });
      box.onclick = e => {
        if (placing) { const r = box.getBoundingClientRect(); return putMark(s, (e.clientX - r.left) / r.width); }
        if (s !== sel) { sel = s; drawSystems(); return; }
        // 選択中の段: 線の近くなら消し、離れていれば足す
        const r = box.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, near = 16 / r.width;
        const k = s.bars.findIndex(b => Math.abs(b - x) < near);
        if (k >= 0) { if (s.bars.length <= 2) return toast("1小節より減らせません"); s.bars.splice(k, 1); }
        else { s.bars.push(x); s.bars.sort((a, b) => a - b); }
        changed();
      };
      page.append(box);
      if (s === sel) $("sysname").textContent = `${i + 1}段目・${s.bars.length - 1}小節　つまみで上下左右の範囲を変えられます。段の中をタップすると小節線を足し、線をタップすると消します。`;
    });
    $("sysbar").hidden = !sel;
  }
  document.querySelectorAll("[data-bars]").forEach(b => b.onclick = () => {
    const n = sel.bars.length - 1 + +b.dataset.bars; if (n < 1) return;
    sel.bars = even(sel.bars[0], sel.bars[sel.bars.length - 1], n); changed();
  });
  $("sys-del").onclick = () => { song.systems = song.systems.filter(s => s !== sel); sel = null; changed(); };
  const readPage = async s => (await Store.page(s.page)).blob;
  // 選んだ段だけを、いまの範囲で読み直す(小節線と、読み取り済みなら音も)
  $("sys-read").onclick = () => {
    const s = sel, had = Notes.has(song); if (!s) return;
    if (((s.notes || []).some(n => n.d) || s.bars.length > 2) && !confirm("この段の小節線と音を、いまの範囲で読み直します。手で直したところは消えます。よろしいですか？")) return;
    return run("この段を読み直しています", async () => {
      const blob = await readPage(s), d = await Importer.detect(blob, s), a = s.bars[0], b = s.bars[s.bars.length - 1]; let n = 0;
      if (d) { s.bars = [a, ...d.bars.slice(1, -1).filter(x => x > a + 0.015 && x < b - 0.015), b]; }
      if (had) { const r = (await Importer.readNotes(blob, song.pages.find(p => p.id === s.page), [s]))[0]; if (r) { take(s, r); Staff.fuse([s], song.tuning || "標準"); } if (r && s.notes.length) { n = s.notes.length; } else { delete s.notes; delete s.on; } }
      changed(); toast(!d ? "この範囲では譜表の線が見つかりませんでした。上下の端を広げるか、小節線を手で足してください" : `${s.bars.length - 1}小節${had ? `・${n}音` : ""}を読み取りました`, 6000);
    });
  };
  // 曲全体の段と小節を読み直す。手で置いた記号は同じ位置へ引き継ぐ
  $("redo").onclick = async () => {
    if (!confirm("すべてのページで、段と小節線を読み直します。手で直した範囲・小節線・音は消えます（置いた記号、テンポなどは残ります）。よろしいですか？")) return;
    const s = song, had = Notes.has(s); let done = false;
    await run("段と小節を読み直しています", async () => {
      const next = [];
      for (const p of s.pages) {
        const old = s.systems.filter(v => v.page === p.id), now = (await Importer.detect((await Store.page(p.id)).blob)).map(v => ({ ...v, page: p.id })), use = now.length ? now : old;
        if (now.length) old.forEach(o => (o.marks || []).filter(m => !m.auto).forEach(m => { const y = (o.top + o.bottom) / 2, t = now.find(v => y > v.top && y < v.bottom); if (t && !t.marks.some(k => k.type === m.type && Math.abs(k.x - m.x) < 0.03)) t.marks.push({ ...m, x: Math.min(t.bars[t.bars.length - 1] - 0.002, Math.max(t.bars[0] + 0.002, m.x)) }); }));
        next.push(...use);
      }
      s.systems = next; s.ver = VER; sel = null; done = true; if (s === song) changed(); toast(`${next.length}段・${total(s)}小節を読み取りました`, 5000);
    });
    if (done && had) { await readNotes(s); side(); }
  };
  $("sys-close").onclick = () => { sel = null; drawSystems(); };

  const num = (v, label, fn, min = 1, max = 999) => { const i = el("input", { type: "number", inputMode: "numeric", value: v, min, max }); i.setAttribute("aria-label", label); i.onchange = () => { const n = Math.round(+i.value); if (n >= min && n <= max) fn(n); side(); save(); }; return i; };
  function side() {
    $("bpm").value = song.bpm;
    const n = total(song), { order, warnings } = Core.songOrder(song), manual = !!(song.order && song.order.length);
    $("order").replaceChildren(...order.map((r, i) => el("li", {},
      num(r.from, "開始小節", v => { order[i].from = v; if (order[i].to < v) order[i].to = v; song.order = order; }, 1, n), "〜",
      num(r.to, "終了小節", v => { order[i].to = v; if (order[i].from > v) order[i].from = v; song.order = order; }, 1, n),
      el("button", { textContent: "消す", disabled: order.length < 2, onclick: () => { order.splice(i, 1); song.order = order; side(); save(); } }))));
    $("o-reset").hidden = !manual; $("mk-open").textContent = manual ? "記号で設定し直す" : "記号を置く";
    $("warn").replaceChildren(...warnings.map(w => el("li", { textContent: w })));
    $("raj-l").hidden = manual || !song.systems.some(v => (v.marks || []).some(m => m.type === "dc" || m.type === "ds")); $("raj").checked = !!song.repeatAfterJump;
    $("odd").replaceChildren(...song.barBeats.map((b, i) => el("li", {}, "小節", num(b.bar, "小節番号", v => b.bar = v), "は", num(b.beats, "拍数", v => b.beats = v, 1, 16), "拍",
      el("button", { textContent: "消す", onclick: () => { song.barBeats.splice(i, 1); side(); save(); } }))));
    const all = song.systems.flatMap(v => v.notes || []), doubt = all.filter(v => v.q).length;
    $("n-read").textContent = all.length ? "読み取り直す" : "楽譜から音を読み取る"; $("n-read").className = all.length ? "" : "primary"; $("n-read").disabled = !n;
    $("n-edit").hidden = !all.length; $("n-info").textContent = all.length ? `${all.length}音${doubt ? `（うち要確認${doubt}音）` : ""}` : "";
    $("tuning").value = song.tuning || "標準"; $("capo").value = song.capo || 0;
    const { totalBeats } = Core.buildSteps(song), sec = Math.round(totalBeats * 60 / song.bpm);
    $("summary").textContent = n ? `${order.map(r => `${r.from}〜${r.to}`).join(" → ")}（約${Math.floor(sec / 60)}分${sec % 60}秒）` : "段がまだありません";
    $("play").disabled = !n;
  }
  $("title").onchange = e => { song.title = e.target.value.trim() || "新しい曲"; e.target.value = song.title; save(); };
  const setBpm = v => { v = Math.min(300, Math.max(20, Math.round(v) || song.bpm)); if ($("v-play").hidden) song.bpm = v; else Player.tempo(v); side(); save(); };
  $("bpm").onchange = e => setBpm(+e.target.value);
  document.querySelectorAll("[data-bpm]").forEach(b => b.onclick = () => setBpm(song.bpm + +b.dataset.bpm));
  let taps = [];
  $("tap").onclick = () => {
    const t = performance.now(); if (taps.length && t - taps[taps.length - 1] > 2500) taps = [];
    taps.push(t); if (taps.length > 8) taps.shift();
    if (taps.length >= 3) setBpm(60000 * (taps.length - 1) / (t - taps[0])); else toast("拍に合わせて続けてタップしてください", 1500);
  };
  $("beats").onchange = e => { const v = e.target.value; Player.change(() => { song.beatSeen = true; song.beats = parseInt(v, 10); song.compound = v.endsWith("c"); }); side(); save(); };
  $("lead").onchange = e => { song.lead = +e.target.value; save(); };
  $("count").onchange = e => { song.count = +e.target.value; save(); };
  $("metro").onchange = e => { song.metro = e.target.value; save(); };
  $("odd-add").onclick = () => { song.barBeats.push({ bar: 1, beats: 1 }); side(); save(); };
  $("o-add").onclick = () => { const n = total(song); if (!n) return; song.order = [...Core.songOrder(song).order, { from: 1, to: n }]; side(); save(); };
  $("o-reset").onclick = () => { song.order = null; side(); save(); };
  $("raj").onchange = e => { song.repeatAfterJump = e.target.checked; side(); save(); };

  /* ----- お手本の演奏 ----- */
  const take = (v, r) => { Object.assign(v, { notes: r.notes, on: r.on, tabGap: r.tabGap, heads: r.heads, key: r.key, headGap: r.headGap }); if (r.notes.length) delete v.so; else v.so = 1; }; // so: 五線だけの段
  async function readNotes(s) {
    let count = 0;
    await run("楽譜の音を読み取っています", async () => {
      const got = new Map();
      for (let i = 0; i < s.pages.length; i++) {
        toast(`楽譜の音を読み取っています（${i + 1}/${s.pages.length}ページ）`, 1e6);
        const mine = s.systems.filter(v => v.page === s.pages[i].id); if (!mine.length) continue;
        (await Importer.readNotes((await Store.page(s.pages[i].id)).blob, s.pages[i], mine)).forEach((r, k) => got.set(mine[k], r));
      }
      let miss = 0;
      const old = s.systems.map(v => v.notes), hit = s.systems.filter(v => got.get(v)); hit.forEach(v => take(v, got.get(v)));
      // 五線譜を主にして音を決め、チューニングも突き止める(自分で選んであればそれに従う)
      const fu = Staff.fuse(hit, s.tuning), tuned = fu && !s.tuning && fu.tuning !== "標準" ? fu.tuning : ""; if (tuned) s.tuning = tuned;
      s.systems.forEach((v, i) => { const n = got.get(v) ? v.notes.length : 0; if (n) count += n; else { miss++; if (old[i]) v.notes = old[i]; else delete v.notes; } });
      if (!count) return toast("音符もTAB譜の数字も見つかりませんでした。段の範囲が合っているか確かめてください", 7000);
      // はじめて読み取ったときだけ、拍数も五線譜から推測する
      let beat = 0;
      if (!s.beatSeen) { s.beatSeen = true; if (s.beats === 4 && !s.compound) { beat = Tab.guessBeats(Core.listBars(s.systems).map(b => (s.systems[b.sys].on || []).filter(o => Core.measureAt(s.systems[b.sys], o.x) === b.idx))); if (beat && beat !== 4) s.beats = beat; else beat = 0; } }
      if (s === song) fill();
      s.updated = Date.now(); await Store.saveSong(s);
      const q = s.systems.flatMap(v => v.notes || []).filter(v => v.q).length;
      toast(`${count}音を読み取りました。${tuned ? `チューニングは「${tuned}」と判断しました（違うときは左のメニューで直せます）。` : ""}${beat ? `1小節を${beat}拍にしました（違うときは「1小節の拍数」で直せます）。` : ""}${q ? `自信のない音が${q}個あります。` : ""}${miss ? `${miss}段では音が見つかりませんでした。` : ""}`, 7000);
    });
    return count;
  }
  $("n-read").onclick = async () => {
    if (Notes.has(song) && !confirm("読み取り直すと、手で直した音は消えます。よろしいですか？")) return;
    await readNotes(song); side();
  };
  $("tuning").replaceChildren(...Object.keys(Tab.TUNINGS).map(k => el("option", { value: k, textContent: k })));
  $("capo").replaceChildren(...Array.from({ length: 10 }, (_, i) => el("option", { value: i, textContent: i ? `${i}フレット` : "なし" })));
  $("tuning").onchange = e => { Player.change(() => {
    const a = Tab.TUNINGS[song.tuning || "標準"], b = Tab.TUNINGS[e.target.value]; song.tuning = e.target.value;
    song.systems.filter(v => v.so).forEach(v => (v.notes || []).forEach(n => { const m = a[n.s] + n.f; let s = n.s; while (s < 5 && m < b[s]) s++; if (m >= b[s]) { n.s = s; n.f = m - b[s]; } })); // 五線だけの段は、音の高さを変えない
  }); save(); }; $("capo").onchange = e => { Player.change(() => { song.capo = +e.target.value; }); save(); };

  /* 音を直す画面(1小節ずつ) */
  const LEN = [[4, "4拍"], [3, "3拍"], [2, "2拍"], [1.5, "1拍半"], [1, "1拍"], [0.75, "3/4拍"], [2 / 3, "2/3拍（3連）"], [0.5, "半拍"], [1 / 3, "1/3拍（3連）"], [0.25, "1/4拍"], [1 / 6, "1/6拍"]];
  let bar = 1, note = null, img = null;
  const beatsOf = n => { const b = song.barBeats.filter(v => v.bar === n).pop(); return b ? b.beats : song.beats; };
  const here = () => { const b = Core.listBars(song.systems)[bar - 1], s = song.systems[b.sys]; return { s, i: b.idx, ...Notes.bar(song, s, b.idx, beatsOf(bar)) }; };
  async function openNotes(n) {
    bar = Math.min(Math.max(1, n), total(song)); note = null; show("v-notes"); await drawBar(true);
  }
  async function drawBar(move) {
    const h = here(), a = h.s.bars[h.i] - 0.008, b = h.s.bars[h.i + 1] + 0.008, page = song.pages.find(p => p.id === h.s.page);
    if (!img || img.id !== h.s.page) { const id = h.s.page, im = await Importer.loadImage((await Store.page(id)).blob); img = { id, im }; }
    const W = $("e-view").parentElement.clientWidth - 32, cw = (b - a) * page.w, ch = (h.s.bottom - h.s.top) * page.h, k = Math.min(W / cw, innerHeight * 0.48 / ch, 4), dpr = devicePixelRatio || 1, c = $("e-img");
    if (move) { c.width = cw * k * dpr; c.height = ch * k * dpr; c.style.width = cw * k + "px"; c.getContext("2d").drawImage(img.im, a * page.w, h.s.top * page.h, cw, ch, 0, 0, c.width, c.height); }
    const tab = $("e-tab"), G = 34; tab.style.width = cw * k + "px"; tab.style.height = G * 6 + "px";
    tab.replaceChildren(...[0, 1, 2, 3, 4, 5].map(s => { const l = el("i"); l.style.top = (s + 0.5) * G + "px"; return l; }),
      ...h.cols.flatMap(cl => cl.notes.map(n => {
        const e = el("button", { textContent: n.f, className: (n === note ? "on " : "") + (n.q ? "q" : ""), onclick: v => { v.stopPropagation(); note = note === n ? null : n; drawBar(); } });
        e.setAttribute("aria-label", `${n.s + 1}弦${n.f}フレット${n.q ? " 要確認" : ""}`);
        e.style.left = (cl.x - a) * page.w * k + "px"; e.style.top = (n.s + 0.5) * G + "px"; return e;
      })));
    tab.onclick = e => {
      const r = tab.getBoundingClientRect(), s = Math.min(5, Math.max(0, Math.floor((e.clientY - r.top) / G))); let x = a + (e.clientX - r.left) / k / page.w;
      x = Math.min(h.s.bars[h.i + 1] - 0.001, Math.max(h.s.bars[h.i] + 0.001, x));
      const near = h.cols.find(c => Math.abs(c.x - x) < Math.max(Notes.tol(h.s), 14 / k / page.w));
      note = { x: near ? near.x : x, s, f: 0 };
      if (near && near.notes.some(n => n.s === s)) return;
      if (h.set) { // 長さを直してある小節では、直前の音の長さを分ける
        if (near) Object.assign(note, { d: near.d, r: h.rest });
        else { const p = h.cols.filter(c => c.x < x).pop(); const d = p ? p.d / 2 : 0.5; if (p) p.notes.forEach(n => n.d = d); note.d = d; note.r = h.rest; }
      }
      (h.s.notes = h.s.notes || []).push(note); commit();
    };
    $("e-title").textContent = `小節 ${bar} / ${total(song)}`; $("e-prev").disabled = bar <= 1; $("e-next").disabled = bar >= total(song);
    $("e-doubt").disabled = !song.systems.some(s => (s.notes || []).some(n => n.q));
    $("e-note").hidden = !note; if (note) { $("e-name").textContent = `${note.s + 1}弦`; $("e-fret").textContent = `${note.f}フレット`; }
    const sel = (v, zero, fn, label) => {
      const o = LEN.map(([d, t]) => [d, t]); if (zero) o.unshift([0, "なし"]); if (!o.some(([d]) => Math.abs(d - v) < 0.01)) o.push([v, `${+v.toFixed(2)}拍`]);
      const e = el("select", {}, ...o.map(([d, t], i) => el("option", { value: i, textContent: t, selected: Math.abs(d - v) < 0.01 }))); e.setAttribute("aria-label", label); e.onchange = () => fn(o[+e.value][0]); return e;
    };
    const keep = (i, d, rest) => { h.cols.forEach((c, j) => c.notes.forEach(n => { n.d = j === i ? d : c.d; n.r = rest; })); commit(); };
    $("e-len").replaceChildren(...(h.cols.length ? [el("label", {}, "始まりの休み", sel(h.rest, true, v => keep(-1, 0, v), "小節の始まりの休み"))] : []),
      ...h.cols.map((c, i) => el("label", {}, `${i + 1}. ${c.notes.map(n => `${n.s + 1}弦${n.f}`).join("・")}`, sel(c.d, false, v => keep(i, v, h.rest), `${i + 1}番目の音の長さ`))));
    const B = beatsOf(bar), ok = Math.abs(h.total - B) < 0.01;
    $("e-sum").textContent = !h.cols.length ? "この小節には音がありません" : ok ? `合計 ${B}拍` : `合計 ${+h.total.toFixed(2)}拍（この小節は${B}拍です。${h.total > B ? "多すぎます" : "足りない分は休みになります"}）`;
    $("e-sum").style.color = ok || !h.cols.length ? "" : "var(--bad)"; $("e-auto").hidden = !h.set;
  }
  const commit = () => { save(); return drawBar(); };
  const touch = fn => () => { if (!note) return; delete note.q; fn(note); commit(); };
  $("e-minus").onclick = touch(n => n.f = Math.max(0, n.f - 1)); $("e-plus").onclick = touch(n => n.f = Math.min(24, n.f + 1));
  const string = d => touch(n => { const h = here(), c = h.cols.find(c => c.notes.includes(n)), s = n.s + d; if (s >= 0 && s < 6 && !c.notes.some(m => m.s === s)) n.s = s; });
  $("e-up").onclick = string(-1); $("e-down").onclick = string(1);
  $("e-del").onclick = () => {
    const h = here(), i = h.cols.findIndex(c => c.notes.includes(note)); if (i < 0) return;
    if (h.set && h.cols[i].notes.length === 1) { if (i) h.cols[i - 1].notes.forEach(n => n.d = h.cols[i - 1].d + h.cols[i].d); else h.cols.forEach(c => c.notes.forEach(n => n.r = h.rest + h.cols[0].d)); }
    h.s.notes = h.s.notes.filter(n => n !== note); note = null; commit();
  };
  $("e-auto").onclick = () => { here().cols.forEach(c => c.notes.forEach(n => { delete n.d; delete n.r; })); commit(); };
  const go = n => { Guitar.stop(); const h = here(); let c = 0; h.cols.forEach(v => v.notes.forEach(m => { if (m.q) { delete m.q; c++; } })); if (c) save(); return openNotes(n); }; // 見終えた小節は確認済みにする
  $("e-prev").onclick = () => go(bar - 1); $("e-next").onclick = () => go(bar + 1);
  const doubtful = from => { const bs = Core.listBars(song.systems), ok = bs.map(b => Notes.inBar(song.systems[b.sys], b.idx).some(n => n.q)); for (let k = 0; k < bs.length; k++) { const j = (from + k) % bs.length; if (ok[j]) return j + 1; } return 0; };
  $("e-doubt").onclick = async () => { const n = doubtful(bar); if (n && n !== bar) await go(n); else { await go(bar); toast("要確認の音はもうありません"); } };
  $("e-play").onclick = () => {
    const ac = Guitar.context(), h = here(), B = beatsOf(bar); Guitar.stop();
    Notes.events(song, [{ sys: song.systems.indexOf(h.s), measures: [{ idx: h.i, start: 0, beats: B }] }]).forEach(e => Notes.fire(ac, ac.currentTime + 0.1 + e.beat * 60 / song.bpm, e));
  };
  $("e-back").onclick = async () => { await go(bar); img = null; show("v-edit"); side(); };
  $("n-edit").onclick = () => openNotes(doubtful(0) || 1).catch(fail);

  $("back").onclick = () => list().catch(fail);
  $("pg-add").onclick = () => pick(song);
  $("del").onclick = async () => { if (confirm(`「${song.title}」を楽譜ごと削除します。元に戻せません。`)) { try { await Store.remove(song); await list(); } catch (e) { fail(e); } } };

  let from = "v-edit";
  async function play(f) {
    if (!total(song)) return edit(song);
    from = f; fill(); side(); show("v-play"); try { if (await upgrade(song)) save(); await Player.open(song); } catch (e) { fail(e); leave(); }
  }
  const leave = () => { Player.close(); from === "v-list" ? list().catch(fail) : (show("v-edit"), side()); };
  $("m-edit").onclick = () => { Player.close(); edit(song).catch(fail); };
  $("play").onclick = () => play("v-edit"); $("p-exit").onclick = leave;

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  window.App = { importFiles, restore, readNotes, toast, setBpm }; // 動作確認用
  list().catch(fail);
})();
