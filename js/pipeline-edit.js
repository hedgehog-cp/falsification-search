/**
 * 反証可能火力探索 — パイプラインの編集操作。いずれも AppState.items を書き換え、必要なら再描画する。
 */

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
