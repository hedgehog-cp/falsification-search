/**
 * 反証可能火力探索 — 起動処理とキーボード操作の割り当て。
 *
 * 各ファイルの読み込み順は index.html が定める。
 */

document.addEventListener("keydown", (e) => {
  // 数式欄の ↑↓ による増減。値が数値のときだけ効く(stepExprField()参照)。
  const el = e.target;
  if (
    el &&
    el.classList &&
    el.classList.contains("stepper-input") &&
    (e.key === "ArrowUp" || e.key === "ArrowDown")
  ) {
    e.preventDefault();
    stepExprField(el, e.key === "ArrowUp" ? 1 : -1, e);
    return;
  }

  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
    e.preventDefault();
    undo();
    return;
  }

  // Ctrl+C(⌘+C): 選択中の結果行をTSVでコピーする。
  //
  // 画面上でテキストが選択されている場合は横取りせずブラウザ標準のコピーに任せる。
  // セルの値を一部だけ拾いたい(x の値だけコピーする等)操作を潰さないため。
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "c") {
    const textSelection = window.getSelection
      ? String(window.getSelection())
      : "";
    if (textSelection !== "") return;
    if (AppState.selectedRows.size === 0) return;
    e.preventDefault();
    copySelectedRowsAsTsv();
    return;
  }

  if (e.key === "Escape") {
    clearRowSelection();
  }
});

/** ページ読み込み完了時に、改修効果チェックボックス・パイプライン・概算件数・結果テーブルの初期描画を行う。 */
window.onload = () => {
  renderFormulas();
  renderPipeline();
  updateEstimates();
  // 探索結果セクション(3)は常時表示のため、まだ一度も探索を実行していない
  // 段階でも見出し行と「不一致はありませんでした」の空状態を表示しておく。
  renderTable();
};
