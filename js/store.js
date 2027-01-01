/* 端末内保存 (IndexedDB) と画像の取り込み */
const Store = (() => {
  let dbp;
  const open = () => dbp || (dbp = new Promise((ok, ng) => {
    const r = indexedDB.open("score-flow", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("songs", { keyPath: "id" }); r.result.createObjectStore("pages", { keyPath: "id" }); };
    r.onsuccess = () => ok(r.result); r.onerror = () => { dbp = null; ng(r.error); };
  }));
  const tx = async (names, mode, fn) => {
    const db = await open();
    return new Promise((ok, ng) => {
      const t = db.transaction(names, mode); const req = fn(t);
      t.oncomplete = () => ok(req && req.result); t.onerror = t.onabort = () => ng(t.error);
    });
  };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  return {
    uid,
    songs: () => tx(["songs"], "readonly", t => t.objectStore("songs").getAll()),
    page: id => tx(["pages"], "readonly", t => t.objectStore("pages").get(id)),
    saveSong: s => tx(["songs"], "readwrite", t => { t.objectStore("songs").put(s); }),
    // 曲と画像をまとめて保存する(途中で失敗したら全部取り消し)
    saveAll: (song, pages) => tx(["songs", "pages"], "readwrite", t => {
      pages.forEach(p => t.objectStore("pages").put(p)); t.objectStore("songs").put(song);
    }),
    remove: s => tx(["songs", "pages"], "readwrite", t => {
      s.pages.forEach(p => t.objectStore("pages").delete(p.id)); t.objectStore("songs").delete(s.id);
    }),
  };
})();

const Importer = (() => {
  const MAX = 2600, AW = 1200;
  const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = Math.round(w); c.height = Math.round(h); return c; };
  const loadImage = blob => new Promise((ok, ng) => {
    const u = URL.createObjectURL(blob), im = new Image();
    im.onload = () => { URL.revokeObjectURL(u); ok(im); };
    im.onerror = () => { URL.revokeObjectURL(u); ng(new Error("画像を開けませんでした")); };
    im.src = u;
  });
  const toBlob = c => new Promise((ok, ng) => c.toBlob(b => b ? ok(b) : ng(new Error("画像を保存できませんでした")), "image/jpeg", 0.9));
  function analyse(src) {
    const w = AW, h = Math.round(src.height * AW / src.width), c = canvas(w, h), x = c.getContext("2d", { willReadFrequently: true });
    x.imageSmoothingQuality = "high"; x.drawImage(src, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data, g = new Uint8Array(w * h);
    for (let i = 0; i < g.length; i++) g[i] = (d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8;
    return { bin: Core.binarize(g, w, h), w, h };
  }
  // src: 画像ファイル、または描画済みの canvas(PDF)。texts: PDFから取り出した文字
  async function readPage(src, texts) {
    const im = src instanceof Blob ? await loadImage(src) : src, iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height;
    const k = Math.min(1, MAX / Math.max(iw, ih));
    let c = canvas(iw * k, ih * k);
    const paint = (cv, deg) => {
      const x = cv.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, cv.width, cv.height); x.imageSmoothingQuality = "high";
      x.translate(cv.width / 2, cv.height / 2); x.rotate(-deg * Math.PI / 180);
      x.drawImage(im, -cv.width / 2, -cv.height / 2, cv.width, cv.height); x.setTransform(1, 0, 0, 1, 0, 0);
    };
    paint(c, 0);
    let a = analyse(c);
    const skew = Core.estimateSkew(a.bin, a.w, a.h);
    if (skew) { paint(c, skew); a = analyse(c); }
    const page = { id: Store.uid(), blob: await toBlob(c), w: c.width, h: c.height };
    const systems = Core.detectSystems(a.bin, a.w, a.h).map(s => ({ ...s, page: page.id }));
    if (texts && texts.length) Core.marksFromText(texts, systems).forEach(m => systems[m.sys].marks.push({ type: m.type, x: m.x, auto: true }));
    c.width = c.height = 0;
    return { page, systems, skew };
  }

  // 手で決めた範囲(段)の中だけを見て、線と小節線を探し直す
  function within(src, iw, ih, s) {
    const a = s.bars[0] * iw, b = s.bars[s.bars.length - 1] * iw, m = iw * 0.006, x0 = Math.max(0, a - m), x1 = Math.min(iw, b + m), c = canvas(iw, ih), x = c.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, iw, ih); x.drawImage(src, x0, s.top * ih, x1 - x0, (s.bottom - s.top) * ih, x0, s.top * ih, x1 - x0, (s.bottom - s.top) * ih);
    const v = analyse(c); c.width = c.height = 0;
    const all = Core.detectSystems(v.bin, v.w, v.h); return all.find(d => d.tab && d.staff) || all.find(d => d.tab) || all[0] || null;
  }
  // 保存済みのページを調べ直す。s があればその段の範囲だけ
  async function detect(blob, s) {
    const im = await loadImage(blob), iw = im.naturalWidth, ih = im.naturalHeight;
    if (s) return within(im, iw, ih, s);
    const a = analyse(im); return Core.detectSystems(a.bin, a.w, a.h);
  }

  // 1ページ分の五線譜とTAB譜を読み取り、段ごとの音を返す。段や小節線を手で直してあってもよい
  async function readNotes(blob, meta, systems) {
    const im = await loadImage(blob), iw = im.naturalWidth, ih = im.naturalHeight, full = canvas(iw, ih);
    full.getContext("2d").drawImage(im, 0, 0);
    const a = analyse(full), found = Core.detectSystems(a.bin, a.w, a.h).filter(d => d.tab || d.staff);
    // 横帯を切り出して二値化する。off(幅を40等分した位置での上下のずれ)があれば、紙の曲がりを平らに直す
    const cut = (y, hh, k, off) => {
      const c = canvas(iw * k, hh * k), x = c.getContext("2d", { willReadFrequently: true }), w = c.width, h = c.height;
      x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); x.imageSmoothingQuality = "high";
      if (!off || off.every(v => Math.abs(v * ih) < 0.6)) x.drawImage(full, 0, y, iw, hh, 0, 0, w, h);
      else for (let u = 0; u < w; u += 8) { const t = (u + 4) / w * 40, n = Math.min(39, Math.floor(t)), d = (off[n] + (off[n + 1] - off[n]) * (t - n)) * ih; x.drawImage(full, u / k, y + d, 8 / k, hh, u, 0, 8, h); }
      const px = x.getImageData(0, 0, w, h).data, g = new Uint8Array(w * h);
      for (let i = 0; i < g.length; i++) g[i] = (px[i * 4] * 77 + px[i * 4 + 1] * 150 + px[i * 4 + 2] * 29) >> 8;
      c.width = c.height = 0; return { bin: Core.binarize(g, w, h), w, h };
    };
    const res = systems.map(s => {
      let d = found.find(v => { const t = v.tab || v.staff, m = (t.top + t.bottom) / 2; return m > s.top && m < s.bottom; });
      if (!d) { d = within(full, iw, ih, s); if (d && !d.tab && !d.staff) d = null; }
      return d ? Tab.readSystem(cut, iw, ih, d, s.bars, meta.digits, Staff.read) : null;
    });
    full.width = full.height = 0; return res;
  }

  // PDFは必要になったときだけ部品を読み込む
  let lib;
  const base = new URL("vendor/pdfjs/", document.baseURI).href;
  async function openPdf(file) {
    lib = lib || import(base + "pdf.min.mjs").then(m => { m.GlobalWorkerOptions.workerSrc = base + "pdf.worker.min.mjs"; return m; });
    let m; try { m = await lib; } catch (e) { lib = null; throw new Error("PDFの読み取り部品を開けませんでした。通信状態か、ブラウザが古くないかを確かめてください"); }
    try {
      const task = m.getDocument({ data: new Uint8Array(await file.arrayBuffer()), cMapUrl: base + "cmaps/", cMapPacked: true, standardFontDataUrl: base + "standard_fonts/", wasmUrl: base + "wasm/", iccUrl: base + "iccs/" });
      return { doc: await task.promise, m, close: () => task.destroy() };
    } catch (e) { throw new Error(e && e.name === "PasswordException" ? "パスワード付きのPDFは読み込めません" : "PDFを開けませんでした"); }
  }
  async function readPdfPage({ doc, m }, n) {
    const pg = await doc.getPage(n), v1 = pg.getViewport({ scale: 1 }), v = pg.getViewport({ scale: MAX / Math.max(v1.width, v1.height) });
    const c = canvas(v.width, v.height);
    await pg.render({ canvas: c, canvasContext: c.getContext("2d"), viewport: v, background: "#fff" }).promise;
    const texts = (await pg.getTextContent()).items.filter(t => t.str).map(t => {
      const q = m.Util.transform(v.transform, t.transform);
      return { str: t.str, x: q[4] / v.width, y: q[5] / v.height, w: t.width * v.scale / v.width, h: Math.hypot(q[2], q[3]) / v.height };
    });
    const r = await readPage(c, texts);
    if (!r.skew) { const ds = texts.filter(t => /^\s*\d{1,2}\s*$/.test(t.str)).map(t => ({ s: t.str.trim(), x: t.x + t.w / 2, y: t.y - t.h * 0.35, h: t.h })); if (ds.length) r.page.digits = ds; } c.width = c.height = 0; pg.cleanup();
    return r;
  }
  return { readNotes, detect, openPdf, readPdfPage, readPage, loadImage, canvas };
})();
