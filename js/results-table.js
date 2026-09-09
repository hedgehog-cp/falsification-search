/**
 * 反証可能火力探索 — 探索結果テーブルの描画・ソート・行選択・TSV出力。
 */

/**
 * 入力欄の値は探索実行時にだけ読み取る(executeSearch()参照)。onchangeで反映すると
 * 桁数を変えるたびに全件のテーブルHTMLを作り直すことになるため。
 *
 * @type {number}
 */
let displayDecimals = 5;

/**
 * 全件を一度に描画すると、リサイズのたびのレイアウト再計算が表示行数に比例して重く
 * なる(1000行→約65ms, 200行→約8ms。60fpsの目安は16ms)。数万件では文字列が
 * JSエンジンの上限を超えて RangeError になることもある。
 * table-layout:fixed でも行の配置計算は残り、content-visibility:auto は<tr>に効かない。
 *
 * @type {number}
 */
const PAGE_SIZE = 200;

/**
 * 画面描画とTSV出力の双方が参照する唯一の列定義。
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

/** 値が無いこと(null)と、切り捨て量がちょうど0であることを読み分けられるようにする。 */
function formatFloorFrac(frac) {
  return frac === null || frac === undefined
    ? "-"
    : frac.toFixed(displayDecimals);
}

/**
 * 呼ぶのは結果が確定した時とソート条件が変わった時だけ。renderTable() から呼ぶと
 * ページ送りのたびに全件を並べ替えることになる。
 */
function sortResults() {
  AppState.results.sort((a, b) => {
    for (const { col, asc } of AppState.sort) {
      const va = a[col];
      const vb = b[col];

      // 値を持たない行は昇順・降順とも末尾へ。null を引き算すると0として扱われ、
      // 切り捨て量がちょうど0の行と混ざる。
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

/** Shift+クリックは第2キー以降として追加する(同じdispXの中ではdiff順、など)。 */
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
  AppState.page = 0;
  sortResults();
  renderTable();
}

/** 範囲外への移動は renderTable() がクランプする。 */
function changePage(delta) {
  AppState.page += delta;
  renderTable();
}

/** 並べ替え済みの AppState.results から現在のページ分を切り出して描画する。 */
function renderTable() {
  document.getElementById("resultHeader").innerHTML = RESULT_COLUMNS.map(
    (c) => {
      const sortIdx = AppState.sort.findIndex((s) => s.col === c.k);
      const active = sortIdx !== -1;
      const arrow = active ? (AppState.sort[sortIdx].asc ? "▲" : "▼") : "";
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
 * 表計算ソフトと同じく、Ctrl/⌘でトグル、Shiftで範囲選択。
 * 範囲選択の基点だけは添字で持つ。「今並んでいる順でここからここまで」という
 * 指定であり、並べ替えれば意味が変わってよいため。
 *
 * @param {number} idx - 現在のソート順における AppState.results 内の添字。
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

function clearRowSelection() {
  if (AppState.selectedRows.size === 0) return;
  AppState.selectedRows.clear();
  AppState.selectionAnchor = null;
  renderTable();
}

function renderSelectionStatus() {
  const el = document.getElementById("selectionStatus");
  if (!el) return;
  const count = AppState.selectedRows.size;
  el.textContent =
    count === 0
      ? "行クリックで選択"
      : `${count.toLocaleString()} 件選択中 (Ctrl+Cでコピー)`;
}

/** 表計算ソフトの貼り付けが解釈する囲み規則(囲みは "、内部の " は2つ重ね)。 */
function escapeTsvField(value) {
  const str = String(value);
  if (/["\t\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/** 全件コピーと選択行コピーが共有する唯一の変換元。列の並びは RESULT_COLUMNS と揃える。 */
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
 * 見出し行は付けない。既にTSVを貼り付けた表の下へ継ぎ足す使い方を想定しているため
 * (表全体は「結果をTSVでコピー」で取る)。完了は選択件数ラベルの書き換えで伝え、
 * 連続してコピーする操作をダイアログで止めない。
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
 * カンマ区切りにしないのは、共通分岐の列がユーザーの自由入力した候補名を含み、
 * そこにカンマがあると貼り付け先で列がずれるため。
 */
function copyResultsAsTsv() {
  const headerRow = RESULT_COLUMNS.map((c) => escapeTsvField(c.l)).join("\t");
  const dataRows = AppState.results.map(resultRowToTsv);
  const tsv = [headerRow, ...dataRows].join("\r\n");

  navigator.clipboard.writeText(tsv).then(
    () => {
      // 上限で打ち切られている場合、コピーできるのは保持されている分だけ。
      const omitted = AppState.totalFound - AppState.results.length;
      alert(
        `結果 ${AppState.results.length.toLocaleString()} 件をTSVとしてクリップボードにコピーしました。` +
          (omitted > 0
            ? `\n(見つかった ${AppState.totalFound.toLocaleString()} 件のうち、保持している分のみ)`
            : ""),
      );
    },
    () => {
      alert(
        "クリップボードへのコピーに失敗しました。ブラウザの権限設定をご確認ください。",
      );
    },
  );
}
