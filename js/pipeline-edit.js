/**
 * 反証可能火力探索 — パイプラインの編集操作。いずれも AppState.items を書き換え、必要なら再描画する。
 */

function generateNodeId() {
  return "n_" + Date.now() + Math.random().toString(36).substr(2, 4);
}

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
 * A列と全く同じB列を作ってから少しずつ変えていく使い方のため、既存のB列は
 * 捨てて置き換える。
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

function removeItem(id) {
  pushHistory();
  AppState.items = AppState.items.filter((i) => i.id !== id);
  renderPipeline();
}

function updateItem(id, key, val) {
  const item = AppState.items.find((i) => i.id === id);
  if (item) {
    pushHistory();
    item[key] = val;
  }
}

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
 * 評価値(item.a)と入力された数式(item.aExpr)の両方を保持する。計算側が見るのは
 * 評価値だけで、数式は入力欄の再表示専用。こうすると計算経路に数式を持ち込まずに
 * 済み、かつ書いた式のまま編集を続けられる。
 *
 * 解釈できない入力では state を書き換えない。直前の有効な値を残すことで、打ち間違いで
 * 探索条件が黙って0に化けるのを防ぐ。赤枠が残ったまま探索しようとした場合は
 * executeSearch() が中断する。
 *
 * @param {HTMLInputElement} inputEl - 入力欄自身 (onchange の this)。
 * @param {string} id - 個別ノード自身、または共通行のid。
 * @param {?number} candIdx - 共通行の候補インデックス。個別ノードなら null。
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

/** 種別を変えたとき、前の種別で入力されていた数式が欄に残らないようにする。 */
function clearParamExprs(target) {
  delete target.aExpr;
  delete target.bExpr;
  delete target.cExpr;
  delete target.capExpr;
}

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

function addCand(parentId) {
  const item = AppState.items.find((i) => i.id === parentId);
  if (item && item.kind === "common") {
    pushHistory();
    item.candidates.push({ type: "linear", name: "新規", a: 1, b: 0 });
    renderPipeline();
  }
}

function removeCand(parentId, candIdx) {
  const item = AppState.items.find((i) => i.id === parentId);
  if (item && item.kind === "common") {
    pushHistory();
    item.candidates.splice(candIdx, 1);
    renderPipeline();
  }
}

/**
 * 構成が一致していれば、探索しても差分は絶対に見つからない。
 * 判定は種別とパラメータの直接比較だけで、式の代数的な同値性までは見ない。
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
