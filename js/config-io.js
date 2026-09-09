/**
 * 反証可能火力探索 — 探索条件(入力状態とパイプライン)のJSON書き出しと読み込み。
 */

const CONFIG_VERSION = 1;

/** 構成に含める入力欄。キーは構成JSON上の名前、値は要素id。 */
const CONFIG_INPUT_IDS = {
  base: "baseVal",
  fp: "fpVal",
  tp: "tpVal",
  fixedStar: "fixedStar",
  rangeN: "rangeN",
  slotS: "slotS",
  displayDecimals: "displayDecimals",
};

function checkedFormulaIds() {
  return Array.from(document.querySelectorAll(".formula-cb:checked")).map(
    (cb) => cb.value,
  );
}

/** 入力欄は評価後の数値ではなく入力された文字列のまま持つ(数式を潰さないため)。 */
function buildConfig() {
  const inputs = {};
  for (const [key, id] of Object.entries(CONFIG_INPUT_IDS)) {
    inputs[key] = document.getElementById(id).value;
  }
  inputs.formulaIds = checkedFormulaIds();
  return { version: CONFIG_VERSION, inputs: inputs, items: AppState.items };
}

/** 読み込み前の入力欄を、そのまま書き戻せる形で捕まえる(Ctrl+Zで使う)。 */
function captureInputRestore() {
  const values = Object.values(CONFIG_INPUT_IDS).map((id) => [
    id,
    document.getElementById(id).value,
  ]);
  const formulaIds = checkedFormulaIds();
  return () => {
    for (const [id, value] of values) document.getElementById(id).value = value;
    document.querySelectorAll(".formula-cb").forEach((cb) => {
      cb.checked = formulaIds.includes(cb.value);
    });
    validateExprField(document.getElementById("fixedStar"));
  };
}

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
 * 弾くのは、そのまま state に入れると探索結果が黙ってNaNになる類のものだけ。
 * idはその場限りの識別子で衝突しうるため、必ず振り直す。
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

  const checkParams = (obj, where) => {
    if (!NODE_TYPES_UI[obj.type]) {
      return `${where}: 未知の補正種別 "${obj.type}" です。`;
    }
    for (const key of paramKeysOf(obj.type)) {
      if (!Number.isFinite(obj[key])) {
        return `${where}: パラメータ ${key} がないか、数値ではありません。`;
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
      items.push({ ...item, id: generateItemId() });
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
        id: generateItemId(),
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
 * idは読み込みで振り直されるため、id以外の中身を並び順どおりに突き合わせる。
 * 要素数が変われば並びごと別物とみなす。
 *
 * @returns {string[]} 中身が変わった要素の、読み込み後のid。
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

/** 入力欄は config.inputs にある項目だけを上書きし、無い項目は今の値を保つ。 */
function applyConfig(config, items) {
  pushHistory(captureInputRestore());
  const previousItems = AppState.items;
  AppState.items = items;

  // 読み込んだことは文言ではなく、書き換わった要素の強調で伝える。
  const changed = [];

  const inputs = config.inputs || {};
  const setValue = (id, v) => {
    if (v === undefined || v === null) return;
    const el = document.getElementById(id);
    if (String(el.value) !== String(v)) changed.push(el);
    el.value = v;
  };
  for (const [key, id] of Object.entries(CONFIG_INPUT_IDS)) {
    setValue(id, inputs[key]);
  }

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
 * 検証に通らなければ何も変更しない。部分的に適用すると、読み込んだつもりの構成と
 * 画面の状態が食い違ったまま探索できてしまう。
 * 成功したら欄は空に戻す。欄は貼り付け口であって現在の構成の表示ではない。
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
