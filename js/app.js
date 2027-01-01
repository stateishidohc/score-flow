/* 曲一覧と編集画面 */
(() => {
  const $ = id => document.getElementById(id);
  const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const VER = 2; // 段と小節の読み取り方の版。古い曲には読み直しを案内する
  let song = null, sel = null, urls = [], addTo = null, busy = false, placing = false, armed = null;

  let tt; const toast = (m, ms = 3500) => { $("toast").textContent = m; $("toast").hidden = false; clearTimeout(tt); tt = setTimeout(() => $("toast").hidden = true, ms); };
  const show = v => {
    ["v-list", "v-edit", "v-play"].forEach(i => $(i).hidden = i !== v);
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

  // 以前のお手本演奏のデータが残っていれば捨てて軽くする
  function slim(s) {
    let n = 0; const drop = (o, ks) => ks.forEach(k => { if (k in o) { delete o[k]; n++; } });
    drop(s, ["guitar", "tuning", "capo", "beatSeen", "lead"]); s.pages.forEach(p => drop(p, ["digits"]));
    s.systems.forEach(v => drop(v, ["notes", "on", "tabGap", "heads", "key", "headGap", "so", "tab", "staff"])); return n > 0;
  }

  /* ----- 一覧 ----- */
  async function list() {
    show("v-list"); const songs = (await Store.songs()).sort((a, b) => b.updated - a.updated);
    for (const s of songs) if (slim(s)) await Store.saveSong(s);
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
      got.forEach(({ page, systems }) => { next.pages.push({ id: page.id, w: page.w, h: page.h }); next.systems.push(...systems); });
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
      slim(s); await Store.saveAll(s, pages); n++;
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

  const fill = () => { $("title").value = song.title; $("beats").value = song.beats + (song.compound ? "c" : ""); $("count").value = song.count; $("metro").value = song.metro; };
  async function edit(s) {
    song = s; sel = null; place(false); show("v-edit"); $("sysbar").hidden = true; $("manual").open = !!(s.order && s.order.length);
    fill();
    urls.forEach(URL.revokeObjectURL); urls = [];
    const nodes = [];
    for (const p of s.pages) {
      const u = URL.createObjectURL((await Store.page(p.id)).blob); urls.push(u);
      const d = el("div", { className: "page" }); d.dataset.id = p.id; d.style.aspectRatio = `${p.w}/${p.h}`;
      d.append(el("img", { src: u, alt: "楽譜のページ", draggable: false }), el("button", { textContent: "段を足す", onclick: () => addSystem(p.id) }));
      nodes.push(d);
    }
    $("pages").replaceChildren(...nodes); drawSystems(); side();
    if (!(s.ver >= VER) && s.systems.length) toast("段と小節の読み取りを改良しました。メニューの「段と小節をすべて読み直す」を押すと、この曲にも反映されます", 9000);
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
  // 選んだ段だけを、いまの範囲で読み直す
  $("sys-read").onclick = () => {
    const s = sel; if (!s) return;
    if (s.bars.length > 2 && !confirm("この段の小節線を、いまの範囲で読み直します。手で直したところは消えます。よろしいですか？")) return;
    return run("この段を読み直しています", async () => {
      const blob = await readPage(s), d = await Importer.detect(blob, s), a = s.bars[0], b = s.bars[s.bars.length - 1];
      if (d) { s.bars = [a, ...d.bars.slice(1, -1).filter(x => x > a + 0.015 && x < b - 0.015), b]; }
      changed(); toast(!d ? "この範囲では譜表の線が見つかりませんでした。上下の端を広げるか、小節線を手で足してください" : `${s.bars.length - 1}小節を読み取りました`, 6000);
    });
  };
  // 曲全体の段と小節を読み直す。手で置いた記号は同じ位置へ引き継ぐ
  $("redo").onclick = async () => {
    if (!confirm("すべてのページで、段と小節線を読み直します。手で直した範囲・小節線は消えます（置いた記号、テンポなどは残ります）。よろしいですか？")) return;
    const s = song;
    await run("段と小節を読み直しています", async () => {
      const next = [];
      for (const p of s.pages) {
        const old = s.systems.filter(v => v.page === p.id), now = (await Importer.detect((await Store.page(p.id)).blob)).map(v => ({ ...v, page: p.id })), use = now.length ? now : old;
        if (now.length) old.forEach(o => (o.marks || []).filter(m => !m.auto).forEach(m => { const y = (o.top + o.bottom) / 2, t = now.find(v => y > v.top && y < v.bottom); if (t && !t.marks.some(k => k.type === m.type && Math.abs(k.x - m.x) < 0.03)) t.marks.push({ ...m, x: Math.min(t.bars[t.bars.length - 1] - 0.002, Math.max(t.bars[0] + 0.002, m.x)) }); }));
        next.push(...use);
      }
      s.systems = next; s.ver = VER; sel = null; if (s === song) changed(); toast(`${next.length}段・${total(s)}小節を読み取りました`, 5000);
    });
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
  $("beats").onchange = e => { const v = e.target.value; Player.change(() => { song.beats = parseInt(v, 10); song.compound = v.endsWith("c"); }); side(); save(); };
  $("count").onchange = e => { song.count = +e.target.value; save(); };
  $("metro").onchange = e => { song.metro = e.target.value; save(); };
  $("odd-add").onclick = () => { song.barBeats.push({ bar: 1, beats: 1 }); side(); save(); };
  $("o-add").onclick = () => { const n = total(song); if (!n) return; song.order = [...Core.songOrder(song).order, { from: 1, to: n }]; side(); save(); };
  $("o-reset").onclick = () => { song.order = null; side(); save(); };
  $("raj").onchange = e => { song.repeatAfterJump = e.target.checked; side(); save(); };

  $("back").onclick = () => list().catch(fail);
  $("pg-add").onclick = () => pick(song);
  $("del").onclick = async () => { if (confirm(`「${song.title}」を楽譜ごと削除します。元に戻せません。`)) { try { await Store.remove(song); await list(); } catch (e) { fail(e); } } };

  let from = "v-edit";
  async function play(f) {
    if (!total(song)) return edit(song);
    from = f; fill(); side(); show("v-play"); try { await Player.open(song); } catch (e) { fail(e); leave(); }
  }
  const leave = () => { Player.close(); from === "v-list" ? list().catch(fail) : (show("v-edit"), side()); };
  $("m-edit").onclick = () => { Player.close(); edit(song).catch(fail); };
  $("play").onclick = () => play("v-edit"); $("p-exit").onclick = leave;

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  window.App = { importFiles, restore, toast, setBpm }; // 動作確認用
  list().catch(fail);
})();
