# 譜めくりいらず (score-flow)
楽譜JPEGを段ごとに切り分け、テンポに合わせて弾き終えた段だけを先の段に差し替えるPWA。対象は iPad mini と Galaxy Tab。ビルド不要。
- `js/core.js` 段・小節の検出、演奏順の展開、スロット割り当て（DOM非依存）。変更したら `node --test tests/*.test.js`
- `js/store.js` IndexedDB と画像取り込み / `js/play.js` 演奏画面 / `js/app.js` 一覧と編集
- 弾いている段は絶対に動かさない。次の段は遅くとも段の3割までに見せる（テストあり）
- 楽譜は端末内だけに保存し、外部へ送信しない。市販の楽譜をリポジトリに入れない（sample/ は自作）
- ファイルを変えたら `sw.js` の CACHE 番号を上げる
- 動作確認は ~/.claude/launch.json の「score-flow」(port 8668)
- 演奏順は段ごとの `marks`（記号の種類と x 位置）から `Core.orderFromMarks` で作る。`song.order` は手で指定したときだけ使う
- 自動検出するのは、反復記号の点（画像）と、PDFに文字として入っている D.S.・セーニョ等。画像の D.S.・Coda は検出せず、手で置いてもらう
- PDFは `vendor/pdfjs`（Mozilla PDF.js legacy 版、Apache-2.0）。CDN は使わない
