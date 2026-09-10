// 列定義駆動の描画・ソート・TSV(明細表示 / ピボット表示)と、軸のセレクト。
const { makeSandbox, api } = require("./harness.js");

const s = makeSandbox();
const g = api(s, [
  "AppState",
  "renderTable",
  "currentColumns",
  "resultRowToTsv",
  "sortResults",
  "renderAxisOptions",
  "onAxisChange",
  "RESULT_COLUMNS",
]);
const els = s.dom.elements;
const A = g.AppState;
let fail = 0;
const check = (c, m) => {
  if (!c) {
    console.log("FAIL:", m);
    fail++;
  }
};

const cellOf = (d) => ({
  resA: 93,
  resB: 93 - d,
  diff: d,
  floorFracA: 0.4,
  floorFracB: 0.9,
});
const row = (dispX, diffs) => ({
  dispX,
  starLabel: "1*sqrt(1)",
  starSum: 1,
  x: dispX + 10,
  restPathName: "-",
  cells: diffs.map(cellOf),
});

// --- 明細表示 ---
A.pivotColumns = null;
A.results = [
  {
    dispX: 53,
    starLabel: "1*sqrt(1)",
    starSum: 1,
    x: 63.6,
    pathName: "反航戦",
    resA: 93,
    resB: 92,
    diff: 1,
    floorFracA: 0.4,
    floorFracB: 0.9,
  },
];
A.sort = [{ col: "dispX", asc: true }];
A.page = 0;
A.selectedRows.clear();
check(
  g.currentColumns() === g.RESULT_COLUMNS,
  "明細表示では列定義をそのまま使う",
);
g.renderTable();
check(
  els.resultColgroup.innerHTML.split("<col").length - 1 === 10,
  "colgroupが10列",
);
check(els.resultBody.innerHTML.includes(">93.00000<"), "A(x)が描画される");
check(els.resultBody.innerHTML.includes(">+1.00000<"), "差分に符号が付く");
check(
  g.resultRowToTsv(A.results[0]).split("\t").length === 10,
  "明細TSVは10列",
);

// --- ピボット表示 ---
A.pivotColumns = ["同航戦", "反航戦", "T字有利", "T字不利"];
const cell = (d) => ({
  resA: 93,
  resB: 93 - d,
  diff: d,
  floorFracA: 0.4,
  floorFracB: 0.9,
});
A.results = [
  {
    dispX: 53,
    starLabel: "1*sqrt(1)",
    starSum: 1,
    x: 63.6,
    restPathName: "-",
    cells: [cell(0), cell(1), cell(0), cell(0)],
  },
  {
    dispX: 54,
    starLabel: "1*sqrt(1)",
    starSum: 1,
    x: 64.8,
    restPathName: "-",
    cells: [cell(1), cell(-1), cell(0), cell(0)],
  },
];
const cols = g.currentColumns();
const keyCount = 5;
const fieldCount = 5;
check(
  cols.length === keyCount + 4 * fieldCount,
  "行キー5列+候補4×5列: " + cols.length,
);
check(
  cols
    .slice(keyCount, keyCount + fieldCount)
    .map((c) => c.l)
    .join(" | ") ===
    "同航戦 A-B | 同航戦 A(x) | 同航戦 B(x) | 同航戦 Aの切り捨て量 | 同航戦 Bの切り捨て量",
  "候補ごとに5列が並ぶ: " +
    cols
      .slice(keyCount, keyCount + fieldCount)
      .map((c) => c.l)
      .join(" | "),
);
check(
  cols.slice(keyCount).every((c) => /^cell:\d+:\w+$/.test(c.k)),
  "候補列のキーは cell:<添字>:<項目>",
);
check(
  cols.every((c) => c.width.endsWith("ch")),
  "ピボットの列幅は文字数で指定する",
);
check(cols[0].l === g.RESULT_COLUMNS[0].l, "行キー列の見出しは明細表示と共通");

const at = (candidate, field) =>
  cols[keyCount + candidate * fieldCount + PIVOT_FIELDS.indexOf(field)];
const PIVOT_FIELDS = ["diff", "resA", "resB", "floorFracA", "floorFracB"];

check(at(0, "diff").value(A.results[0]) === "一致", "差が閾値以下なら「一致」");
check(
  at(1, "diff").value(A.results[0]) === "+1.00000",
  "反例セルは符号付きの差",
);
check(at(1, "diff").value(A.results[1]) === "-1.00000", "負の差");
check(at(1, "diff").tone(A.results[1]).includes("blue"), "負は青");
check(at(0, "diff").tone(A.results[1]).includes("red"), "正は赤");
check(at(0, "diff").tone(A.results[0]).includes("gray"), "一致は灰色");
check(
  at(1, "resA").value(A.results[0]) === "93.00000",
  "A(x) が独立した列に出る",
);
check(
  at(1, "resB").value(A.results[0]) === "92.00000",
  "B(x) が独立した列に出る",
);
check(
  at(1, "floorFracA").value(A.results[0]) === "0.40000",
  "切り捨て量も列になる",
);
check(
  at(0, "resA").value(A.results[0]) === "93.00000",
  "一致した候補の値も出る",
);
check(
  at(0, "diff").value({}) === "-" && at(0, "resA").value({}) === "-",
  "セルが無い行は「-」",
);
check(cols[4].value(A.results[0]) === "-", "共通分岐は restPathName を出す");

g.renderTable();
check(
  els.resultColgroup.innerHTML.split("<col").length - 1 === cols.length,
  "colgroupが列数ぶん",
);
const totalWidth = cols.reduce((n, c) => n + parseFloat(c.width), 0);
check(
  els.resultTable.style.width === `${totalWidth}ch`,
  `表の幅は列幅の合計を明示する: ${els.resultTable.style.width}`,
);
check(
  els.resultTable.style.minWidth === "100%",
  "画面が広ければ画面幅まで伸ばす",
);
check(
  els.resultHeader.innerHTML.includes("setSort('cell:1:resA'"),
  "候補の各列からソートできる",
);
check(els.resultBody.innerHTML.includes("一致"), "本体に「一致」が出る");
check(!els.resultBody.innerHTML.includes("▸"), "展開トグルは無い");
check(
  (els.resultBody.innerHTML.match(/<td /g) || []).length === 2 * cols.length,
  "2行 × 列数",
);

// 候補列でのソート(cell:1 = 反航戦)
A.sort = [{ col: "cell:1:diff", asc: true }];
g.sortResults();
check(A.results[0].cells[1].diff === -1, "候補の差で昇順ソート");
A.sort = [{ col: "cell:1:diff", asc: false }];
g.sortResults();
check(A.results[0].cells[1].diff === 1, "候補の差で降順ソート");
A.sort = [{ col: "cell:1:resB", asc: true }];
g.sortResults();
check(
  A.results[0].cells[1].resB === 92,
  "候補の B(x) でもソートできる: " + A.results[0].cells[1].resB,
);

// TSV はピボットの列構成に追随する
const tsv = g.resultRowToTsv(A.results[0]).split("\t");
check(tsv.length === cols.length, "TSVの列数が列定義と一致: " + tsv.length);
check(tsv.slice(5).includes("一致"), "TSVにも「一致」が入る");
check(
  [0, 1, 2, 3].every((i) => tsv[keyCount + i * fieldCount + 1] === "93.00000"),
  "TSVにも A(x) が候補ごとに入る",
);
check(
  tsv[keyCount + 1 * fieldCount + 2] === "92.00000",
  "反例になった候補の B(x) も列として取り出せる",
);

// 見出し・値のエスケープ
A.pivotColumns = ["<img src=x>"];
A.results = [
  {
    dispX: 1,
    starLabel: "0",
    starSum: 0,
    x: 1,
    restPathName: "=1+1",
    cells: [cell(1)],
  },
];
A.sort = [{ col: "dispX", asc: true }];
g.renderTable();
check(
  !els.resultHeader.innerHTML.includes("<img"),
  "候補名の見出しがエスケープされる",
);
check(
  els.resultHeader.innerHTML.includes("&lt;img"),
  "エスケープされた形で出る",
);
check(
  !els.resultBody.innerHTML.includes("<img"),
  "行キーの値もエスケープされる",
);
check(
  g.resultRowToTsv(A.results[0]).split("\t")[4] === "'=1+1",
  "TSVでは数式化を防ぐ",
);

// --- 軸のセレクト ---
A.items = [
  {
    id: "c1",
    kind: "common",
    name: "交戦形態",
    candidates: [{ type: "linear", name: "同航戦", a: 1, b: 0 }],
  },
  { id: "c2", kind: "common", name: "空の共通補正", candidates: [] },
  { id: "n1", kind: "node", col: "a", type: "floor" },
];
A.axisId = "c2";
g.renderAxisOptions();
check(A.axisId === null, "候補0件の共通補正を選んでいたら軸を解除する");
check(
  els.axisSelect.innerHTML.includes('value="c1"'),
  "候補のある共通補正が選択肢に出る",
);
check(
  !els.axisSelect.innerHTML.includes('value="c2"'),
  "候補0件の共通補正は出ない",
);
check(!els.axisSelect.innerHTML.includes('value="n1"'), "個別の補正は出ない");
g.onAxisChange("c1");
check(A.axisId === "c1", "セレクトの選択が axisId に入る");
check(
  A.pivotColumns !== null,
  "軸を変えただけでは表示中の結果の列構成は変わらない",
);
g.onAxisChange("");
check(A.axisId === null, "「なし」で明細表示へ戻る");
A.axisId = "c1";
g.renderAxisOptions();
check(
  els.axisSelect.innerHTML.includes('value="c1" selected'),
  "選択中の軸が保たれる",
);

// --- ソートで列の幅が動かない ---
{
  A.pivotColumns = ["同航戦", "反航戦"];
  A.results = [row(53, [0, 1]), row(54, [1, -1])];
  A.sort = [{ col: "dispX", asc: true }];
  A.page = 0;
  g.renderTable();
  const before = {
    table: els.resultTable.style.width,
    cols: els.resultColgroup.innerHTML,
    marks: (els.resultHeader.innerHTML.match(/w-4 text-right/g) || []).length,
  };

  A.sort = [
    { col: "cell:1:floorFracB", asc: false },
    { col: "dispX", asc: true },
  ];
  g.sortResults();
  g.renderTable();
  check(
    els.resultTable.style.width === before.table,
    "ソートしても表の幅が変わらない",
  );
  check(
    els.resultColgroup.innerHTML === before.cols,
    "ソートしても列幅が変わらない",
  );
  check(
    (els.resultHeader.innerHTML.match(/w-4 text-right/g) || []).length ===
      before.marks,
    "並べ替えの目印は全ての列で同じ幅を占める",
  );
  check(els.resultHeader.innerHTML.includes("2▲"), "第2キーには順位が付く");

  A.page = 0;
  const firstPage = els.resultColgroup.innerHTML;
  A.results = [row(99, [1, 1])];
  g.renderTable();
  check(
    els.resultColgroup.innerHTML === firstPage,
    "表示中の行が変わっても列幅は同じ",
  );
}

console.log(fail === 0 ? "ALL PASS" : `${fail} FAILURES`);
process.exit(fail ? 1 : 0);
