/**
 * 反証可能火力探索 — 探索結果テーブルの描画・ソート・行選択・TSV出力。
 */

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
 * ピボット表示の行キー側の列。これに続けて軸候補の列が並ぶ(currentColumns()参照)。
 *
 * 明細表示の「共通分岐」は全ての共通行の候補名だが、ピボット表示では軸の共通行が
 * 列へ出るため、行キーに残るのは軸以外の分岐(restPathName)になる。
 */
const PIVOT_KEY_COLUMNS_SOURCE = [
  ["dispX", "13ch"],
  ["starLabel", "22ch"],
  ["starSum", "12ch"],
  ["x", "12ch"],
];

/**
 * 軸の候補1つにつき並べる列。明細表示で1行に出ている値をそのまま横に展開したもので、
 * 候補ごとにこの5列が繰り返される。
 *
 * 列を分けているのは、候補ごとの A(x) や切り捨て量を1つのセルに詰め込まず、
 * それぞれ独立にソートでき、TSVでもそのまま列として取り出せるようにするため。
 */
const PIVOT_CELL_FIELDS = [
  {
    key: "diff",
    suffix: "A-B",
    width: "13ch",
    cls: "font-mono font-bold whitespace-nowrap",
    tone: (cell) =>
      isMatchingCell(cell) ? "text-gray-400 font-normal" : diffTone(cell.diff),
    value: (cell) =>
      isMatchingCell(cell) ? "一致" : signedDecimals(cell.diff),
  },
  {
    key: "resA",
    suffix: "A(x)",
    width: "12ch",
    cls: "font-mono text-blue-900 bg-blue-50/50 whitespace-nowrap",
    value: (cell) => decimals(cell.resA),
  },
  {
    key: "resB",
    suffix: "B(x)",
    width: "12ch",
    cls: "font-mono text-red-900 bg-red-50/50 whitespace-nowrap",
    value: (cell) => decimals(cell.resB),
  },
  {
    key: "floorFracA",
    suffix: "Aの切り捨て量",
    width: "15ch",
    cls: "font-mono text-gray-600 whitespace-nowrap",
    value: (cell) => formatFloorFrac(cell.floorFracA),
  },
  {
    key: "floorFracB",
    suffix: "Bの切り捨て量",
    width: "15ch",
    cls: "font-mono text-gray-600 whitespace-nowrap",
    value: (cell) => formatFloorFrac(cell.floorFracB),
  },
];

const isMatchingCell = (cell) => Math.abs(cell.diff) <= DIFF_EPSILON;

/** 値が無いこと(null)と、切り捨て量がちょうど0であることを読み分けられるようにする。 */
function formatFloorFrac(frac) {
  return frac === null || frac === undefined
    ? "-"
    : frac.toFixed(AppState.displayDecimals);
}

const decimals = (value) => value.toFixed(AppState.displayDecimals);

/** 差は正のときだけ符号を付ける(負は数値そのものが符号を持つ)。 */
const signedDecimals = (diff) => (diff > 0 ? "+" : "") + decimals(diff);

const diffTone = (diff) =>
  diff > 0 ? "text-red-700 bg-red-50" : "text-blue-700 bg-blue-50";

/**
 * 見出し・列幅・セルの体裁・値の書式・TSV出力の全てがここから導かれる。列を足すとき
 * にも触るのはこの配列だけで、描画とTSVが食い違う余地を残さない。
 *
 * text: 表計算に貼ったとき数式と解釈されうる文字列の列(TSV出力で無害化する)。
 * 数値列は負値を数値のまま残さなければならないので、対象から外している。
 *
 * @type {Array<{ k: string, l: string, width: string, cls: string,
 *   text?: boolean, tone?: (row: object) => string, value: (row: object) => string }>}
 */
const RESULT_COLUMNS = [
  {
    k: "dispX",
    l: "表示火力+表示雷装+探索変数",
    width: "7%",
    cls: "font-mono whitespace-nowrap",
    value: (r) => String(r.dispX),
  },
  {
    k: "starLabel",
    l: "改修効果式",
    width: "14%",
    cls: "text-gray-600 break-words",
    text: true,
    value: (r) => r.starLabel,
  },
  {
    k: "starSum",
    l: "改修効果値",
    width: "10%",
    cls: "font-mono whitespace-nowrap",
    value: (r) => decimals(r.starSum),
  },
  {
    k: "x",
    l: "x",
    width: "7%",
    cls: "font-mono whitespace-nowrap",
    value: (r) => decimals(r.x),
  },
  {
    k: "pathName",
    l: "共通分岐",
    width: "11%",
    cls: "break-words",
    text: true,
    value: (r) => r.pathName,
  },
  {
    k: "resA",
    l: "A(x)",
    width: "12%",
    cls: "font-mono font-bold text-blue-900 bg-blue-50/50 whitespace-nowrap",
    value: (r) => decimals(r.resA),
  },
  {
    k: "resB",
    l: "B(x)",
    width: "12%",
    cls: "font-mono font-bold text-red-900 bg-red-50/50 whitespace-nowrap",
    value: (r) => decimals(r.resB),
  },
  {
    k: "diff",
    l: "A(x)-B(x)",
    width: "13%",
    cls: "font-mono font-bold whitespace-nowrap",
    tone: (r) => diffTone(r.diff),
    value: (r) => signedDecimals(r.diff),
  },
  {
    k: "floorFracA",
    l: "Aの切り捨て量",
    width: "7%",
    cls: "font-mono text-gray-600 whitespace-nowrap",
    value: (r) => formatFloorFrac(r.floorFracA),
  },
  {
    k: "floorFracB",
    l: "Bの切り捨て量",
    width: "7%",
    cls: "font-mono text-gray-600 whitespace-nowrap",
    value: (r) => formatFloorFrac(r.floorFracB),
  },
];

/**
 * 呼ぶのは結果が確定した時とソート条件が変わった時だけ。renderTable() から呼ぶと
 * ページ送りのたびに全件を並べ替えることになる。
 */
function sortResults() {
  AppState.results.sort((a, b) => {
    for (const { col, asc } of AppState.sort) {
      const va = resultSortValue(a, col);
      const vb = resultSortValue(b, col);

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

function pivotKeyColumns() {
  const byKey = Object.fromEntries(RESULT_COLUMNS.map((c) => [c.k, c]));
  return [
    ...PIVOT_KEY_COLUMNS_SOURCE.map(([k, width]) => ({ ...byKey[k], width })),
    {
      k: "restPathName",
      l: "共通分岐",
      width: "14ch",
      cls: "break-words",
      text: true,
      value: (r) => r.restPathName,
    },
  ];
}

/**
 * 軸に選んだ共通行の候補1つぶんの列。行の cells 配列の同じ位置を指す。
 *
 * 反例でないセルは差の数値ではなく「一致」と出す。0.00000 と並べると
 * 「わずかに違うが0に丸まった」のか「一致」なのかを読み分けられないため。
 */
function pivotCellColumns(index, name) {
  const cellOf = (r) => (r.cells ? r.cells[index] : null);
  return PIVOT_CELL_FIELDS.map((field) => ({
    k: `cell:${index}:${field.key}`,
    l: `${name} ${field.suffix}`,
    width: field.width,
    cls: field.cls,
    tone: (r) => {
      const cell = cellOf(r);
      if (!cell) return "text-gray-400";
      return field.tone ? field.tone(cell) : "";
    },
    value: (r) => {
      const cell = cellOf(r);
      return cell ? field.value(cell) : "-";
    },
  }));
}

/**
 * いま描画すべき列定義。見出し・列幅・セル・TSVのすべてがこれを見る。
 *
 * AppState.pivotColumns は探索を実行した時点の軸の候補名で、明細表示なら null。
 * 軸の選択を変えても結果の形は変わらない(次の探索から反映される)。
 */
function currentColumns() {
  const names = AppState.pivotColumns;
  if (!names) return RESULT_COLUMNS;
  return [
    ...pivotKeyColumns(),
    ...names.flatMap((name, i) => pivotCellColumns(i, name)),
  ];
}

/** 軸候補の列("cell:<添字>:<項目>")は行の cells を、それ以外は同名のプロパティを比べる。 */
function resultSortValue(row, columnKey) {
  if (!columnKey.startsWith("cell:")) return row[columnKey];
  const [, index, field] = columnKey.split(":");
  const cell = row.cells ? row.cells[Number(index)] : null;
  return cell ? cell[field] : null;
}

/**
 * 列幅を明示するのは table-layout:fixed のため(index.html参照)。列定義から
 * 引くので、列を足しても幅の指定を別途直す必要がない。
 *
 * ピボット表示は候補の数だけ列が増えて画面幅に収まらなくなるため、列幅を詰めて
 * 潰すのではなく、表を広げて外側の枠で横スクロールさせる(明細表示は従来どおり
 * 画面幅いっぱい)。
 *
 * 表の幅は max-content ではなく列幅の合計を明示する。内容から決めさせると、
 * ソートやページ送りで表示中の行が入れ替わるたびに幅が計算し直され、列がずれる。
 */
function renderColgroup(columns = currentColumns()) {
  document.getElementById("resultColgroup").innerHTML = columns
    .map((c) => `<col style="width: ${c.width}">`)
    .join("");

  const table = document.getElementById("resultTable");
  if (!table) return;
  if (!AppState.pivotColumns) {
    table.style.width = "";
    table.style.minWidth = "";
    return;
  }
  const total = columns.reduce((n, c) => n + parseFloat(c.width), 0);
  table.style.width = `${total}ch`;
  table.style.minWidth = "100%";
}

/**
 * グループ化の軸(#axisSelect)の選択肢を、いまのパイプラインの共通行から作り直す。
 * 候補が0件の共通行は列が1本も立たないため除く。選択中の軸が消えたら明細表示へ戻す。
 */
function renderAxisOptions() {
  const select = document.getElementById("axisSelect");
  if (!select) return;

  const commons = AppState.items.filter(
    (it) => it.kind === "common" && it.candidates.length > 0,
  );
  if (!commons.some((it) => it.id === AppState.axisId)) AppState.axisId = null;

  select.innerHTML = [
    `<option value="">なし(明細表示)</option>`,
    ...commons.map(
      (it) =>
        `<option value="${escapeHtml(it.id)}"${it.id === AppState.axisId ? " selected" : ""}>${escapeHtml(it.name || "共通補正")}</option>`,
    ),
  ].join("");
}

/** 表示中の結果は作り直さない。次の探索から反映される(表示桁数と同じ扱い)。 */
function onAxisChange(value) {
  AppState.axisId = value || null;
}

/** 並べ替え済みの AppState.results から現在のページ分を切り出して描画する。 */
function renderTable() {
  const columns = currentColumns();
  renderColgroup(columns);
  document.getElementById("resultHeader").innerHTML = columns
    .map((c) => {
      const sortIdx = AppState.sort.findIndex((s) => s.col === c.k);
      const active = sortIdx !== -1;
      const arrow = active ? (AppState.sort[sortIdx].asc ? "▲" : "▼") : "";
      const priority = active && AppState.sort.length > 1 ? sortIdx + 1 : "";
      // 並べ替えの目印は、付いていない列でも同じ幅を占めておく。現れたり消えたり
      // するたびに見出しの幅が変わると、ソートのたびに列がずれて見える。
      return `
    <th class="p-2 border-r border-gray-400 cursor-pointer hover:bg-gray-300 select-none" onclick="setSort('${c.k}', event)" title="${escapeHtml(c.l)}\nクリック: この列でソート / Shift+クリック: 第2キー以降として追加">
      <div class="flex justify-between items-center gap-1">
        <span class="min-w-0">${escapeHtml(c.l)}</span>
        <span class="text-[10px] shrink-0 w-4 text-right">${priority}${arrow}</span>
      </div>
    </th>
  `;
    })
    .join("");

  const total = AppState.results.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  AppState.page = Math.min(Math.max(AppState.page, 0), totalPages - 1);

  const tbody = document.getElementById("resultBody");
  const prevBtn = document.getElementById("prevPageBtn");
  const nextBtn = document.getElementById("nextPageBtn");
  const rangeLabel = document.getElementById("paginationRange");

  if (total === 0) {
    tbody.innerHTML = `<tr><td id="noResultsMsg" colspan="${columns.length}" class="text-center p-4 text-gray-500 transition-colors duration-150">不一致はありませんでした。</td></tr>`;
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
  // セルの値は列定義の value() を通したうえで、例外なく escapeHtml() に掛ける。
  // 共通分岐は候補名(利用者の自由入力)を、改修効果式は改修効果欄に書かれた文字列を
  // そのまま含むため、「この列は安全か」を列ごとに判断しない。
  const rowsHtml = rowsToRender.map((r, offset) => {
    // 選択行の背景は、行全体(tr)ではなく各セル(td)より弱い指定になると
    // A(x)/B(x)列や差分列の列色に負けて見えなくなるため、行にクラスを付けたうえで
    // CSS側(.result-row-selected > td)でセル背景を上書きする。
    const selectedClass = AppState.selectedRows.has(r)
      ? " result-row-selected"
      : "";
    const cells = columns
      .map((c) => {
        const cls = c.cls + (c.tone ? " " + c.tone(r) : "");
        return `<td class="p-2 border-r border-gray-300 ${cls}">${escapeHtml(c.value(r))}</td>`;
      })
      .join("");
    return `<tr class="border-b border-gray-300 hover:bg-gray-50 cursor-default${selectedClass}" onclick="onResultRowClick(${startIdx + offset}, event)">${cells}</tr>`;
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

/**
 * 表計算ソフトの貼り付けが解釈する囲み規則(囲みは "、内部の " は2つ重ね)。
 *
 * guardFormula は = + - @ で始まる値をアポストロフィで文字列に固定する。表計算は
 * これらを数式として解釈し、共通分岐の候補名や負の改修効果式が貼り付け先で計算されて
 * しまうため。数値列には掛けない(負値を数値のまま残す必要がある)。
 */
function escapeTsvField(value, guardFormula) {
  let str = String(value);
  if (guardFormula && /^[=+\-@]/.test(str)) str = "'" + str;
  if (/["\t\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/** 全件コピーと選択行コピーが共有する唯一の変換元。 */
function resultRowToTsv(r, columns = currentColumns()) {
  return columns.map((c) => escapeTsvField(c.value(r), c.text)).join("\t");
}

/**
 * 見出し行は付けない。既にTSVを貼り付けた表の下へ継ぎ足す使い方を想定しているため
 * (表全体は「結果をTSVでコピー」で取る)。完了は選択件数ラベルの書き換えで伝え、
 * 連続してコピーする操作をダイアログで止めない。
 */
function copySelectedRowsAsTsv() {
  const selected = AppState.results.filter((r) => AppState.selectedRows.has(r));
  if (selected.length === 0) return;

  const columns = currentColumns();
  const tsv = selected.map((r) => resultRowToTsv(r, columns)).join("\r\n");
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
  const columns = currentColumns();
  const headerRow = columns.map((c) => escapeTsvField(c.l, true)).join("\t");
  const dataRows = AppState.results.map((r) => resultRowToTsv(r, columns));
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
