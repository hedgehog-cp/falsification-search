/**
 * 反証可能火力探索 — アプリケーション全体の状態と、その編集履歴(Ctrl+Zで戻す)。
 */

/**
 * items はパイプラインを構成する要素の配列で、並び順がそのまま適用順序になる。
 *   kind:'node'   個別ステップ。col ('a' | 'b') が補正関数A・近似関数Bのどちらに
 *                 属するかを表す。
 *   kind:'common' 共通行。candidates のいずれかがA列・B列の同じ位置に適用される。
 * type は js/search-core.js の NODE_TYPES のキー。
 *
 * displayDecimals は探索を実行した時点の表示桁数。入力欄をその都度読まないのは、
 * 桁数を変えるたびに全件のテーブルHTMLを作り直すことになるため。
 *
 * axisId は結果をグループ化する軸に選んだ共通行。pivotColumns はいま表示している
 * 結果の軸候補名で、明細表示なら null。軸の選択を変えても表示中の結果の形は
 * 変わらない(結果の形は計算した時点で決まる)ので、両者は別に持つ。
 *
 * selectedRows は結果行を添字ではなくオブジェクトの参照で持つ。
 * ソートは同じオブジェクトを並べ替えるだけなので、参照なら並べ替えやページ移動を
 * またいでも対象が変わらない。
 *
 * @type {{
 *   items: Array<object>,
 *   draggedId: string|null,
 *   results: Array<object>,
 *   totalFound: number,
 *   displayDecimals: number,
 *   axisId: string|null,
 *   pivotColumns: string[]|null,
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
  totalFound: 0,
  displayDecimals: 5,
  axisId: null,
  pivotColumns: null,
  sort: [{ col: "dispX", asc: true }],
  page: 0,
  selectedRows: new Set(),
  selectionAnchor: null,
};

/** @type {Array<{items: string, restoreExtras: ?function(): void}>} */
let undoStack = [];

const UNDO_LIMIT = 50;

/**
 * AppState.items を書き換える関数は、書き換える前に必ずこれを呼ぶこと。
 *
 * items 以外も同時に書き換える操作(構成の読み込み)は、それを元に戻す手続きを
 * 渡す。入力欄を無条件に巻き戻さないのは、入力欄の編集自体は履歴に積まれず、
 * 一律に戻すと直前に手で変えた値まで巻き戻ってしまうため。
 *
 * @param {?function(): void} [restoreExtras]
 */
function pushHistory(restoreExtras) {
  undoStack.push({
    items: JSON.stringify(AppState.items),
    restoreExtras: restoreExtras || null,
  });
  if (undoStack.length > UNDO_LIMIT) undoStack.shift();
}

/**
 * 探索実行中は戻さない。setPipelineEditingLocked() の無効化はマウス操作と
 * フォーム部品にしか効かないため、キーボード操作はここで個別に止める。
 * 実行中かどうかは #executeBtn の disabled と常に一致する(executeSearch()参照)。
 */
function undo() {
  if (document.getElementById("executeBtn").disabled || undoStack.length === 0)
    return;
  const entry = undoStack.pop();
  AppState.items = JSON.parse(entry.items);
  if (entry.restoreExtras) entry.restoreExtras();
  refreshPipeline();
}
