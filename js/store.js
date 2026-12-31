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
  async function readPage(blob) {
    const im = await loadImage(blob);
    const k = Math.min(1, MAX / Math.max(im.naturalWidth, im.naturalHeight));
    let c = canvas(im.naturalWidth * k, im.naturalHeight * k);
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
    c.width = c.height = 0;
    return { page, systems };
  }
  return { readPage, loadImage, canvas };
})();
