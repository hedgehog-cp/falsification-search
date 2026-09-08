/**
 * 反証可能火力探索 — 探索条件(入力状態とパイプライン)のJSON書き出しと読み込み。
 */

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
