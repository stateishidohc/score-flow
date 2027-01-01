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
- お手本演奏: `js/tab.js`（TAB数字の切り出し・分類・リズム推定、DOM非依存）、`js/guitar.js`（音源と発音の列）。五線譜は音の位置と長さだけを読み（`Tab.readOnsets`）、音の高さは読まない
- 音は段ごとの `notes` = { x, s(0=1弦), f, q(要確認), d(手で直した長さ・拍), r(小節頭の休み) }。d が無い小節は、段の `on`（五線譜の発音位置 { x, v }）と間隔から毎回推定する
- 数字の分類器の作り直し: `tools/gen_digits.py` で画像を作り `tools/train_digits.js` で学習。切り出し処理を変えたら必ず学習し直す
- TABでは同時に鳴る隣の弦の数字が横にずれて刷られる。`Tab.columns` でまとめる。確認用の楽譜は `tests/make_rhythm.py`（間隔の不揃いは環境変数 NOISE）
- 左メニュー（`#menu`）は1つの要素を編集画面と演奏画面で使い回す。`.eo` は編集だけ、`.po` は演奏だけに出す
- 段の検出は線を左右へたどり（`track`）、紙の曲がりを `tab.off` / `staff.off`（幅40等分の上下のずれ）で返す。読み取りの切り出しはこれで平らにする。共通の入口は `Tab.readSystem`
- 検出方法を大きく変えたら `app.js` の VER を上げる（古い曲に読み直しを案内する）
- 実際の市販譜では、符頭が大きく和音で縦につながる、連桁が太く傾く、弦の線が数字の際まで来る、TAB側にも連桁がある。ユーザーの楽譜画像は著作物なのでリポジトリに入れない
