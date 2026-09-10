// 列定義を唯一の出どころにしたことの確認(描画・列幅・TSVが同じ定義から導かれる)。
const { makeSandbox, api } = require("./harness.js");
const s = makeSandbox();
const g = api(s, [
  "RESULT_COLUMNS",
  "renderTable",
  "renderColgroup",
  "resultRowToTsv",
  "copyResultsAsTsv",
  "escapeTsvField",
  "AppState",
  "sortResults",
]);
let fail = 0;
const check = (c, m) => {
  if (!c) {
    console.log("FAIL:", m);
    fail++;
  }
};

const row = (o = {}) => ({
  dispX: 70,
  starLabel: "1*sqrt(3)",
  starSum: 1.7320508,
  x: 71.73,
  pathName: "同航戦",
  resA: 86,
  resB: 85,
  diff: 1,
  floorFracA: 0.5,
  floorFracB: 0.25,
  ...o,
});

// --- 列定義の完全性 ---
for (const c of g.RESULT_COLUMNS) {
  check(
    typeof c.k === "string" && typeof c.l === "string",
    "k と l がある: " + c.k,
  );
  check(/^\d+(\.\d+)?%$/.test(c.width), `${c.k}: 列幅がある (${c.width})`);
  check(typeof c.value === "function", `${c.k}: value() がある`);
  check(typeof c.value(row()) === "string", `${c.k}: value() は文字列を返す`);
}
check(
  g.RESULT_COLUMNS.reduce((n, c) => n + parseFloat(c.width), 0) === 100,
  "列幅の合計が100%",
);

// --- colgroup が列定義から書き出される ---
g.renderColgroup();
const cols = s.dom.elements.resultColgroup.innerHTML.match(/<col /g) || [];
check(
  cols.length === g.RESULT_COLUMNS.length,
  `colgroup の列数が一致: ${cols.length}`,
);
check(
  s.dom.elements.resultColgroup.innerHTML.includes(
    `width: ${g.RESULT_COLUMNS[1].width}`,
  ),
  "幅も定義どおり",
);

// --- 描画: 全セルがエスケープを通る ---
{
  g.AppState.results = [
    row({ pathName: "<img src=x onerror=alert(1)>", starLabel: '"><b>x</b>' }),
  ];
  g.AppState.selectedRows = new Set();
  g.AppState.page = 0;
  g.renderTable();
  const html = s.dom.elements.resultBody.innerHTML;
  check(!html.includes("<img"), "共通分岐のタグが素通りしない");
  check(!html.includes("<b>"), "改修効果式のタグが素通りしない");
  check(html.includes("&lt;img"), "エスケープされて出ている");
  check(
    html.includes("&quot;&gt;&lt;b&gt;"),
    "引用符も含めてエスケープ: " +
      html.slice(html.indexOf("&quot;"), html.indexOf("&quot;") + 30),
  );
  check(
    (html.match(/<td /g) || []).length === g.RESULT_COLUMNS.length,
    "セル数が列数と一致",
  );
}
{
  g.AppState.results = [row({ diff: 1 }), row({ diff: -1 })];
  g.renderTable();
  const html = s.dom.elements.resultBody.innerHTML;
  check(
    html.includes("text-red-700") && html.includes("text-blue-700"),
    "差分の符号で色が変わる",
  );
  check(
    html.includes(">+1.00000<") && html.includes(">-1.00000<"),
    "正の差分には + が付く",
  );
}

// --- 表示桁数は AppState から引く ---
{
  g.AppState.displayDecimals = 2;
  check(
    g.RESULT_COLUMNS.find((c) => c.k === "x").value(row()) === "71.73",
    "桁数が反映される",
  );
  check(
    g.RESULT_COLUMNS.find((c) => c.k === "floorFracA").value(row()) === "0.50",
    "切り捨て量にも反映",
  );
  check(
    g.RESULT_COLUMNS.find((c) => c.k === "floorFracA").value(
      row({ floorFracA: null }),
    ) === "-",
    "値が無ければ -",
  );
  g.AppState.displayDecimals = 5;
}

// --- TSV: 列定義と同じ並び・同じ書式 ---
{
  const fields = g.resultRowToTsv(row()).split("\t");
  check(
    fields.length === g.RESULT_COLUMNS.length,
    "TSVの列数が一致: " + fields.length,
  );
  check(
    fields.every((f, i) => f === g.RESULT_COLUMNS[i].value(row())),
    "各列の値が画面と同じ書式",
  );
}

// --- TSV: 表計算で数式化する値の無害化はテキスト列だけ ---
{
  const r = row({
    pathName: "=1+1",
    starLabel: "-1+1*sqrt(3)",
    diff: -1,
    dispX: 70,
  });
  const fields = g.resultRowToTsv(r).split("\t");
  const at = (k) => fields[g.RESULT_COLUMNS.findIndex((c) => c.k === k)];
  check(
    at("pathName") === "'=1+1",
    "共通分岐は文字列に固定: " + at("pathName"),
  );
  check(
    at("starLabel") === "'-1+1*sqrt(3)",
    "改修効果式も固定: " + at("starLabel"),
  );
  check(at("diff") === "-1.00000", "数値列の負値は数値のまま: " + at("diff"));
  check(
    g.escapeTsvField("=1+1", false) === "=1+1",
    "テキスト列以外は無害化しない",
  );
  check(
    g.escapeTsvField("a\tb", true) === '"a\tb"',
    "タブを含む値は従来どおり囲む",
  );
  check(g.escapeTsvField('a"b', true) === '"a""b"', "引用符は2つ重ね");
}

// --- 並べ替えの目印は列幅を動かさない ---
{
  g.AppState.results = [row(), row({ dispX: 71 })];
  g.AppState.page = 0;
  g.AppState.sort = [{ col: "dispX", asc: true }];
  g.renderTable();
  const marks = (
    s.dom.elements.resultHeader.innerHTML.match(/w-4 text-right/g) || []
  ).length;
  check(
    marks === g.RESULT_COLUMNS.length,
    "目印の枠は全ての列に置かれる: " + marks,
  );

  const colgroup = s.dom.elements.resultColgroup.innerHTML;
  g.AppState.sort = [
    { col: "diff", asc: false },
    { col: "x", asc: true },
  ];
  g.renderTable();
  check(
    (s.dom.elements.resultHeader.innerHTML.match(/w-4 text-right/g) || [])
      .length === marks,
    "ソートしても目印の枠の数は変わらない",
  );
  check(
    s.dom.elements.resultColgroup.innerHTML === colgroup,
    "列幅も変わらない",
  );
  check(
    s.dom.elements.resultHeader.innerHTML.includes("2▲"),
    "第2キーには順位が付く",
  );
}

console.log(fail === 0 ? "ALL PASS" : `${fail} FAILURES`);
process.exit(fail ? 1 : 0);
