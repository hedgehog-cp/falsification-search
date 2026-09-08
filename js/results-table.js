/**
 * 反証可能火力探索 — 探索結果テーブルの描画・ソート・行選択・TSV出力。
 */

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
