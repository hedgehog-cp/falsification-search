/**
 * 反証可能火力探索 — 補正ステップの種別ごとのUI(選択肢のラベル・既定パラメータ・パラメータ入力欄)。
 * 計算ロジックは js/search-core.js の NODE_TYPES にあり、種別キーを対応させてある。
 */

/**
 * 種別を1つ足すときは、ここと js/search-core.js の NODE_TYPES の両方に足す。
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
 * 評価値ではなく入力された数式の方を出す。並び替え・Undo・種別変更で欄を作り直しても
 * 書いた式のまま編集を続けられるようにするため。
 */
function paramFieldValue(node, key, fallback) {
  const expr = node[key + "Expr"];
  if (expr !== undefined && expr !== null) return escapeHtml(expr);
  return escapeHtml(node[key] !== undefined ? node[key] : fallback);
}

/**
 * 数式を書ける欄なので type="text"。増減ボタンは入力欄の中に重ねるため、
 * 位置決め用の入れ物(.stepper-wrap)で包む。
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

/** その種別が持つパラメータ名。既定値の顔ぶれがそのままパラメータの一覧になる。 */
function paramKeysOf(type) {
  const def = NODE_TYPES_UI[type];
  return def ? Object.keys(def.defaults()) : [];
}

function nodeTypeOptionsHtml(selectedType) {
  return Object.entries(NODE_TYPES_UI)
    .map(
      ([key, def]) =>
        `<option value="${key}" ${key === selectedType ? "selected" : ""}>${def.label}</option>`,
    )
    .join("");
}

function getParamsUI(node, parentId = null, candIdx = null) {
  // updateParam() の第2・第3引数。個別ノードは candIdx を null にして
  // 「共通行の候補ではない」ことを表す。
  const targetArgs =
    parentId !== null ? `'${parentId}', ${candIdx}` : `'${node.id}', null`;

  const def = NODE_TYPES_UI[node.type];
  return def ? def.paramsUI(node, targetArgs) : "";
}
