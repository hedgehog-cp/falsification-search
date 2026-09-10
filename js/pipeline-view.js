/**
 * 反証可能火力探索 — パイプライン(AppState.items)のDOMへの描画と、ドラッグ&ドロップによる並び替え。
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

/** 共通行に挟まれた node の並びが、そのまま見た目のグループ(2カラム)になる。 */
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

  // 共通補正の追加・削除・改名はそのままグループ化の軸の選択肢になる。
  renderAxisOptions();
}

/**
 * AppState.items を書き換えたあとはこれを呼ぶ。パイプラインの図も概算パターン数も
 * items から導かれるので、片方だけ描き直すと画面の中で食い違う。
 */
function refreshPipeline() {
  renderPipeline();
  updateEstimates();
}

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
 * 名称入力欄は可変幅(flex-1)にする。固定幅にすると種別セレクトやパラメータと幅を
 * 奪い合い、ウィンドウ幅1400px未満では横スクロールが常態化して削除ボタンが見切れる。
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

//
// 【重要な仕様】個別ノードはA列/B列の間を移動できない(列を越えた移動は禁止)。
// 個別ノードは常に「自分がもともと属している列の中」でのみ並び替えができる。
//
// 挿入ラインインジケーター(#dropIndicatorLine)は、ドロップ先要素自体の
// border を書き換えるのではなく、position:fixed の専用要素を都度
// リサイズ・再配置して重ねる方式にしている
// (border を付け替えると要素のボックスサイズが変わってガタつくため)。

function showIndicatorLine(top, left, width) {
  const line = document.getElementById("dropIndicatorLine");
  if (!line) return;
  line.style.top = `${top}px`;
  line.style.left = `${left}px`;
  line.style.width = `${width}px`;
  line.style.display = "block";
}

function clearIndicators() {
  const line = document.getElementById("dropIndicatorLine");
  if (line) line.style.display = "none";
}

function onDragStart(e, id) {
  e.stopPropagation();
  AppState.draggedId = id;
  e.dataTransfer.effectAllowed = "move";
}

/**
 * 列を越えた移動は禁止なので、その場合は preventDefault() を呼ばない。ブラウザ標準の
 * 「ドロップできない」表示に任せ、dropイベント自体を起こさせない。
 *
 * @param {DragEvent} e
 * @param {string} targetId - ホバーしている要素のid。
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

/** 位置の交換ではなく、取り除いて割り込ませる。 */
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

  refreshPipeline();
}

/** ドロップを許可するために preventDefault() だけ行う。 */
function onContainerDragOver(e) {
  if (!AppState.draggedId) return;
  e.preventDefault();
}

/** 列を越えた移動は禁止のため col は変えない。並び替え自体は onElementDrop が行う。 */
function onContainerDrop(e, _targetCol) {
  if (!AppState.draggedId) return;
  e.preventDefault();
  e.stopPropagation();
  clearIndicators();

  AppState.draggedId = null;
  refreshPipeline();
}
