/**
 * 反証可能火力探索 — 補正ステップの種別ごとのUI(選択肢のラベル・既定パラメータ・パラメータ入力欄)。
 * 計算ロジックは js/search-core.js の NODE_TYPES にあり、種別キーを対応させてある。
 */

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
