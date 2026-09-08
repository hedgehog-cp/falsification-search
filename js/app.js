/**
 * 反証可能火力探索 — アプリケーションロジック。
 *
 * 目的:
 *   確度を向上したい補正関数A(x)と、それに対する近似関数B(x)という2つの補正パイプラインを
 *   組み立て、初期値 x (最低保証火力・表示火力・表示雷装・反復変数 i・改修効果・共通補正の分岐)
 *   のあらゆる組み合わせを網羅的に試行して A(x) と B(x) が一致しない反証可能火力x(反例)を探す。
 *   探索対象は式そのものではなく、式に投入する引数 x を構成する各パラメータの組み合わせである。
 *
 * 依存ファイル:
 *   js/search-core.js — NODE_TYPES/STAR_FORMULAS等、Web Worker(search-worker.js)と
 *   共有する計算ロジック。index.htmlでこのファイルより先に読み込む必要がある
 *   (詳細はjs/search-core.js冒頭のコメント参照)。
 *   js/expr-parser.js — パラメータ入力欄(a/b/cap)に書かれた数式の評価
 *   (evaluateExpression)。同じくindex.htmlでこのファイルより先に読み込む。
 *
 * 構成 (各セクション見出しの番号は本ファイル内の見出しコメントに対応):
 *   0.  ユーティリティ             — escapeHtml 等、他セクションから横断的に使う小関数
 *   1.  マスターデータ・状態定義   — 補正ステップ種別のUI定義(NODE_TYPES_UI)、
 *                                    種別<option>生成(nodeTypeOptionsHtml)、
 *                                    パイプラインの状態(AppState)。計算ロジックの
 *                                    NODE_TYPES/STAR_FORMULASはsearch-core.jsで定義している。
 *   1b. Undo (Ctrl+Z)
 *   2.  初期化                     — ページロード時の初期描画、セクション折りたたみ、
 *                                    改修計算関数候補チェックボックスの描画(renderFormulas)
 *   3.  パイプライン描画           — AppState.items を実際のDOMへ変換する
 *   4.  D&D                        — ドラッグ&ドロップによる並び替え
 *   5.  データ操作関数             — ノード/共通行の追加・更新・削除
 *   6.  探索・計算ロジック         — 反例探索の本体 (executeSearch/runSearchParallel)。
 *                                    実際の計算(applyPipeline等)はsearch-core.jsを
 *                                    Web Worker(search-worker.js)経由で並列実行する。
 *   7.  結果表示                   — 結果テーブルの描画・ソート・TSVコピー
 *   8.  構成の入出力               — 入力状態とパイプラインのJSON書き出し・読み込み
 */

// === 0. ユーティリティ ===

/**
 * 文字列をHTML属性値として安全に埋め込めるようエスケープする。
 *
 * ノード名・候補名などのユーザー入力はテンプレートリテラルで
 * `value="${...}"` のようにHTML属性値へ直接埋め込んでいるため、
 * 未エスケープのまま `"` や `<` を含む文字列が入ると属性やタグの構造が壊れる。
 * ユーザー入力をHTML属性値へ埋め込む箇所では必ずこの関数を通すこと。
 *
 * @param {*} str - エスケープ対象の値 (文字列以外は String() で文字列化される)。
 * @returns {string} HTML属性値として安全な文字列。
 */
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// === 1. マスターデータ・状態定義 ===
// STAR_FORMULAS の定義本体は search-core.js を参照(ファイル先頭コメント参照)。

/**
 * 文字列が「数式ではない、そのままの数値」かどうかを判定する。
 *
 * 増減(スピン)は数値のときだけ効かせる。sqrt(2)*10/3+14 のような数式を増減すると
 * 式そのものを書き換えることになり、何を意図した値だったのかが失われるため。
 *
 * @param {string} text - 入力欄の文字列。
 * @returns {boolean}
 */
function isPlainNumber(text) {
  return /^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(text.trim());
}

/**
 * 入力欄の値が数値かどうかに応じて、増減ボタンの表示を切り替える。
 * 入力のたび(oninput)と、欄を作り直したときに呼ぶ。
 *
 * @param {HTMLInputElement} el - 対象の入力欄。
 */
function refreshStepper(el) {
  const wrap = el.parentElement;
  if (!wrap || !wrap.classList.contains("stepper-wrap")) return;
  wrap.classList.toggle("is-numeric", isPlainNumber(el.value));
}

/**
 * 数値が入っている入力欄の値を1段階増減する(▲▼ボタン・↑↓キーから呼ばれる)。
 *
 * 増減幅は欄ごとに data-step で持たせる(倍率のように細かく動かしたい欄と、
 * cap のように整数で足りる欄とで適した幅が違うため)。Shiftで10倍、Ctrl/⌘で1/10に
 * 切り替えられる。増減後は data-step の桁数に丸める。0.1+0.2 の類の誤差が
 * 積み上がって 1.0000000000000002 のような値が欄に残るのを防ぐため。
 *
 * 値が数式のときは何もしない(isPlainNumber()参照)。
 *
 * @param {HTMLInputElement} el - 対象の入力欄。
 * @param {number} direction - +1 で増加、-1 で減少。
 * @param {{shiftKey: boolean, ctrlKey: boolean, metaKey: boolean}} [event] - 修飾キーの判定に使う。
 */
function stepExprField(el, direction, event) {
  if (!isPlainNumber(el.value)) return;

  const baseStep = Number(el.dataset.step) || 1;
  let step = baseStep;
  if (event && event.shiftKey) step *= 10;
  if (event && (event.ctrlKey || event.metaKey)) step /= 10;

  const decimals = (String(baseStep).split(".")[1] || "").length + 1;
  const next = Number(el.value) + step * direction;
  el.value = String(Number(next.toFixed(decimals)));

  refreshStepper(el);
  // 欄ごとの確定処理(数式の検証・stateへの反映)は onchange 側にあるので、
  // 増減でも同じ経路を通す。
  el.dispatchEvent(new Event("change"));
}

/** パラメータ入力欄(a/b/cap)のplaceholderに出す数式の記入例。 */
const PARAM_EXPR_PLACEHOLDER = "sqrt(2)*10/3+14";

/** パラメータ入力欄(a/b/cap)のtitle(ホバー時のツールチップ)に出す文法の説明。 */
const PARAM_EXPR_HINT =
  "数値または数式 (四則演算・括弧・単項マイナス・sqrt)。例: sqrt(2)*10/3+14";

/**
 * パラメータ入力欄(a/b/cap)に表示する文字列を返す。
 *
 * 数式で入力されたパラメータは「入力された数式そのもの(node.aExpr等)」と
 * 「その評価値(node.a等)」の両方を持つ(updateParam()参照)。欄には評価値では
 * なく数式の方を出し、再描画(D&Dによる並び替え、Undo、種別変更)をまたいでも
 * 利用者が書いた式のまま編集を続けられるようにする。
 *
 * @param {object} node - 対象のノードまたは共通行候補。
 * @param {'a'|'b'|'c'|'cap'} key - パラメータ名。
 * @param {number} fallback - 値も数式も未設定の場合に表示する既定値。
 * @returns {string} HTML属性値として安全な表示文字列。
 */
function paramFieldValue(node, key, fallback) {
  const expr = node[key + "Expr"];
  if (expr !== undefined && expr !== null) return escapeHtml(expr);
  return escapeHtml(node[key] !== undefined ? node[key] : fallback);
}

/**
 * 補正ステップの種別ごとのUI関心事(<select>の選択肢ラベル、種別変更時の
 * デフォルトパラメータ、パラメータ入力欄のHTML)を1箇所に集約したレジストリ。
 * 計算ロジック(apply)は search-core.js の NODE_TYPES(Web Workerとも共有)に
 * ある。キー(linear/softcap/floor)は両者で対応させてあり、ノード1件分の
 * 種別を扱う際は基本的に NODE_TYPES_UI[type] と NODE_TYPES[type] の両方を
 * (必要な方だけ)参照することになる。
 *
 * - label:    <select>の選択肢に表示する文字列。
 * - defaults: 種別変更時にリセットするパラメータ (a/b や cap) を返す。
 * - paramsUI: パラメータ入力欄のHTML断片を返す (getParamsUI から呼ばれる)。
 *             入力欄は type="number" ではなく type="text" とし、値は数式
 *             (expr-parser.js の evaluateExpression() が解釈できる記法) として
 *             updateParam() が評価する。
 *
 * @type {Record<string, {
 *   label: string,
 *   defaults: () => object,
 *   paramsUI: (node: object, targetArgs: string) => string,
 * }>}
 */
const NODE_TYPES_UI = {
  linear: {
    label: "f(x)=xa+b",
    defaults: () => ({ a: 1, b: 0 }),
    paramsUI: (node, targetArgs) =>
      paramFieldHtml(node, "a", 1, 0.0001, targetArgs) +
      paramFieldHtml(node, "b", 0, 0.0001, targetArgs),
  },
  softcap: {
    label: "f(x)=softcap(x)",
    defaults: () => ({ cap: 220 }),
    paramsUI: (node, targetArgs) =>
      paramFieldHtml(node, "cap", 220, 1, targetArgs),
  },
  floor: {
    label: "f(x)=floor(x)",
    defaults: () => ({}),
    paramsUI: () => "",
  },
  sqrtlinear: {
    label: "f(x)=xa+b+c√x",
    defaults: () => ({ a: 0.3, b: 10, c: 1 }),
    paramsUI: (node, targetArgs) =>
      paramFieldHtml(node, "a", 0.3, 0.0001, targetArgs) +
      paramFieldHtml(node, "b", 10, 0.0001, targetArgs) +
      paramFieldHtml(node, "c", 1, 0.0001, targetArgs),
  },
};

/**
 * パラメータ入力欄(a/b/c/cap)1つ分のHTMLを返す。
 *
 * 数式を書ける欄なので type="text" とし、値が数値のときだけ現れる増減ボタンを
 * 添える(stepExprField()参照)。ボタンは入力欄の中に重ねるため、位置決め用の
 * 入れ物(.stepper-wrap)で包む。
 *
 * @param {object} node - 対象のノードまたは共通行候補。
 * @param {'a'|'b'|'c'|'cap'} key - パラメータ名。
 * @param {number} fallback - 未設定の場合に表示する既定値。
 * @param {number} step - 増減ボタン・↑↓キーでの増減幅。
 * @param {string} targetArgs - updateParam() に渡す対象の指定(getParamsUI()参照)。
 * @returns {string} 入力欄のHTML。
 */
function paramFieldHtml(node, key, fallback, step, targetArgs) {
  const value = paramFieldValue(node, key, fallback);
  const numeric = isPlainNumber(String(value)) ? " is-numeric" : "";
  return `
      <label class="flex items-center gap-1 text-xs whitespace-nowrap"><span class="text-gray-500">${key}:</span>
        <span class="stepper-wrap w-24${numeric}">
          <input type="text" value="${value}" data-step="${step}" placeholder="${PARAM_EXPR_PLACEHOLDER}" title="${PARAM_EXPR_HINT}" class="sheet-input stepper-input text-left font-mono rounded" oninput="refreshStepper(this)" onchange="updateParam(this, ${targetArgs}, '${key}')">
          <span class="stepper-btns">
            <button type="button" tabindex="-1" onclick="stepParamField(this, 1, event)">▲</button>
            <button type="button" tabindex="-1" onclick="stepParamField(this, -1, event)">▼</button>
          </span>
        </span>
      </label>`;
}

/**
 * 増減ボタンから、同じ入れ物の中の入力欄を増減する。
 *
 * @param {HTMLElement} button - 押された▲▼ボタン。
 * @param {number} direction - +1 で増加、-1 で減少。
 * @param {MouseEvent} event - 修飾キーの判定に使う。
 */
function stepParamField(button, direction, event) {
  const input = button.parentElement.parentElement.querySelector("input");
  if (input) stepExprField(input, direction, event);
}

/**
 * NODE_TYPES_UI の全種別を <option> タグの並びとして返す。
 * 個別ノードカードの種別セレクトと、共通行候補の種別セレクトの両方から呼ばれる。
 *
 * @param {string} selectedType - 現在選択中の種別キー ('linear' 等)。
 * @returns {string} <option>タグを連結したHTML文字列。
 */
function nodeTypeOptionsHtml(selectedType) {
  return Object.entries(NODE_TYPES_UI)
    .map(
      ([key, def]) =>
        `<option value="${key}" ${key === selectedType ? "selected" : ""}>${def.label}</option>`,
    )
    .join("");
}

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

// === 1b. Undo (Ctrl+Z) ===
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

// === 2. 初期化 ===

/** ページ読み込み完了時に、改修効果チェックボックス・パイプライン・概算件数・結果テーブルの初期描画を行う。 */
window.onload = () => {
  renderFormulas();
  renderPipeline();
  updateEstimates();
  // 探索結果セクション(3)は常時表示のため、まだ一度も探索を実行していない
  // 段階でも見出し行と「不一致はありませんでした」の空状態を表示しておく。
  renderTable();
};

/**
 * 各セクションの折りたたみ/展開を切り替える。
 * bodyId で指定した要素の hidden クラスをトグルし、対応するシェブロンアイコン
 * (id は bodyId の末尾 "Body" を "Chevron" に置き換えたもの) の向きを合わせて更新する。
 * セクション見出し行の onclick から呼び出される。
 *
 * @param {string} bodyId - 折りたたみ対象のコンテンツ要素のid。
 */
function toggleSection(bodyId) {
  const body = document.getElementById(bodyId);
  if (!body) return;
  const collapsed = body.classList.toggle("hidden");
  const chevron = document.getElementById(bodyId.replace("Body", "Chevron"));
  if (chevron) chevron.textContent = collapsed ? "▶" : "▼";
}

/**
 * STAR_FORMULAS の各候補をチェックボックスとして #formulaCheckboxes に描画する。
 * 初期表示では改修計算関数候補は全てチェック済みにする(一部だけ既定でONにする理由がないため)。
 */
function renderFormulas() {
  const container = document.getElementById("formulaCheckboxes");
  container.innerHTML = STAR_FORMULAS.map(
    (f) => `
    <label class="flex items-center gap-1 cursor-pointer bg-white px-2 py-1 sheet-border rounded hover:bg-gray-50 whitespace-nowrap">
      <input type="checkbox" value="${f.id}" class="formula-cb" checked onchange="updateEstimates()">
      <span class="text-xs">${f.label}</span>
    </label>
  `,
  ).join("");
}

// === 3. パイプライン描画 ===

/**
 * AppState.items の内容に基づき #pipelineContainer を再構築する。
 *
 * items を先頭から走査し、'common' はそのまま1行として描画、
 * 連続する 'node' はまとめて1つの2カラム(A列/B列)セクションとして描画する
 * (=common行の間に挟まれた node の並びが、パイプライン上での見た目のグループになる)。
 * 補正関数A/近似関数Bの構成が完全一致しているかどうかの警告はここでは扱わない。
 * 判定は探索実行時に executeSearch() が行い、alert() で伝える。
 */
function renderPipeline() {
  const container = document.getElementById("pipelineContainer");
  container.innerHTML = "";

  let i = 0;
  while (i < AppState.items.length) {
    const item = AppState.items[i];

    if (item.kind === "common") {
      container.appendChild(createCommonDOM(item));
      i++;
    } else {
      const group = [];
      while (i < AppState.items.length && AppState.items[i].kind === "node") {
        group.push(AppState.items[i]);
        i++;
      }
      container.appendChild(createNodeSectionDOM(group));
    }
  }
}

/**
 * 連続する 'node' 要素の集まりを、A列/B列の2カラムDOMにまとめて生成する。
 *
 * @param {Array<object>} nodes - 連続する node 要素 (col='a' と col='b' が混在してよい)。
 * @returns {HTMLElement} A列/B列2カラムのセクション要素。
 */
function createNodeSectionDOM(nodes) {
  // section / colA / colB はレイアウト用の入れ物であり、それ自体が
  // 独立した「補正ステップ」ではないため sheet-border は付けない。
  // 入れ物にも枠線を付けると node card 自身の枠線と二重・三重に重なる。
  // A列/B列の区別は背景色(bg-form-a/30, bg-form-b/30)だけで表現する。
  //
  // section/colA/colB にはpaddingを付けない。付けるとカード(node card)の右端が
  // そのぶん内側に寄り、自身のp-2だけで枠線がパイプライン全幅まで達する
  // 共通行(commonWrapper)の右端と揃わなくなるため。
  const section = document.createElement("div");
  section.className = "grid grid-cols-2 gap-2 bg-white/40 rounded";

  const nodesA = nodes.filter((n) => n.col === "a");
  const nodesB = nodes.filter((n) => n.col === "b");

  const colA = document.createElement("div");
  // min-w-0: grid内でこのカラムがカード(改行なし)の内容幅ぶん強制的に広がってレイアウトが壊れるのを防ぐ。
  // overflow-x-auto: それでも入りきらない場合はページ全体でなくこのカラム内だけで横スクロールさせる。
  colA.className =
    "flex flex-col gap-1.5 min-h-[40px] min-w-0 overflow-x-auto bg-form-a/30 rounded";
  colA.setAttribute("data-col", "a");
  colA.ondragover = (e) => onContainerDragOver(e);
  colA.ondrop = (e) => onContainerDrop(e, "a");

  nodesA.forEach((node) => colA.appendChild(createNodeDOM(node)));

  const colB = document.createElement("div");
  colB.className =
    "flex flex-col gap-1.5 min-h-[40px] min-w-0 overflow-x-auto bg-form-b/30 rounded";
  colB.setAttribute("data-col", "b");
  colB.ondragover = (e) => onContainerDragOver(e);
  colB.ondrop = (e) => onContainerDrop(e, "b");

  nodesB.forEach((node) => colB.appendChild(createNodeDOM(node)));

  section.appendChild(colA);
  section.appendChild(colB);
  return section;
}

/**
 * 個別ノード1件分のカードDOMを生成する。
 * 名称入力欄の値は escapeHtml() を通し、名称にダブルクォート等が含まれても
 * HTML構造が壊れないようにしている。
 *
 * レイアウトは2段構成:
 *   1行目(見出し行): ドラッグハンドル + 名称入力(残り幅に伸縮) + 削除[x]ボタン
 *   2行目(設定行):   種別セレクト + パラメータ入力(a/b または cap)
 * 名称入力欄は固定幅ではなく可変幅(flex-1)にする。固定幅にすると種別セレクトや
 * パラメータと幅を奪い合い、ウィンドウ幅が1400px未満(一般的なノートPC等)では
 * カード単位の横スクロールが常態化して削除[x]ボタンが列の外へ見切れる。
 * 各行内では折り返さない(1行の横並び)という制約は行単位で維持する。
 *
 * @param {object} node - AppState.items 中の kind:'node' 要素。
 * @returns {HTMLElement} ノードカード要素。
 */
function createNodeDOM(node) {
  const el = document.createElement("div");
  const isA = node.col === "a";
  const bgColor = isA ? "bg-form-a" : "bg-form-b";

  // ノードカード自体が「1つの補正ステップ」を表す最小単位なので、枠線(sheet-border)はここに1回だけ付ける。
  el.className = `sheet-border p-1.5 ${bgColor} flex flex-col gap-1 relative transition-all rounded shadow-sm`;
  el.setAttribute("data-id", node.id);

  el.ondragover = (e) => onElementDragOver(e, node.id);
  el.ondragleave = () => clearIndicators();
  el.ondrop = (e) => onElementDrop(e, node.id);

  // パラメータ欄(a/b や cap)は type='floor' の場合は空文字列になる。
  // 空のまま枠(bg-white/80)だけを描画するとダッシュのような空ボックスに
  // 見えるため、内容がある場合のみ枠ごと描画する。
  const paramsHtml = getParamsUI(node);

  el.innerHTML = `
    <div class="flex items-center justify-between gap-1.5">
      <div class="flex items-center gap-1.5 flex-1 min-w-0">
        <span class="drag-handle text-gray-600 hover:text-black font-bold shrink-0" draggable="true" ondragstart="onDragStart(event, '${node.id}')" title="ドラッグして挿入移動">⠿</span>
        <input type="text" value="${escapeHtml(node.name || "")}" placeholder="名称" class="sheet-input bg-transparent text-black font-bold text-xs px-1 py-0.5 rounded focus:outline-none flex-1 min-w-0" onchange="updateItem('${node.id}', 'name', this.value)">
      </div>
      <button onclick="removeItem('${node.id}')" class="text-gray-400 hover:text-red-600 text-lg leading-none font-bold px-1 shrink-0" title="削除">&times;</button>
    </div>
    <div class="flex items-center gap-2 flex-nowrap whitespace-nowrap">
      <select onchange="updateNodeType('${node.id}', this.value)" class="sheet-input bg-white font-mono text-xs px-1 py-0.5 rounded border border-gray-300 focus:outline-none cursor-pointer shrink-0">
        ${nodeTypeOptionsHtml(node.type)}
      </select>
      ${paramsHtml ? `<div class="flex items-center gap-2 bg-white/80 px-2 py-0.5 rounded flex-nowrap shrink-0">${paramsHtml}</div>` : ""}
    </div>
  `;
  return el;
}

/**
 * 共通行1件分(見出し行 + 候補関数リスト)のカードDOMを生成する。
 * 共通行の名称・各候補の名称はいずれも escapeHtml() を通す。
 *
 * @param {object} item - AppState.items 中の kind:'common' 要素。
 * @returns {HTMLElement} 共通行カード要素。
 */
function createCommonDOM(item) {
  // 共通行ラッパー(1回)と各候補行(1回)の2段構成に留め、
  // node card 側と同様に枠線の入れ子を最小限にする。
  const wrapper = document.createElement("div");
  wrapper.className =
    "bg-emp-4 sheet-border p-2 my-1 transition-all rounded shadow-sm w-full min-w-0";
  wrapper.setAttribute("data-id", item.id);

  wrapper.ondragover = (e) => onElementDragOver(e, item.id);
  wrapper.ondragleave = () => clearIndicators();
  wrapper.ondrop = (e) => onElementDrop(e, item.id);

  const candsHtml = item.candidates
    .map(
      (c, i) => `
    <div class="flex items-center gap-2 sheet-border p-1 rounded shadow-sm flex-nowrap whitespace-nowrap w-full min-w-0 overflow-x-auto">
      <input type="text" value="${escapeHtml(c.name || "")}" placeholder="候補名" class="sheet-input text-black w-28 text-xs px-1 py-0.5 rounded" onchange="updateCand('${item.id}', ${i}, 'name', this.value)">
      <select onchange="updateCand('${item.id}', ${i}, 'type', this.value)" class="sheet-input text-xs px-1 py-0.5 rounded font-mono">
        ${nodeTypeOptionsHtml(c.type)}
      </select>
      <div class="flex items-center gap-1 flex-nowrap">
        ${getParamsUI(c, item.id, i)}
      </div>
      <button onclick="removeCand('${item.id}', ${i})" class="text-gray-400 hover:text-red-600 text-lg font-bold ml-auto px-1 leading-none" title="削除">&times;</button>
    </div>
  `,
    )
    .join("");

  wrapper.innerHTML = `
    <div class="flex justify-between items-center border-b border-yellow-300 pb-1 mb-1.5">
      <div class="font-bold flex items-center gap-2">
        <span class="drag-handle text-gray-700 hover:text-black font-bold" draggable="true" ondragstart="onDragStart(event, '${item.id}')" title="共通行の移動">⠿</span>
        <input type="text" value="${escapeHtml(item.name || "")}" class="sheet-input bg-transparent text-black font-bold w-36 text-xs px-1" onchange="updateItem('${item.id}', 'name', this.value)">
      </div>
      <div class="flex gap-2 items-center">
        <button onclick="addCand('${item.id}')" class="text-xs text-black bg-white/70 px-2 py-0.5 sheet-border rounded hover:opacity-80 transition">+ 候補を追加</button>
        <button onclick="removeItem('${item.id}')" class="text-gray-400 hover:text-red-600 text-lg leading-none font-bold px-1 shrink-0" title="削除">&times;</button>
      </div>
    </div>
    <div class="flex flex-col gap-1.5 w-full">
      ${candsHtml}
    </div>
  `;
  return wrapper;
}

/**
 * ノード(または共通行の候補)の種別(type)に応じたパラメータ入力欄のHTML断片を返す。
 * 実体は NODE_TYPES_UI[node.type].paramsUI() への委譲。種別ごとのUIを個別に
 * 分岐させず1箇所(NODE_TYPES_UI)にまとめてあるので、ここでは呼び出すだけでよい。
 *
 * @param {object} node - type/a/b/cap を持つノードまたは候補オブジェクト。
 * @param {?string} [parentId] - 共通行の候補の場合、その共通行のid。個別ノードの場合は null。
 * @param {?number} [candIdx] - 共通行の候補の場合、その候補のインデックス。個別ノードの場合は null。
 * @returns {string} パラメータ入力欄のHTML文字列。
 */
function getParamsUI(node, parentId = null, candIdx = null) {
  // updateParam() の第2・第3引数(対象の指定)。個別ノードは candIdx を null に
  // することで「共通行の候補ではない」ことを表す。
  const targetArgs =
    parentId !== null ? `'${parentId}', ${candIdx}` : `'${node.id}', null`;

  const def = NODE_TYPES_UI[node.type];
  return def ? def.paramsUI(node, targetArgs) : "";
}

// === 4. D&D ===
//
// 【重要な仕様】個別ノードはA列/B列の間を移動できない(列を越えた移動は禁止)。
// 個別ノードは常に「自分がもともと属している列の中」でのみ並び替えができる。
//
// 挿入ラインインジケーター(#dropIndicatorLine)は、ドロップ先要素自体の
// border を書き換えるのではなく、position:fixed の専用要素を都度
// リサイズ・再配置して重ねる方式にしている
// (border を付け替えると要素のボックスサイズが変わってガタつくため)。

/**
 * 挿入ラインインジケーター(#dropIndicatorLine)を指定した位置・幅で表示する。
 *
 * @param {number} top - viewport基準のY座標(px)。
 * @param {number} left - viewport基準のX座標(px)。
 * @param {number} width - ラインの幅(px)。
 */
function showIndicatorLine(top, left, width) {
  const line = document.getElementById("dropIndicatorLine");
  if (!line) return;
  line.style.top = `${top}px`;
  line.style.left = `${left}px`;
  line.style.width = `${width}px`;
  line.style.display = "block";
}

/** 挿入ラインインジケーターを非表示にする。 */
function clearIndicators() {
  const line = document.getElementById("dropIndicatorLine");
  if (line) line.style.display = "none";
}

/**
 * ドラッグ開始時のハンドラ。AppState.draggedId にドラッグ対象のidを記録する。
 *
 * @param {DragEvent} e
 * @param {string} id - ドラッグ対象要素(node または common)のid。
 */
function onDragStart(e, id) {
  e.stopPropagation();
  AppState.draggedId = id;
  e.dataTransfer.effectAllowed = "move";
}

/**
 * ドラッグ中の要素が他の要素上を通過した際のハンドラ。
 * ドロップ可否の判定と、挿入ライン(showIndicatorLine)の位置・幅の計算を行う。
 *
 * 列を越えた個別ノードの移動は禁止のため、その場合は e.preventDefault() を呼ばずに
 * ブラウザ標準の「ここにはドロップできない」表示に任せ、drop イベントも発生させない。
 *
 * @param {DragEvent} e
 * @param {string} targetId - ドラッグ中の要素がホバーしている対象要素のid。
 */
function onElementDragOver(e, targetId) {
  if (!AppState.draggedId || AppState.draggedId === targetId) return;

  const draggedItem = AppState.items.find((it) => it.id === AppState.draggedId);
  const targetItem = AppState.items.find((it) => it.id === targetId);
  if (!draggedItem || !targetItem) return;

  // 個別ノード同士で列(A/B)が異なる場合は移動禁止。
  // preventDefault を呼ばないことで、ブラウザ標準の
  // 「ここにはドロップできない」動作に任せ、drop イベントも発生させない。
  if (
    draggedItem.kind === "node" &&
    targetItem.kind === "node" &&
    draggedItem.col !== targetItem.col
  ) {
    clearIndicators();
    return;
  }

  e.preventDefault();
  e.stopPropagation();

  const el = e.currentTarget;
  const rect = el.getBoundingClientRect();
  const midY = rect.top + rect.height / 2;
  const insertBefore = e.clientY < midY;
  const top = insertBefore ? rect.top : rect.bottom;

  let left, width;

  if (draggedItem.kind === "common") {
    // 共通行の移動は常にパイプライン全幅(A列・B列を横断)で挿入される。
    const pipelineRect = document
      .getElementById("pipelineContainer")
      .getBoundingClientRect();
    left = pipelineRect.left;
    width = pipelineRect.width;
  } else if (targetItem.kind === "common") {
    // 個別ノードは列を越えられないため、共通行の上でホバーしても
    // 自分の列側の半分にだけ挿入ラインを表示する(カーソル位置には依存しない)。
    width = rect.width / 2;
    left = draggedItem.col === "a" ? rect.left : rect.left + width;
  } else {
    // 個別ノード同士(同じ列)の場合は、その列のカード幅のみに収める。
    left = rect.left;
    width = rect.width;
  }

  showIndicatorLine(top, left, width);
}

/**
 * ドロップ時のハンドラ。AppState.items 内でドラッグ対象を取り除き、
 * ドロップ位置(targetId の前後)へ挿入し直すことで並び替えを実現する。
 * スワップ(位置の交換)ではなく、常にインサート(割り込み挿入)動作である。
 *
 * @param {DragEvent} e
 * @param {string} targetId - ドロップ先要素のid。
 */
function onElementDrop(e, targetId) {
  if (!AppState.draggedId || AppState.draggedId === targetId) return;

  const draggedItem = AppState.items.find((it) => it.id === AppState.draggedId);
  const targetItem = AppState.items.find((it) => it.id === targetId);
  if (!draggedItem || !targetItem) return;

  // dragover 側で既に弾いているはずだが、ドロップ時にも念のため列越え移動を禁止する。
  if (
    draggedItem.kind === "node" &&
    targetItem.kind === "node" &&
    draggedItem.col !== targetItem.col
  ) {
    clearIndicators();
    return;
  }

  e.preventDefault();
  e.stopPropagation();
  clearIndicators();

  const el = e.currentTarget;
  const rect = el.getBoundingClientRect();
  const insertAfter = e.clientY >= rect.top + rect.height / 2;

  const dragIdx = AppState.items.findIndex(
    (it) => it.id === AppState.draggedId,
  );
  if (dragIdx < 0) return;

  pushHistory();

  // 列(col)は一切変更しない。個別ノードは常に自分の列の中だけで並び替わる。
  AppState.items.splice(dragIdx, 1);

  let newIdx = AppState.items.findIndex((it) => it.id === targetId);
  if (newIdx < 0) newIdx = AppState.items.length;
  if (insertAfter) newIdx++;

  AppState.items.splice(newIdx, 0, draggedItem);
  AppState.draggedId = null;

  renderPipeline();
}

/**
 * A列/B列の背景(カードが無い領域)上をドラッグ中に通過した際のハンドラ。
 * ドロップを許可するために e.preventDefault() のみ行う。
 *
 * @param {DragEvent} e
 */
function onContainerDragOver(e) {
  if (!AppState.draggedId) return;
  e.preventDefault();
}

/**
 * A列/B列の背景(カードが無い領域)へドロップした際のハンドラ。
 * 列を越えた移動を禁止しているため、ここでは col を変更しない
 * (カード同士の並び替え自体は onElementDrop 側で行う)。
 *
 * @param {DragEvent} e
 * @param {'a'|'b'} _targetCol - ドロップ先の列 (現状は未使用)。
 */
function onContainerDrop(e, _targetCol) {
  if (!AppState.draggedId) return;
  e.preventDefault();
  e.stopPropagation();
  clearIndicators();

  AppState.draggedId = null;
  renderPipeline();
}

// === 5. データ操作関数 ===

/**
 * id で指定した item (node または common) の任意のプロパティを更新する。
 *
 * @param {string} id - 更新対象の item id。
 * @param {string} key - 更新するプロパティ名 (例: 'name')。
 * @param {*} val - 新しい値。
 */
function updateItem(id, key, val) {
  const item = AppState.items.find((i) => i.id === id);
  if (item) {
    pushHistory();
    item[key] = val;
  }
}

/**
 * パラメータ入力欄(a/b/cap)の入力を数式として評価し、対象ノード(または共通行の
 * 候補)へ反映する。
 *
 * 保持するのは評価値(item.a 等)と入力された数式そのもの(item.aExpr 等)の
 * 両方である。探索の計算(search-core.js の NODE_TYPES.apply、Web Worker側も
 * 含む)が参照するのは評価値だけであり、数式の方は入力欄の再表示専用
 * (paramFieldValue()参照)。こうすることで、計算経路には数式を一切持ち込まず、
 * かつ利用者は書いた式のまま編集を続けられる。
 *
 * 【不正な入力の扱い】数式として解釈できない場合は state を書き換えず、入力欄に
 * .input-error(赤枠)を付けるだけにする。直前の有効な値を維持することで、
 * 打ち間違いによって探索条件が黙って 0 に化けるのを防ぐ。エラー表示が残ったまま
 * 探索を実行しようとした場合は executeSearch() が検出して中断する。
 *
 * @param {HTMLInputElement} inputEl - 入力欄自身 (onchange の this)。
 * @param {string} id - 対象の item id (個別ノード自身、または共通行のid)。
 * @param {?number} candIdx - 共通行の候補インデックス。個別ノードの場合は null。
 * @param {'a'|'b'|'c'|'cap'} key - 更新するパラメータ名。
 */
function updateParam(inputEl, id, candIdx, key) {
  const item = AppState.items.find((i) => i.id === id);
  if (!item) return;
  const target =
    candIdx !== null && item.kind === "common"
      ? item.candidates[candIdx]
      : item;
  if (!target) return;

  const raw = inputEl.value.trim();
  const result = evaluateExpression(raw);
  if (!result.ok) {
    inputEl.classList.add("input-error");
    inputEl.title = "数式として解釈できません。" + PARAM_EXPR_HINT;
    return;
  }

  inputEl.classList.remove("input-error");
  // 数式を書いた場合、その欄の実際の値がホバーで確認できるようにする。
  inputEl.title = `= ${result.value}\n${PARAM_EXPR_HINT}`;

  pushHistory();
  target[key] = result.value;
  target[key + "Expr"] = raw;
}

/**
 * ノード(または共通行の候補)から、数式表示用のフィールド(aExpr/bExpr/cExpr/capExpr)を
 * 取り除く。種別(type)変更で既定パラメータへリセットする際に、変更前の種別で
 * 入力されていた数式が入力欄に残るのを防ぐために呼ぶ。
 *
 * @param {object} target - 対象のノードまたは共通行候補。
 */
function clearParamExprs(target) {
  delete target.aExpr;
  delete target.bExpr;
  delete target.cExpr;
  delete target.capExpr;
}

/**
 * 個別ノードの種別(type)を変更し、種別ごとの既定パラメータへリセットする。
 *
 * @param {string} id - 対象ノードのid。
 * @param {'linear'|'softcap'|'floor'} type - 変更後の種別。
 */
function updateNodeType(id, type) {
  const item = AppState.items.find((i) => i.id === id);
  if (item && item.kind === "node") {
    pushHistory();
    item.type = type;
    clearParamExprs(item);
    Object.assign(item, NODE_TYPES_UI[type].defaults());
    renderPipeline();
  }
}

/**
 * id で指定した item (node または common) をパイプラインから削除する。
 *
 * @param {string} id - 削除対象の item id。
 */
function removeItem(id) {
  pushHistory();
  AppState.items = AppState.items.filter((i) => i.id !== id);
  renderPipeline();
}

/**
 * 個別ノード用の一意なidを発行する ('n_'接頭辞+タイムスタンプ+乱数4桁)。
 * addNode() と duplicateAtoB() の双方で必要なため切り出している。
 *
 * @returns {string} 新規ノードid。
 */
function generateNodeId() {
  return "n_" + Date.now() + Math.random().toString(36).substr(2, 4);
}

/**
 * 指定した列に、既定値(linear, a=1, b=0 = 恒等関数)の新規個別ノードを追加する。
 *
 * @param {'a'|'b'} col - 追加先の列。
 */
function addNode(col) {
  pushHistory();
  AppState.items.push({
    id: generateNodeId(),
    kind: "node",
    col: col,
    type: "linear",
    name: "新規補正",
    a: 1,
    b: 0,
  });
  renderPipeline();
}

/** 候補を1件持つ新規共通行をパイプライン末尾に追加する。 */
function addCommonRow() {
  pushHistory();
  AppState.items.push({
    id: "c_" + Date.now(),
    kind: "common",
    name: "新規共通補正",
    candidates: [{ type: "linear", name: "通常", a: 1, b: 0 }],
  });
  renderPipeline();
}

/**
 * 補正関数A列の個別ステップを、同じ並び順のまま近似関数B列へ複製する。
 * 既存のB列ステップは複製前に削除し、A列の内容(名称・種別・パラメータ)で置き換える。
 * A(x)とB(x)の差分を1ステップずつ確認したい場合などに、
 * まずA列と全く同じB列を作ってから少しずつ変更していく用途を想定している。
 */
function duplicateAtoB() {
  pushHistory();

  AppState.items = AppState.items.filter(
    (it) => !(it.kind === "node" && it.col === "b"),
  );

  const currentItems = AppState.items.slice();
  let offset = 0;
  currentItems.forEach((item, idx) => {
    if (item.kind === "node" && item.col === "a") {
      const copy = {
        ...item,
        id: generateNodeId(),
        col: "b",
      };
      AppState.items.splice(idx + 1 + offset, 0, copy);
      offset++;
    }
  });

  renderPipeline();
}

/**
 * 共通行内の指定した候補のプロパティを更新する。
 * key が 'type' の場合は種別ごとの既定パラメータへリセットしてから再描画する。
 *
 * @param {string} parentId - 対象の共通行のid。
 * @param {number} candIdx - 対象候補のインデックス。
 * @param {string} key - 更新するプロパティ名。
 * @param {*} val - 新しい値。
 */
function updateCand(parentId, candIdx, key, val) {
  const item = AppState.items.find((i) => i.id === parentId);
  if (item && item.kind === "common" && item.candidates[candIdx]) {
    pushHistory();
    if (key === "type") {
      item.candidates[candIdx].type = val;
      clearParamExprs(item.candidates[candIdx]);
      Object.assign(item.candidates[candIdx], NODE_TYPES_UI[val].defaults());
      renderPipeline();
    } else {
      item.candidates[candIdx][key] = val;
    }
  }
}

/**
 * 共通行に既定値(linear, a=1, b=0 = 恒等関数)の新規候補を追加する。
 *
 * @param {string} parentId - 対象の共通行のid。
 */
function addCand(parentId) {
  const item = AppState.items.find((i) => i.id === parentId);
  if (item && item.kind === "common") {
    pushHistory();
    item.candidates.push({ type: "linear", name: "新規", a: 1, b: 0 });
    renderPipeline();
  }
}

/**
 * 共通行から指定インデックスの候補を削除する。
 *
 * @param {string} parentId - 対象の共通行のid。
 * @param {number} candIdx - 削除する候補のインデックス。
 */
function removeCand(parentId, candIdx) {
  const item = AppState.items.find((i) => i.id === parentId);
  if (item && item.kind === "common") {
    pushHistory();
    item.candidates.splice(candIdx, 1);
    renderPipeline();
  }
}

// === 6. 探索・計算ロジック ===

/**
 * 補正関数A列と近似関数B列の構成(ノード種別・パラメータ)が完全に一致しているかを判定する。
 * 一致している場合、探索しても差分は絶対に見つからない。
 *
 * 数式の代数的展開・単純化は行わず、
 * 各ステップの構成ノード種別および設定パラメータの直接比較のみで判定する。
 *
 * この関数はDOM操作を持たない純粋な判定関数(真偽値を返すだけ)である。
 * 警告の表示は呼び出し側(executeSearch())が判定結果を見て alert() で行う
 * ── パイプラインの編集ごとに常時バナーを更新するのではなく、
 * 探索実行ボタンを押した時だけ伝える方式にしているため。
 *
 * @returns {boolean} 補正関数Aと近似関数Bの構成が完全に一致していれば true。
 */
function isIdenticalAB() {
  const extractColNodes = (col) => {
    return AppState.items
      .map((item) => {
        if (item.kind === "common")
          return {
            k: "common",
            c: item.candidates.map((c) => ({
              t: c.type,
              a: c.a,
              b: c.b,
              cap: c.cap,
            })),
          };
        if (item.col === col)
          return {
            k: "node",
            t: item.type,
            a: item.a,
            b: item.b,
            cap: item.cap,
          };
        return null;
      })
      .filter((x) => x !== null);
  };

  const strA = JSON.stringify(extractColNodes("a"));
  const strB = JSON.stringify(extractColNodes("b"));

  return strA === strB;
}

/**
 * 整数入力欄(最低保証火力|夜偵・表示火力・表示雷装)の値を整数に正規化する。
 *
 * これらの値は整数のみを扱う。input[type=number] は step 属性に反する値でも
 * 貼り付け等で入力でき、readBaseInputs() の parseInt() が黙って切り捨てるため、
 * 入力確定時に欄の表示自体を整数(かつ min 属性以上)へ書き戻して、
 * 表示値と探索に使う値を一致させる。
 *
 * @param {HTMLInputElement} el - 対象の入力欄。
 */
function normalizeIntInput(el) {
  const min = el.min === "" ? 0 : Number(el.min);
  const n = Math.trunc(Number(el.value));
  el.value = String(Number.isFinite(n) ? Math.max(n, min) : min);
}

/**
 * 数式を受け付ける入力欄の内容を検証し、解釈できなければ赤枠にする。
 *
 * パイプラインのパラメータ欄(updateParam)と違い、値を state へ持たずに入力欄
 * そのものを唯一の保管場所とする欄(基本攻撃力セクションの改修効果欄など)向け。
 * 値は読み取り時(readBaseInputs)に評価する。
 *
 * 解釈できない入力が残ったまま探索を実行しようとした場合は executeSearch() が
 * .input-error を検出して中断する。
 *
 * @param {HTMLInputElement} el - 対象の入力欄。
 * @returns {boolean} 数式として解釈できれば true。
 */
function validateExprField(el) {
  const raw = el.value.trim();
  const result = raw === "" ? { ok: true, value: 0 } : evaluateExpression(raw);
  if (!result.ok) {
    el.classList.add("input-error");
    el.title = "数式として解釈できません。" + PARAM_EXPR_HINT;
    return false;
  }
  el.classList.remove("input-error");
  el.title = `= ${result.value}\n${PARAM_EXPR_HINT}`;
  return true;
}

/**
 * 「1. 基本攻撃力」セクションの5入力欄(探索範囲N・改修スロット数S・最低保証火力・
 * 表示火力・表示雷装)を読み取って返す。updateEstimates() と executeSearch() が
 * 同じ5つの getElementById(...).value 読み取りを必要とするため共通化してある
 * (updateEstimatesはN・Sしか使わないが、呼び出し側で必要な分だけ分割代入すればよい)。
 *
 * @returns {{ N: number, S: number, slotAtMost: boolean, base: number, fp: number,
 *   tp: number, fixedStar: {val: number, label: string} }}
 */
function readBaseInputs() {
  return {
    N: parseInt(document.getElementById("rangeN").value) || 0,
    ...readSlotSelection(),
    base: parseInt(document.getElementById("baseVal").value) || 0,
    fp: parseInt(document.getElementById("fpVal").value) || 0,
    tp: parseInt(document.getElementById("tpVal").value) || 0,
    fixedStar: readFixedStar(),
  };
}

/**
 * 改修スロット数の選択(#slotS)を読み取る。
 *
 * 選択肢には「ちょうどS枠」(値 "2" など)と「0〜S枠」(値 "0-2" など)がある。
 * 後者は、改修されていない枠が混じる可能性を含めて探索したい場合に使う
 * (★の下限が1のため、未改修の枠は「枠数を減らす」ことでしか表せない)。
 *
 * @returns {{ S: number, slotAtMost: boolean }} 枠数の上限と、それ以下も含めるか。
 */
function readSlotSelection() {
  const raw = document.getElementById("slotS").value;
  const atMost = String(raw).startsWith("0-");
  return {
    S: parseInt(atMost ? String(raw).slice(2) : raw) || 0,
    slotAtMost: atMost,
  };
}

/**
 * 改修効果欄(#fixedStar)を読み取り、加算値と表示ラベルを返す。
 *
 * 改修スロットによる列挙(buildStarBonuses)と違い、この欄の値は全ての組み合わせに
 * 常に加算される。値と一緒に入力された文字列そのものをラベルとして持ち回るのは、
 * 結果テーブルの「改修効果式」に 1.5sqrt(3)+0.2*3 のように「何を足した結果か」を
 * そのまま出すため。
 *
 * 空欄は0として扱う。数式として解釈できない場合も0を返すが、その状態では
 * executeSearch() が .input-error を見て探索を中断するため、この値は使われない。
 *
 * @returns {{ val: number, label: string }} 加算値と、入力された数式そのもの
 *   (空欄・0 の場合は空文字。ラベルに足す意味がないため)。
 */
function readFixedStar() {
  const el = document.getElementById("fixedStar");
  if (!el) return { val: 0, label: "" };

  const raw = el.value.trim();
  if (raw === "") return { val: 0, label: "" };

  const result = evaluateExpression(raw);
  if (!result.ok || result.value === 0) {
    return { val: result.ok ? result.value : 0, label: "" };
  }
  return { val: result.value, label: raw };
}

/**
 * 現在の入力値(N, S, 改修計算関数の選択状況, 共通行の候補数)から
 * 総探索パターン数を概算し、#estimateDisplay に表示する。
 *
 * 計算式は
 *   総パターン数 = (N+1) × 改修関数パターン数 × Π(共通行ごとの候補関数数)
 * である。改修関数パターン数は、各スロットが独立に「改修計算関数×★値」を選べる
 * (search-core.js の buildStarBonuses()参照)ことを踏まえ、選択中の関数数をF、
 * スロット数をSとして重複組み合わせ H(10F, S) で計算する(「1個の選択肢」が
 * 10通りの★値ではなく「関数×★値」の10F通りになるため)。「0〜S枠」を選んで
 * いる場合は k=0..S の総和になる。
 * この式は buildStarBonuses() が実際に列挙するパターン数と一致させること。
 */
function updateEstimates() {
  const { N, S, slotAtMost } = readBaseInputs();
  const fCheckedCount = document.querySelectorAll(".formula-cb:checked").length;

  let starPatterns = 1;
  if (S > 0 && fCheckedCount > 0) {
    // H(10F, k) = C(10F+k-1, k) を漸化式 h *= (10F+i-1)/i (i=1..k) で計算する。
    // 「0〜S枠」を選んでいる場合は k=0..S の総和(k=0 は改修なしの1通り)。
    const n = 10 * fCheckedCount;
    let h = 1;
    let sum = 1;
    for (let k = 1; k <= S; k++) {
      h = (h * (n + k - 1)) / k;
      sum += h;
    }
    starPatterns = slotAtMost ? sum : h;
  } else if (S > 0 && fCheckedCount === 0) {
    starPatterns = 0;
  }

  let pathPatterns = 1;
  AppState.items.forEach((item) => {
    if (item.kind === "common")
      pathPatterns *= Math.max(1, item.candidates.length);
  });

  const total = (N + 1) * starPatterns * pathPatterns;
  document.getElementById("estimateDisplay").textContent =
    Math.round(total).toLocaleString();
}

/**
 * 探索の入力条件となるUI ── data-lock-during-search 属性を持つコンテナ
 * (現状は index.html の #section1Body と #pipelineSection の2つ。
 * 1節: 基本攻撃力の入力欄・改修計算関数チェックボックス。2節: 共通補正/
 * 補正の追加ボタン・複製ボタン・#pipelineContainer内のノード編集・D&D) ──
 * の有効/無効を切り替える。
 *
 * 探索はWeb Worker上で非同期に走る(runSearchParallel())ため、実行中も画面の
 * 他の部分を操作できてしまう。実行中にこれらを編集すると「画面に表示されている
 * 入力条件」と「実際に探索された(これから表示される結果が対応する)入力条件」が
 * 食い違うため、探索実行中は編集不可にする。
 *
 * ロック対象をJS側の固定リストで列挙せず、HTML側の data-lock-during-search 属性で
 * 宣言する形にしてあるのは、列挙漏れを防ぐため。探索条件に影響する新しいUI要素を
 * 追加する場合は、この属性を持つコンテナの内側に置くこと。属性さえ付いていれば
 * 自動的にロック対象に含まれる。
 *
 * pointer-events:none はマウスでのクリック/ドラッグ操作しか防げない
 * (フォーカス済み、またはTabキーでフォーカス移動した input/select は
 * キーボードから編集できてしまう)ため、input/select/button/textarea
 * には別途 disabled 属性を設定する。これらの対象外(D&Dのドラッグハンドル
 * など)は pointer-events:none のみに頼る。また、キーボードショートカット
 * (Ctrl+Zのundo())は #executeBtn の disabled 状態を個別にチェックして
 * ガードしている(undo()参照)。
 *
 * @param {boolean} locked - true で編集不可にする。
 */
function setPipelineEditingLocked(locked) {
  document.querySelectorAll("[data-lock-during-search]").forEach((el) => {
    el.classList.toggle("opacity-60", locked);
    el.classList.toggle("pointer-events-none", locked);
    el.querySelectorAll("input, select, button, textarea").forEach(
      (control) => {
        control.disabled = locked;
      },
    );
  });
}

/**
 * 反例探索を開始する(executeSearch ボタンの onclick から呼ばれるエントリポイント)。
 *
 * 探索本体 (runSearchParallel) は N×改修組み合わせ×共通分岐×パス数 のネストした
 * ループで、件数によっては数百ms〜数秒かかる重い処理になる。そのままでは
 * 「計算中なのか、固まっているのか、不一致0件で終わっただけなのか」が見た目上
 * 区別できないため、ここで先にボタンを「計算中…」表示・押下不可にしてから
 * setTimeout(...,0) で1フレーム分処理を遅延させ、ブラウザに「計算中」の表示を
 * 描画する猶予を与えたうえで実際の探索 (runSearchParallel) を実行する。
 * 完了時はボタンを元に戻し、結果件数バッジと「不一致はありませんでした」
 * メッセージを一瞬光らせる(flashSearchCompletion)ことで、結果が0件のまま
 * 変化しなくても「今回の実行はここまで完了した」ことが分かるようにしている
 * (alert によるモーダル通知は使わない)。
 *
 * 補正関数Aと近似関数Bの構成が完全に一致している場合は、実行してもすべて差分ゼロになる
 * (=無意味な実行である)ことを alert() で伝える(同一性警告)。
 * これは実行前の確認事項であり、計算中/完了とは別軸の情報のためalertのままにしている。
 */
function executeSearch() {
  // 数式として解釈できないパラメータ欄(updateParam()が.input-errorを付けたもの)が
  // 残っている場合、その欄の値は直前の有効値のままであり、画面の表示と探索に
  // 使われる値が食い違う。気付かないまま実行して誤った反例を読むことになるため、
  // ここで実行を止めて修正を促す。
  const invalidCount = document.querySelectorAll(".input-error").length;
  if (invalidCount > 0) {
    alert(
      `⚠️ 数式として解釈できない入力欄が${invalidCount}件あります(赤枠)。修正してから実行してください。`,
    );
    return;
  }

  if (isIdenticalAB()) {
    alert(
      "⚠️ 警告: 補正関数Aと近似関数Bの構成が完全に一致しています。差分は検出されません。",
    );
  }

  const { N, S, slotAtMost, base, fp, tp, fixedStar } = readBaseInputs();

  const estStr = document
    .getElementById("estimateDisplay")
    .textContent.replace(/,/g, "");
  if (parseInt(estStr) > 500000) {
    if (!confirm(`パターン数が膨大(${estStr}件)です。実行しますか?`)) return;
  }

  // 表示桁数は入力欄のonchangeには反応させず、実行のこのタイミングでまとめて
  // 読み取る(displayDecimalsのJSDoc参照)。上限は入力欄自身のmax属性から
  // 読み取る(値をここに複製して二重管理にしない)。範囲外の値(キーボード
  // 直接入力はHTMLのmax属性による制限を受けない)をtoFixed()にそのまま渡すと
  // Number.prototype.toFixed() は引数が0〜100の範囲外だとRangeErrorを投げる
  // 仕様のため、ここで必ず0〜maxへクランプする。
  const decimalsEl = document.getElementById("displayDecimals");
  const decimalsInput = parseInt(decimalsEl.value);
  const decimalsMax = parseInt(decimalsEl.max);
  displayDecimals = Number.isFinite(decimalsInput)
    ? Math.min(Math.max(decimalsInput, 0), decimalsMax)
    : 5;

  const btn = document.getElementById("executeBtn");
  const originalLabel = btn.textContent;
  btn.disabled = true;
  btn.textContent = "計算中…";
  setPipelineEditingLocked(true);

  setTimeout(() => {
    runSearchParallel(N, S, slotAtMost, base, fp, tp, fixedStar)
      .catch((err) => {
        console.error(err);
        alert(
          "探索中にエラーが発生しました。詳細はブラウザの開発者ツールのコンソールを確認してください。",
        );
      })
      .finally(() => {
        btn.disabled = false;
        btn.textContent = originalLabel;
        setPipelineEditingLocked(false);
      });
  }, 0);
}

/**
 * total件(反復変数i=0〜total-1)の作業を、workerCount個の区間へできるだけ
 * 均等に分割する。
 *
 * 単純に Math.ceil(total/workerCount) 幅で区切ると割り切れない場合に
 * workerCount個より少ない区間しか生成されず、意図した並列度に届かない
 * (例: total=51, workerCount=16 だと ceil(51/16)=4幅の区間が13個しかできず
 * 16並列にならない)。そのため余り(remainder)分だけ先頭側の区間に1個ずつ
 * 多く割り振り、区間数が必ず workerCount 個になるようにする。
 *
 * @param {number} total - 分割対象の総件数。
 * @param {number} workerCount - 分割する区間数(=起動するWorker数)。
 * @returns {Array<{ iStart: number, iEnd: number }>} 各区間の [iStart, iEnd](両端含む)。
 */
function splitIntoChunks(total, workerCount) {
  const baseSize = Math.floor(total / workerCount);
  const remainder = total % workerCount;
  const chunks = [];
  let start = 0;
  for (let w = 0; w < workerCount; w++) {
    const size = baseSize + (w < remainder ? 1 : 0);
    chunks.push({ iStart: start, iEnd: start + size - 1 });
    start += size;
  }
  return chunks;
}

/**
 * 1つのWorker(search-worker.js)を起動し、担当区間(chunk)の探索結果を
 * 計算させて受け取る。成功・失敗いずれの場合もWorkerは必ず terminate() し、
 * リソース(スレッド)を残さないようにする。
 *
 * @param {{ iStart: number, iEnd: number }} chunk - このWorkerが担当するiの区間。
 * @param {object} payload - chunk以外の共通パラメータ(starBonuses/paths/base/fp/tp)。
 * @returns {Promise<object[]>} この区間で見つかった反例(A(x)≠B(x))の配列。
 */
function runWorkerChunk(chunk, payload) {
  return new Promise((resolve, reject) => {
    const worker = new Worker("js/search-worker.js");
    worker.onmessage = (e) => {
      worker.terminate();
      resolve(e.data.results);
    };
    worker.onerror = (err) => {
      worker.terminate();
      reject(err);
    };
    worker.postMessage({ ...payload, iStart: chunk.iStart, iEnd: chunk.iEnd });
  });
}

/**
 * Web Workerでの並列実行が失敗した場合のフォールバック。メインスレッド上で
 * computeSearchResults() を1回呼び、範囲全体(0〜N)を一度に計算する。
 * 並列化されない(=単一コアのみ使用)以外はWorker経路と同じ結果を返す
 * (実際の計算ループはsearch-core.jsの同一関数を使うため、結果は完全に一致する)。
 *
 * @param {Array<{val:number, label:string}>} starBonuses - buildStarBonuses()の結果(runSearchParallel()で計算済み)。
 * @param {Array<{pathA:object[], pathB:object[], names:string[]}>} paths - generateExecutionPaths()の結果(同上)。
 * @param {number} N - 探索範囲(反復変数iの上限)。
 * @param {number} base - 最低保証火力|夜偵。
 * @param {number} fp - 表示火力。
 * @param {number} tp - 表示雷装。
 * @returns {object[]} 反例(A(x)≠B(x))の配列。
 */
function runSearchSequential(starBonuses, paths, N, base, fp, tp) {
  return computeSearchResults({
    starBonuses,
    paths,
    iStart: 0,
    iEnd: N,
    base,
    fp,
    tp,
  });
}

/**
 * chunk単位の結果配列(Worker経路)または単一の結果配列(フォールバック経路)を
 * AppState.results へ統合し、結果テーブルの描画・完了フィードバックまで行う。
 * runSearchParallel() の両経路(Worker並列/非並列フォールバック)から共通で呼ぶ。
 *
 * @param {object[][]} resultsPerChunk - 各区間(またはフォールバックの単一区間)の結果配列の配列。
 */
function mergeResultsAndRender(resultsPerChunk) {
  // Worker経路: Promise.all は各要素を「解決順」ではなく「渡した配列の順序」で
  // 返す仕様のため、resultsPerChunk は必ず chunks(=splitIntoChunksが返す
  // iStart昇順の区間列)と同じ順序になる。各chunk自身の内部ループもi昇順で
  // 結果を積んでいる(search-core.js の computeSearchResults 参照)。
  // フォールバック経路(runSearchSequential)も同様に単一のi昇順ループである。
  // したがって flat() した時点で全体が必ず dispX 昇順になっており、
  // 下で AppState.sort を dispX 昇順にリセットする値と既に一致しているため、
  // ここで改めて sortResults() を呼ぶ必要はない(結果件数が多いほど
  // コストの大きいO(n log n)処理を、保証済みの並び順に対して重ねて走らせない)。
  //
  // デフォルトのソートキーを x(dispXに最低保証火力|夜偵と改修効果値を加えた値)ではなく
  // dispX にしているのはこの保証を成立させるため。x は同じi(dispX)の中でも
  // 改修値の組み合わせ(starBonuses、列挙順は合計値の大小と無関係)によって
  // 前後しうるため、xを既定ソートキーにすると上記の不変条件が崩れる。
  AppState.results = resultsPerChunk.flat();

  // 探索結果セクションは常時表示だが、折りたたまれている状態で実行された場合は
  // 結果が見えないままになってしまうため展開する。
  if (document.getElementById("resultsBody").classList.contains("hidden")) {
    toggleSection("resultsBody");
  }
  document.getElementById("resultCount").textContent =
    `${AppState.results.length.toLocaleString()} 件`;

  AppState.sort = [{ col: "dispX", asc: true }];
  AppState.page = 0;
  // 前回の探索結果に対する行選択は、結果が総入れ替えになった時点で意味を失う。
  AppState.selectedRows.clear();
  AppState.selectionAnchor = null;
  renderTable();

  // 件数が前回と同じ(0件のまま等)でも「今回の実行が完了した」ことが視覚的に
  // 分かるよう、結果件数バッジと「不一致はありませんでした」メッセージを
  // 一瞬だけ強調表示する。
  flashSearchCompletion();
}

/**
 * 反例探索の本体。可能な場合は複数のWeb Worker(search-worker.js)に分割して
 * 並列実行し、Workerが使えない環境ではメインスレッドでの逐次計算にフォールバックする。
 *
 * 初期値 x = 最低保証火力|夜偵 + 表示火力 + 表示雷装 + 反復変数i + 改修効果 を
 * あらゆる i (0〜N), 改修値の組み合わせ, 共通行の分岐パターンについて求め、
 * それぞれA列パス・B列パスを適用した結果 A(x), B(x) を比較する。
 * A(x) ≠ B(x) となった組み合わせのみを AppState.results に集約し、結果テーブルを描画する。
 *
 * 【並列化】この探索は反復変数 i (0〜N) が最も外側のループで、i ごとの計算は
 * 互いに独立している。そこで i の範囲を navigator.hardwareConcurrency
 * (実行環境のCPU論理コア数)個の連続区間に分割し(splitIntoChunks)、区間ごとに
 * 1つのWorkerを起動して並列に計算させる(runWorkerChunk)。単一スレッドの
 * 同期ループでは複数CPUコアを使えないうえ、実行中は画面(UI)が完全に
 * ブロックされる(setTimeout(...,0)による遅延は「計算中」表示を描画する猶予に
 * なるだけで、計算自体は速くならない)。
 *
 * 【フォールバック】HTMLファイルを file:// で直接開いた場合、Chromium系
 * ブラウザはWorker生成そのものを拒否する。GitHub Pages等のHTTP(S)配信では
 * 問題なく並列化されるが、file://でのローカル動作確認でも探索機能自体は
 * 使えるよう、Worker側で何らかの失敗が起きた場合は単一コアでの逐次計算
 * (runSearchSequential)に自動でフォールバックする。
 *
 * このフォールバックは「事前にWorkerが使えるか判定してから分岐する」方式では
 * なく、「まず並列実行を試し、失敗したら逐次計算をやり直す」方式にしてある。
 * file://下でのWorker生成失敗の起こり方はブラウザによって同期的な例外
 * (SecurityError)だったり非同期的な失敗(生成自体は成功したように見えるが、
 * スクリプトの読み込みが後から失敗する)だったりし、事前判定の同期的な
 * try/catch では検知できないケースがあるため。Promise.all(tasks) の失敗を
 * catch する方式なら、失敗の起こり方に関わらず必ず検知できる。
 *
 * catch() は Promise.all(tasks) の直後にだけ挟み、後段の
 * .then(mergeResultsAndRender) は catch の外に置くこと。
 * .then(mergeResultsAndRender).catch(...) の順にすると、
 * mergeResultsAndRender()(結果統合・テーブル描画)側の不具合まで
 * 「Workerが使えない」と誤診断し、結果件数が多いほど高くつく無駄な全件再計算を
 * 招く。Worker失敗時のフォールバック結果を(chunk単位の配列と同じ形の)配列として
 * catch から返し、成功時・フォールバック時のどちらも同じ
 * .then(mergeResultsAndRender) を通すことで、mergeResultsAndRender() 自体の
 * 不具合はここで揉み消さず executeSearch() 側の最終catchへ伝播する。
 *
 * NODE_TYPES.apply や STAR_FORMULAS.fn 等の関数は postMessage で複製できないため、
 * Workerには関数そのものではなく構造化複製可能なプレーンデータのみを渡す。
 * starBonuses(改修値の組み合わせ)とpaths(パイプラインの分岐パターン)は
 * iStart/iEndに依存せず全チャンク共通のため、ここで1回だけ計算してから
 * Workerへ渡す(computeSearchResults()のJSDoc参照)。
 *
 * @param {number} N - 探索範囲(反復変数iの上限)。
 * @param {number} S - 改修スロット数。
 * @param {boolean} slotAtMost - S枠以下(0〜S枠)も探索対象に含めるか。
 * @param {number} base - 最低保証火力|夜偵。
 * @param {number} fp - 表示火力。
 * @param {number} tp - 表示雷装。
 * @param {{val:number, label:string}} fixedStar - 常に加算する改修効果(readFixedStar()の結果)。
 * @returns {Promise<void>} 計算・結果統合・描画が完了したら解決する。
 */
function runSearchParallel(N, S, slotAtMost, base, fp, tp, fixedStar) {
  const formulaIds = Array.from(
    document.querySelectorAll(".formula-cb:checked"),
  ).map((cb) => cb.value);
  const selectedFns = resolveFormulas(formulaIds);
  const starBonuses = buildStarBonuses(S, selectedFns, fixedStar, slotAtMost);
  const paths = generateExecutionPaths(AppState.items);

  const total = N + 1;
  const workerCount = Math.max(
    1,
    Math.min(navigator.hardwareConcurrency || 4, total),
  );
  const chunks = splitIntoChunks(total, workerCount);
  const payload = { starBonuses, paths, base, fp, tp };

  const tasks = chunks.map((chunk) => runWorkerChunk(chunk, payload));

  // catch() は Promise.all(tasks) の直後にだけ挟む(理由はJSDoc参照)。
  return Promise.all(tasks)
    .catch((err) => {
      console.warn(
        "Web Workerでの並列探索に失敗したため、単一スレッドでの逐次計算にフォールバックします。",
        err,
      );
      return [runSearchSequential(starBonuses, paths, N, base, fp, tp)];
    })
    .then(mergeResultsAndRender);
}

/**
 * 要素のクラスを一瞬だけ入れ替えて元に戻す、汎用の「フラッシュ」演出。
 *
 * @param {?Element} el - 対象要素 (null の場合は何もしない。存在しない場合があるため)。
 * @param {string[]} addClasses - フラッシュ中に追加するクラス。
 * @param {string[]} removeClasses - フラッシュ中に取り除く(終了後に戻す)クラス。
 * @param {number} [durationMs=500] - フラッシュを維持する時間(ミリ秒)。
 */
function flashElement(el, addClasses, removeClasses, durationMs = 500) {
  if (!el) return;
  el.classList.remove(...removeClasses);
  el.classList.add(...addClasses);
  setTimeout(() => {
    el.classList.remove(...addClasses);
    el.classList.add(...removeClasses);
  }, durationMs);
}

/**
 * 探索完了時のフィードバック。結果件数バッジ(#resultCount)を一瞬強調色にし、
 * 結果0件の場合に表示される「不一致はありませんでした」(#noResultsMsg、
 * 0件でない場合はDOMに存在しないため flashElement 側で無視される)も同様に強調する。
 * 探索結果の件数が前回の実行と変わらない場合でも、
 * 「今回のクリックで探索が完了した」ことをユーザーに伝えるためのフィードバック。
 *
 * 強調色は「総当たり探索を実行」ボタンと同じ bg-emp-2 に統一している
 * (Tailwind標準の green-600 等を使うと、既定の配色にない色が増えてしまい、
 * かつボタンと似て非なる緑が並んで紛らわしくなるため)。
 */
function flashSearchCompletion() {
  flashElement(
    document.getElementById("resultCount"),
    ["bg-emp-2"],
    ["bg-gray-800"],
  );
  flashElement(
    document.getElementById("noResultsMsg"),
    ["bg-emp-2", "font-bold"],
    [],
  );
}

// === 7. 結果表示 ===

/**
 * 結果テーブル・TSV出力で数値を丸める小数桁数。#displayDecimals入力欄の値を
 * 「探索実行ボタンを押した時」だけ読み取ってここに反映する(executeSearch()参照)。
 *
 * 入力欄のonchangeでは更新しない。renderTable()は結果ぶんのテーブルHTMLを
 * 丸ごと作り直すため、結果件数が多いと桁数を変えるだけで毎回重い再描画が走る。
 * 桁数は実行時に決まっていれば足りるので、次の探索実行時にまとめて反映する。
 * @type {number}
 */
let displayDecimals = 5;

/**
 * 切り捨て量(floorFracA/floorFracB)の表示文字列を返す。
 *
 * 切り捨て量は「A列パスとB列パスの末尾がともにfloorのとき、そのfloorが落とした
 * 小数部分」であり(search-core.js の computeSearchResults()参照)、末尾がfloorでない
 * パスでは値そのものが存在しない。存在しないこと(null)と、切り捨て量がちょうど0で
 * あること(0.00000)は意味が違うため、前者は「-」として区別できるようにする。
 *
 * @param {?number} frac - 切り捨て量。末尾がfloorでないパスの行では null。
 * @returns {string} 表示文字列。
 */
function formatFloorFrac(frac) {
  return frac === null || frac === undefined
    ? "-"
    : frac.toFixed(displayDecimals);
}

/**
 * 結果テーブルの列定義。renderTable() (画面描画) と copyResultsAsTsv() (TSV出力) の
 * 両方から参照する唯一の定義元 (列を増減する場合はここだけ変更すればよい)。
 *
 * @type {Array<{ k: string, l: string }>}
 */
const RESULT_COLUMNS = [
  { k: "dispX", l: "表示火力+表示雷装+探索変数" },
  { k: "starLabel", l: "改修効果式" },
  { k: "starSum", l: "改修効果値" },
  { k: "x", l: "x" },
  { k: "pathName", l: "共通分岐" },
  { k: "resA", l: "A(x)" },
  { k: "resB", l: "B(x)" },
  { k: "diff", l: "A(x)-B(x)" },
  { k: "floorFracA", l: "Aの切り捨て量" },
  { k: "floorFracB", l: "Bの切り捨て量" },
];

/**
 * AppState.results を現在のソート状態 (AppState.sort、第1キーから順に比較) に従って
 * 破壊的に並べ替える。
 *
 * この関数は「結果が新しく確定した時」(mergeResultsAndRender())と
 * 「ソート条件そのものが変わった時」(setSort())の2箇所からのみ呼ぶこと。
 * renderTable() の中に置くと、ソート順が変わっていない「次へ/前へ」での
 * ページ送り(changePage())でも全件をソートし直すことになり、1ページあたりの
 * 描画件数を減らすというページングの意図が薄れる。renderTable()・changePage()
 * は「既にソート済みの結果から現在のページ分を切り出して描画するだけ」に留める。
 */
function sortResults() {
  AppState.results.sort((a, b) => {
    for (const { col, asc } of AppState.sort) {
      const va = a[col];
      const vb = b[col];

      // 値を持たない行(切り捨て量の「-」= null)は、昇順・降順のどちらでも末尾へ回す。
      // null をそのまま引き算すると 0 として扱われ、切り捨て量がちょうど0の行と
      // 混ざってしまうため、ここで明示的に分ける。
      const naA = va === null || va === undefined;
      const naB = vb === null || vb === undefined;
      if (naA || naB) {
        if (naA && naB) continue;
        return naA ? 1 : -1;
      }

      const cmp = typeof va === "string" ? va.localeCompare(vb) : va - vb;
      if (cmp !== 0) return asc ? cmp : -cmp;
    }
    return 0;
  });
}

/**
 * 結果テーブルのソート列を切り替える。
 *
 * 通常クリック: その列だけを唯一のソートキーにする(既に唯一のキーであれば昇順/降順を反転)。
 * Shift+クリック: その列を第2キー以降として追加する(既に追加済みなら昇順/降順を反転)。
 * これにより「dispXでソートしつつ、同じdispXの中ではdiffでソート」のような
 * 複合ソートができる。
 *
 * @param {string} col - ソート対象の列キー (RESULT_COLUMNS の k。例: 'dispX', 'diff')。
 * @param {MouseEvent} [event] - クリックイベント (Shiftキー判定に使う)。
 */
function setSort(col, event) {
  const isShift = !!(event && event.shiftKey);
  const idx = AppState.sort.findIndex((s) => s.col === col);

  if (isShift) {
    if (idx === -1) {
      AppState.sort.push({ col, asc: true });
    } else {
      AppState.sort[idx].asc = !AppState.sort[idx].asc;
    }
  } else {
    if (idx === 0 && AppState.sort.length === 1) {
      AppState.sort[0].asc = !AppState.sort[0].asc;
    } else {
      AppState.sort = [{ col, asc: true }];
    }
  }
  // 並び順が変わると各ページの内容も変わるため、閲覧中のページ番号を維持する
  // 意味がない。先頭ページ(0)に戻す。
  AppState.page = 0;
  sortResults();
  renderTable();
}

/**
 * 結果テーブルの1ページあたりの表示件数。
 *
 * 全件を一度に描画しないのは、結果が数千〜数万件になるとDOMへの反映
 * (tbody.innerHTMLの差し替え)自体が重く、ブラウザの反応が鈍くなるため
 * (上限を設けないと、文字列がJSエンジンの最大文字列長を超えて
 * `RangeError: Invalid string length` で描画がクラッシュすることもある)。
 *
 * 200件という値は計測に基づく。ウィンドウのリサイズ1回あたりのレイアウト
 * 再計算コストは表示行数にほぼ比例し、1000行→約65ms, 500行→約22ms,
 * 200行→約8ms である。200件なら60fpsの目安である16ms/フレームを大きく下回る。
 * table-layout:fixed は列幅決定のO(行数)コストを解消するが、各行そのものの
 * 配置計算までは省略できない。content-visibility:auto(画面外要素のレイアウトを
 * 省略する仕組み)は<table>の行(<tr>)には効かない(テーブルのレイアウト
 * アルゴリズムとの相性による既知の制限)。
 *
 * 全件のデータ自体は AppState.results に残っており、「結果をTSVでコピー」からは
 * 引き続き全件(ページ送りの影響を受けない)取得できる。
 *
 * @type {number}
 */
const PAGE_SIZE = 200;

/**
 * 結果テーブルの表示ページを相対的に切り替える(前へ/次へボタンのonclickから呼ばれる)。
 * ページ範囲外への移動は renderTable() 側でクランプされるため、ここでは
 * 単純に加算するだけでよい。
 *
 * @param {number} delta - 移動するページ数(前へ: -1、次へ: +1)。
 */
function changePage(delta) {
  AppState.page += delta;
  renderTable();
}

/**
 * AppState.results のうち現在のページ(AppState.page、PAGE_SIZE件単位)分だけを
 * #resultHeader / #resultBody に描画する。結果が0件の場合はその旨を表示する。
 *
 * ソート順の反映(AppState.results の並べ替え)はここでは行わない。
 * sortResults() のJSDoc参照。呼び出し側(setSort()/mergeResultsAndRender())が
 * 必要なタイミングで sortResults() を呼んでから renderTable() を呼ぶ前提。
 */
function renderTable() {
  document.getElementById("resultHeader").innerHTML = RESULT_COLUMNS.map(
    (c) => {
      const sortIdx = AppState.sort.findIndex((s) => s.col === c.k);
      const active = sortIdx !== -1;
      const arrow = active ? (AppState.sort[sortIdx].asc ? "▲" : "▼") : "";
      // ソートキーが複数ある場合のみ優先順位の番号(1,2,...)を添える。
      const priority = active && AppState.sort.length > 1 ? sortIdx + 1 : "";
      return `
    <th class="p-2 border-r border-gray-400 cursor-pointer hover:bg-gray-300 select-none" onclick="setSort('${c.k}', event)" title="クリック: この列でソート / Shift+クリック: 第2キー以降として追加">
      <div class="flex justify-between items-center">
        <span>${c.l}</span>
        <span class="text-[10px]">${priority}${arrow}</span>
      </div>
    </th>
  `;
    },
  ).join("");

  const total = AppState.results.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  // ソート変更・再検索以外(前へ/次への連打等)でもページ番号が範囲外にならないようクランプする。
  AppState.page = Math.min(Math.max(AppState.page, 0), totalPages - 1);

  const tbody = document.getElementById("resultBody");
  const prevBtn = document.getElementById("prevPageBtn");
  const nextBtn = document.getElementById("nextPageBtn");
  const rangeLabel = document.getElementById("paginationRange");

  if (total === 0) {
    tbody.innerHTML = `<tr><td id="noResultsMsg" colspan="${RESULT_COLUMNS.length}" class="text-center p-4 text-gray-500 transition-colors duration-150">不一致はありませんでした。</td></tr>`;
    rangeLabel.textContent = "0–0 / 全0件";
    prevBtn.disabled = true;
    nextBtn.disabled = true;
    renderSelectionStatus();
    return;
  }

  const startIdx = AppState.page * PAGE_SIZE;
  const endIdx = Math.min(startIdx + PAGE_SIZE, total);
  const rowsToRender = AppState.results.slice(startIdx, endIdx);

  // 巨大なテンプレートリテラルの += を毎回行うと中間文字列の再生成コストが
  // 積み重なるため、行ごとの文字列は配列に貯めて最後に1回だけ join する。
  //
  // r.pathName は共通行候補の名称(cand.name、ユーザーが自由入力できる文字列)を
  // 連結したものであり、他のフィールド(数値、または STAR_FORMULAS 由来の
  // 固定書式の starLabel)と異なりユーザー入力をそのまま含みうる。escapeHtml()
  // を通さず innerHTML に埋め込むとXSSになるため、ここで必ずエスケープする。
  const rowsHtml = rowsToRender.map((r, offset) => {
    const diffClass =
      r.diff > 0 ? "text-red-700 bg-red-50" : "text-blue-700 bg-blue-50";
    // 選択行の背景は、行全体(tr)ではなく各セル(td)より弱い指定になると
    // A(x)/B(x)列や差分列の列色に負けて見えなくなるため、行にクラスを付けたうえで
    // CSS側(.result-row-selected > td)でセル背景を上書きする。
    const selectedClass = AppState.selectedRows.has(r)
      ? " result-row-selected"
      : "";
    return `
      <tr class="border-b border-gray-300 hover:bg-gray-50 cursor-default${selectedClass}" onclick="onResultRowClick(${startIdx + offset}, event)">
        <td class="p-2 border-r border-gray-300 font-mono whitespace-nowrap">${r.dispX}</td>
        <td class="p-2 border-r border-gray-300 text-gray-600 break-words">${r.starLabel}</td>
        <td class="p-2 border-r border-gray-300 font-mono whitespace-nowrap">${r.starSum.toFixed(displayDecimals)}</td>
        <td class="p-2 border-r border-gray-300 font-mono whitespace-nowrap">${r.x.toFixed(displayDecimals)}</td>
        <td class="p-2 border-r border-gray-300 break-words">${escapeHtml(r.pathName)}</td>
        <td class="p-2 border-r border-gray-300 font-mono font-bold text-blue-900 bg-blue-50/50 whitespace-nowrap">${r.resA.toFixed(displayDecimals)}</td>
        <td class="p-2 border-r border-gray-300 font-mono font-bold text-red-900 bg-red-50/50 whitespace-nowrap">${r.resB.toFixed(displayDecimals)}</td>
        <td class="p-2 border-r border-gray-300 font-mono font-bold ${diffClass} whitespace-nowrap">${r.diff > 0 ? "+" : ""}${r.diff.toFixed(displayDecimals)}</td>
        <td class="p-2 border-r border-gray-300 font-mono text-gray-600 whitespace-nowrap">${formatFloorFrac(r.floorFracA)}</td>
        <td class="p-2 border-r border-gray-300 font-mono text-gray-600 whitespace-nowrap">${formatFloorFrac(r.floorFracB)}</td>
      </tr>
    `;
  });

  tbody.innerHTML = rowsHtml.join("");
  rangeLabel.textContent = `${(startIdx + 1).toLocaleString()}–${endIdx.toLocaleString()} / 全${total.toLocaleString()}件`;
  prevBtn.disabled = AppState.page <= 0;
  nextBtn.disabled = AppState.page >= totalPages - 1;
  renderSelectionStatus();
}

/**
 * 結果テーブルの行クリックによる選択操作。
 *
 * 表計算ソフトと同じ操作感になるよう、修飾キーで挙動を変える。
 *   クリック          … その行だけを選択(既存の選択は解除)
 *   Ctrl/⌘ + クリック … その行の選択・解除を切り替え(既存の選択は保つ)
 *   Shift + クリック  … 直近に基点とした行から今の行までを範囲選択
 *                       (Ctrl/⌘ を併用した場合は既存の選択に足す)
 *
 * 範囲選択の基点(AppState.selectionAnchor)は現在のソート順における添字で持つ。
 * 「今画面に並んでいる順で、ここからここまで」という指定であり、並べ替えると
 * 意味が変わるのが自然なため、選択行そのもの(オブジェクト参照)とは別扱いにする。
 *
 * @param {number} idx - クリックされた行の、現在のソート順における AppState.results 内の添字。
 * @param {MouseEvent} e - クリックイベント(修飾キーの判定に使う)。
 */
function onResultRowClick(idx, e) {
  const rows = AppState.results;
  const row = rows[idx];
  if (!row) return;

  const additive = e.ctrlKey || e.metaKey;

  if (e.shiftKey && AppState.selectionAnchor !== null) {
    const from = Math.min(AppState.selectionAnchor, idx);
    const to = Math.max(AppState.selectionAnchor, idx);
    if (!additive) AppState.selectedRows.clear();
    for (let i = from; i <= to; i++) AppState.selectedRows.add(rows[i]);
  } else if (additive) {
    if (AppState.selectedRows.has(row)) AppState.selectedRows.delete(row);
    else AppState.selectedRows.add(row);
    AppState.selectionAnchor = idx;
  } else {
    AppState.selectedRows.clear();
    AppState.selectedRows.add(row);
    AppState.selectionAnchor = idx;
  }

  renderTable();
}

/** 結果行の選択をすべて解除して再描画する(Escキー、および新規探索時に呼ぶ)。 */
function clearRowSelection() {
  if (AppState.selectedRows.size === 0) return;
  AppState.selectedRows.clear();
  AppState.selectionAnchor = null;
  renderTable();
}

/**
 * 選択件数ラベル(#selectionStatus)を現在の選択状態に合わせて更新する。
 * 未選択のときは操作方法のヒントを出し、選択中のときは件数とCtrl+Cの案内を出す。
 */
function renderSelectionStatus() {
  const el = document.getElementById("selectionStatus");
  if (!el) return;
  const count = AppState.selectedRows.size;
  el.textContent =
    count === 0
      ? "行クリックで選択"
      : `${count.toLocaleString()} 件選択中 (Ctrl+Cでコピー)`;
}

/**
 * 選択中の結果行をTSVとしてクリップボードにコピーする(Ctrl+C)。
 *
 * 出力するのは選択行のデータ行だけで、見出し行は付けない。既にTSVを貼り付けた
 * 表の下へ行を継ぎ足していく使い方を想定しているため(表全体が欲しい場合は
 * 「結果をTSVでコピー」ボタンを使う)。行の順序は画面の並び(現在のソート順)に
 * 揃える。
 *
 * 完了の通知に alert() を使わないのは、コピーのたびにダイアログを閉じる操作を
 * 強いると連続してコピーする使い方の邪魔になるため。選択件数ラベルを一瞬
 * 書き換えるだけにする。
 */
function copySelectedRowsAsTsv() {
  const selected = AppState.results.filter((r) => AppState.selectedRows.has(r));
  if (selected.length === 0) return;

  const tsv = selected.map(resultRowToTsv).join("\r\n");
  navigator.clipboard.writeText(tsv).then(
    () => {
      const el = document.getElementById("selectionStatus");
      if (!el) return;
      el.textContent = `${selected.length.toLocaleString()} 件をコピーしました`;
      flashElement(el, ["font-bold", "text-black"], [], 1500);
      setTimeout(renderSelectionStatus, 1500);
    },
    () => {
      alert(
        "クリップボードへのコピーに失敗しました。ブラウザの権限設定をご確認ください。",
      );
    },
  );
}

/**
 * TSV(タブ区切り)のフィールド値として安全な文字列にエスケープする。
 * タブ・ダブルクォート・改行のいずれかを含む場合はダブルクォートで囲み、
 * 内部のダブルクォートは2つ重ねてエスケープする(表計算ソフトの貼り付けが
 * 対応している囲み規則)。
 *
 * @param {*} value - エスケープ対象の値。
 * @returns {string} TSVフィールドとして安全な文字列。
 */
function escapeTsvField(value) {
  const str = String(value);
  if (/["\t\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * 結果1行分をTSVの1行(タブ区切り)に変換する。
 *
 * 全件コピー(copyResultsAsTsv)と選択行コピー(copySelectedRowsAsTsv)の双方から
 * 呼ぶ唯一の変換元。列の並びと丸め方を1箇所に集約し、RESULT_COLUMNS の列構成や
 * renderTable() の表示と食い違わないようにする。
 *
 * @param {object} r - AppState.results の要素1件。
 * @returns {string} タブ区切りの1行(改行は含まない)。
 */
function resultRowToTsv(r) {
  return [
    r.dispX,
    r.starLabel,
    r.starSum.toFixed(displayDecimals),
    r.x.toFixed(displayDecimals),
    r.pathName,
    r.resA.toFixed(displayDecimals),
    r.resB.toFixed(displayDecimals),
    r.diff.toFixed(displayDecimals),
    formatFloorFrac(r.floorFracA),
    formatFloorFrac(r.floorFracB),
  ]
    .map(escapeTsvField)
    .join("\t");
}

/**
 * 現在の探索結果 (AppState.results、現在のソート順) をTSV形式に変換し、
 * クリップボードにコピーする。列構成は RESULT_COLUMNS / renderTable() の
 * テーブル表示と同じにする(数値は現在の displayDecimals で丸めて表示値と一致させる)。
 *
 * CSV(カンマ区切り)ではなくTSV(タブ区切り)にしているのは、「共通分岐」列
 * (r.pathName)がユーザーが自由入力した候補名(cand.name)を含み、その中に
 * カンマが使われる可能性があるため。CSVのままだと表計算ソフトに貼り付けた際に
 * 列がズレて見えることがあるが、タブ区切りなら貼り付け先で1セル=1フィールドとして
 * 素直に認識される。
 *
 * ゲーム内で個々の反例を再現・検証する際に、Excel等へ貼り付けて整理できるようにする。
 */
function copyResultsAsTsv() {
  const headerRow = RESULT_COLUMNS.map((c) => escapeTsvField(c.l)).join("\t");
  const dataRows = AppState.results.map(resultRowToTsv);
  const tsv = [headerRow, ...dataRows].join("\r\n");

  navigator.clipboard.writeText(tsv).then(
    () => {
      alert(
        `結果 ${AppState.results.length.toLocaleString()} 件をTSVとしてクリップボードにコピーしました。`,
      );
    },
    () => {
      alert(
        "クリップボードへのコピーに失敗しました。ブラウザの権限設定をご確認ください。",
      );
    },
  );
}

// === 8. 構成の入出力 ===
//
// 「構成」とは、探索条件を丸ごと再現するのに必要な入力状態(基本攻撃力セクションの
// 各欄・改修計算関数の選択)とパイプライン(AppState.items)のことである。
// 画面上部の欄がそのまま貼り付け口で、貼り付けて確定した時点で読み込みが走る。

/** 構成JSONの形式バージョン。読み込み時に一致を確認する。 */
const CONFIG_VERSION = 1;

/**
 * 現在の入力状態とパイプラインを、書き出し用のプレーンオブジェクトにまとめる。
 *
 * 入力欄の値は評価後の数値ではなく入力された文字列のまま持つ(改修効果欄など)。
 * 数式で書かれた値を数値に潰すと、読み込んだ側で「何を足した構成なのか」が
 * 失われるため。
 *
 * @returns {object} 構成オブジェクト。
 */
function buildConfig() {
  const value = (id) => document.getElementById(id).value;
  return {
    version: CONFIG_VERSION,
    inputs: {
      base: value("baseVal"),
      fp: value("fpVal"),
      tp: value("tpVal"),
      fixedStar: value("fixedStar"),
      rangeN: value("rangeN"),
      slotS: value("slotS"),
      displayDecimals: value("displayDecimals"),
      formulaIds: Array.from(
        document.querySelectorAll(".formula-cb:checked"),
      ).map((cb) => cb.value),
    },
    items: AppState.items,
  };
}

/**
 * 現在の構成をJSONとしてクリップボードにコピーする。
 */
function copyConfigAsJson() {
  const json = JSON.stringify(buildConfig(), null, 2);
  navigator.clipboard.writeText(json).then(
    () => alert("構成をJSONとしてクリップボードにコピーしました。"),
    () =>
      alert(
        "クリップボードへのコピーに失敗しました。ブラウザの権限設定をご確認ください。",
      ),
  );
}

/**
 * 読み込んだ構成オブジェクトを検証し、そのまま使える形に整えて返す。
 *
 * 検証で弾くのは「読み込んだ結果アプリが壊れる」ものに限る。未知の補正種別や
 * 数値でないパラメータをそのまま state に入れると、探索結果が黙ってNaNになったり
 * 描画が落ちたりして、原因が構成の側にあることが分からなくなるため。
 *
 * idは読み込み時に必ず振り直す。書き出し元と読み込み先で衝突しうるうえ、
 * idはその場限りの識別子であって構成の一部ではないため。
 *
 * @param {*} config - JSON.parse() の結果。
 * @returns {{ ok: true, items: object[] } | { ok: false, error: string }}
 */
function validateConfig(config) {
  if (!config || typeof config !== "object") {
    return { ok: false, error: "JSONの形式が構成として読めません。" };
  }
  if (config.version !== CONFIG_VERSION) {
    return {
      ok: false,
      error: `対応していない構成バージョンです (version: ${config.version})。`,
    };
  }
  if (!Array.isArray(config.items)) {
    return { ok: false, error: "items がありません。" };
  }

  const isFiniteNumber = (v) => v === undefined || Number.isFinite(v);
  const checkParams = (obj, where) => {
    if (!NODE_TYPES_UI[obj.type]) {
      return `${where}: 未知の補正種別 "${obj.type}" です。`;
    }
    for (const key of ["a", "b", "c", "cap"]) {
      if (!isFiniteNumber(obj[key])) {
        return `${where}: パラメータ ${key} が数値ではありません。`;
      }
    }
    return null;
  };

  const items = [];
  for (let i = 0; i < config.items.length; i++) {
    const item = config.items[i];
    const where = `items[${i}]`;
    if (!item || typeof item !== "object") {
      return { ok: false, error: `${where}: 要素が読めません。` };
    }

    if (item.kind === "node") {
      if (item.col !== "a" && item.col !== "b") {
        return { ok: false, error: `${where}: col は "a" か "b" が必要です。` };
      }
      const err = checkParams(item, where);
      if (err) return { ok: false, error: err };
      items.push({ ...item, id: generateNodeId() });
      continue;
    }

    if (item.kind === "common") {
      if (!Array.isArray(item.candidates)) {
        return { ok: false, error: `${where}: candidates がありません。` };
      }
      for (let j = 0; j < item.candidates.length; j++) {
        const err = checkParams(
          item.candidates[j],
          `${where}.candidates[${j}]`,
        );
        if (err) return { ok: false, error: err };
      }
      items.push({
        ...item,
        id: "c_" + Date.now() + "_" + i,
        candidates: item.candidates.map((c) => ({ ...c })),
      });
      continue;
    }

    return {
      ok: false,
      error: `${where}: 未知の種類 "${item.kind}" です (node か common)。`,
    };
  }

  return { ok: true, items: items };
}

/**
 * 検証済みの構成を画面へ反映する。入力欄は config.inputs にある項目だけを上書きし、
 * 無い項目は現在の値を保つ。
 *
 * @param {object} config - 読み込んだ構成。
 * @param {object[]} items - validateConfig() が整えた items。
 */
function applyConfig(config, items) {
  pushHistory();
  const previousItems = AppState.items;
  AppState.items = items;

  // 読み込んだことは文言ではなく、実際に書き換わった要素を一瞬強調して伝える。
  // どの欄が変わったのかがその場で分かり、読み終えたあとに文言が残らない。
  const changed = [];

  const inputs = config.inputs || {};
  const setValue = (id, v) => {
    if (v === undefined || v === null) return;
    const el = document.getElementById(id);
    if (String(el.value) !== String(v)) changed.push(el);
    el.value = v;
  };
  setValue("baseVal", inputs.base);
  setValue("fpVal", inputs.fp);
  setValue("tpVal", inputs.tp);
  setValue("fixedStar", inputs.fixedStar);
  setValue("rangeN", inputs.rangeN);
  setValue("slotS", inputs.slotS);
  setValue("displayDecimals", inputs.displayDecimals);

  renderFormulas();
  if (Array.isArray(inputs.formulaIds)) {
    let formulasChanged = false;
    document.querySelectorAll(".formula-cb").forEach((cb) => {
      const next = inputs.formulaIds.includes(cb.value);
      if (cb.checked !== next) formulasChanged = true;
      cb.checked = next;
    });
    if (formulasChanged)
      changed.push(document.getElementById("formulaCheckboxes"));
  }

  validateExprField(document.getElementById("fixedStar"));
  renderPipeline();
  updateEstimates();

  // 補正ステップのカード・共通行は自前の背景色を持つので、まとめ役の
  // #pipelineContainer に色を敷いても子要素の背景に隠れて見えない。
  // 要素そのもの(data-id を持つカード)を、中身が変わったものだけ強調する。
  const changedIds = new Set(changedItemIds(previousItems, items));
  document.querySelectorAll("#pipelineContainer [data-id]").forEach((card) => {
    if (changedIds.has(card.getAttribute("data-id"))) changed.push(card);
  });

  for (const el of changed) flashElement(el, ["flash-applied"], [], 600);
}

/**
 * 読み込みの前後でパイプラインを突き合わせ、中身が変わった要素のidを返す。
 *
 * 強調は「何が書き換わったか」を伝えるためのものなので、読み込んだ構成が今の構成と
 * 同じなら光らせない。idは読み込み時に必ず振り直される(validateConfig()参照)ため、
 * id以外の中身を並び順どおりに突き合わせる。要素数が変わった場合は並びごと
 * 別物になっているとみなし、全てを変更扱いにする。
 *
 * @param {object[]} previousItems - 読み込み前の AppState.items。
 * @param {object[]} nextItems - 読み込み後の AppState.items。
 * @returns {string[]} 中身が変わった要素のid(読み込み後のもの)。
 */
function changedItemIds(previousItems, nextItems) {
  // idを除いたうえでキーの順序に依存しない形へ正規化する。同じ内容でも、書き出し
  // 元と手元とでプロパティの付いた順番(例: 数式を入力した欄だけ後から aExpr が
  // 付く)が違うことがあり、素の JSON.stringify では別物と判定されてしまうため。
  const normalize = (v) => {
    if (Array.isArray(v)) return v.map(normalize);
    if (v && typeof v === "object") {
      return Object.keys(v)
        .filter((k) => k !== "id")
        .sort()
        .reduce((acc, k) => {
          acc[k] = normalize(v[k]);
          return acc;
        }, {});
    }
    return v;
  };
  const content = (item) => JSON.stringify(normalize(item));

  if (previousItems.length !== nextItems.length) {
    return nextItems.map((it) => it.id);
  }
  return nextItems
    .filter((it, i) => content(it) !== content(previousItems[i]))
    .map((it) => it.id);
}

/**
 * 読み込み欄(#importText)のJSONを構成として読み込む。欄の onchange から呼ばれる
 * ため、貼り付けて確定した時点で読み込みが走る(専用の実行ボタンは置かない)。
 *
 * 検証に通らなかった場合は何も変更せず、理由を欄の横に出す。部分的に適用すると
 * 「読み込んだつもりの構成」と画面の状態が食い違ったまま探索できてしまうため。
 * 読み込みは pushHistory() を経るので Ctrl+Z で元の構成へ戻せる。
 *
 * 読み込みに成功したら欄を空に戻す。欄は貼り付け口であって現在の構成の表示では
 * なく、読み込み後も残っていると、その後の編集と食い違った古いJSONが画面に
 * 居座ることになるため。成功したことは文言ではなく、書き換わった要素の強調で
 * 伝える(applyConfig()参照)。
 */
function importConfigFromText() {
  const status = document.getElementById("importStatus");
  const input = document.getElementById("importText");
  const text = input.value.trim();
  if (text === "") {
    status.textContent = "";
    return;
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    status.textContent = "JSONとして読めません: " + e.message;
    return;
  }

  const result = validateConfig(parsed);
  if (!result.ok) {
    status.textContent = result.error;
    return;
  }

  applyConfig(parsed, result.items);
  input.value = "";
  status.textContent = "";
}
