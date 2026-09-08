/**
 * 反証可能火力探索 — アプリケーション全体の状態と、その編集履歴(Ctrl+Zで戻す)。
 */

/**
 * アプリケーション全体の状態。
 *
 * items: パイプラインを構成する要素の配列。配列の並び順がそのまま適用順序になる。
 *   - kind: 'node'   個別ステップ。col ('a' | 'b') で補正関数A/近似関数Bどちらに属するかを持つ。
 *   - kind: 'common' 共通行。candidates (複数の候補関数) を持ち、A列・B列の両方に
 *                    同一のタイミングで同一の候補関数が適用される。
 *   各要素の type は 'linear' (f(x)=xa+b) | 'softcap' (f(x)=softcap(x)) |
 *   'floor' (f(x)=floor(x)) | 'sqrtlinear' (f(x)=xa+b+c√x)。
 *
 * draggedId: D&Dで現在ドラッグ中の要素のid (ドラッグしていなければ null)。
 * results:   直近の executeSearch() で見つかった、A(x)≠B(x) となる反例の一覧。
 * sort:      results を表示する際のソート状態。配列の先頭が第1キー、以降は
 *            Shift+クリックで追加された第2キー以降のタイブレーカー
 *            (詳細は setSort() 参照)。
 * page:      結果テーブルの現在の表示ページ(0始まり)。1ページあたりの件数は
 *            PAGE_SIZE (renderTable()参照)。新規探索の実行やソート変更時は
 *            0(先頭ページ)にリセットされる。
 * selectedRows:
 *            Ctrl+Cでコピーする対象として選択中の結果行の集合。添字ではなく
 *            results の要素(オブジェクト)そのものを持つ。ソートは同じ
 *            オブジェクトを並べ替えるだけなので、参照で持てば並べ替えや
 *            ページ移動をまたいでも選択が保たれる(添字で持つと別の行に
 *            付け替わってしまう)。新規探索の実行時にクリアする。
 * selectionAnchor:
 *            Shift+クリックによる範囲選択の基点。現在のソート順における
 *            results の添字で持つ(未選択なら null)。
 *
 * @type {{
 *   items: Array<object>,
 *   draggedId: string|null,
 *   results: Array<object>,
 *   sort: Array<{ col: string, asc: boolean }>,
 *   page: number,
 *   selectedRows: Set<object>,
 *   selectionAnchor: number|null
 * }}
 */
let AppState = {
  items: [
    {
      id: "n1",
      kind: "node",
      col: "a",
      type: "linear",
      name: "基本補正",
      a: 1.0,
      b: 0,
    },
    {
      id: "n2",
      kind: "node",
      col: "b",
      type: "linear",
      name: "基本補正",
      a: 1.0,
      b: 0,
    },
    {
      id: "c1",
      kind: "common",
      name: "交戦形態補正",
      candidates: [
        { type: "linear", name: "T字有利", a: 1.2, b: 0 },
        { type: "linear", name: "同航戦", a: 1.0, b: 0 },
        { type: "linear", name: "反航戦", a: 0.8, b: 0 },
        { type: "linear", name: "T字不利", a: 0.6, b: 0 },
      ],
    },
    {
      id: "n3",
      kind: "node",
      col: "a",
      type: "softcap",
      name: "ソフトキャップ補正",
      cap: 220,
    },
    {
      id: "n4",
      kind: "node",
      col: "b",
      type: "softcap",
      name: "ソフトキャップ補正",
      cap: 220,
    },
    { id: "n5", kind: "node", col: "a", type: "floor", name: "切り捨て補正" },
    { id: "n6", kind: "node", col: "b", type: "floor", name: "切り捨て補正" },
  ],
  draggedId: null,
  results: [],
  sort: [{ col: "dispX", asc: true }],
  page: 0,
  selectedRows: new Set(),
  selectionAnchor: null,
};

// AppState.items を変更する操作の直前に pushHistory() を呼び、変更前のスナップショットを積んでおく。
// Ctrl+Z (Mac は Cmd+Z) でスタックから1つ戻す。

/** @type {string[]} pushHistory() が積む AppState.items のJSONスナップショット履歴。 */
let undoStack = [];

/** @type {number} undoStack に保持する最大件数。これを超えた古い履歴から破棄する。 */
const UNDO_LIMIT = 50;

/**
 * AppState.items を変更する操作の直前に呼び出し、変更前の状態を undoStack に積む。
 * データを変更する関数 (updateItem, addNode, removeItem 等) は、
 * 実際に AppState.items を書き換える前に必ずこれを呼ぶこと。
 */
function pushHistory() {
  undoStack.push(JSON.stringify(AppState.items));
  if (undoStack.length > UNDO_LIMIT) undoStack.shift();
}

/**
 * undoStack から直前のスナップショットを1つ取り出し、AppState.items を復元して再描画する。
 * 履歴が空の場合は何もしない。
 *
 * 探索実行中は何もしない。パイプライン編集UIそのものは setPipelineEditingLocked()
 * が pointer-events:none / disabled で無効化しているが、これはマウス操作・
 * フォーム部品の操作のみを防ぐものであり、キーボードショートカット(Ctrl+Z)は
 * ここで個別にガードする必要がある。「探索実行中かどうか」は#executeBtnの
 * disabled状態と常に一致する(executeSearch()参照)ため、別途フラグ変数は
 * 持たずここで直接参照する。
 */
function undo() {
  if (document.getElementById("executeBtn").disabled || undoStack.length === 0)
    return;
  AppState.items = JSON.parse(undoStack.pop());
  renderPipeline();
  updateEstimates();
}
