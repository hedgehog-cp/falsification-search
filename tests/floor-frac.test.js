// 末尾がともにfloorのときの切り捨て量(floorFracA/floorFracB)の算出テスト。
const { makeSandbox, api } = require("./harness.js");

const s = makeSandbox();
const el = s.dom.el;
const g = api(s, [
  "computeSearchResults",
  "generateExecutionPaths",
  "applyPipeline",
  "formatFloorFrac",
  "RESULT_COLUMNS",
  "resultRowToTsv",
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
const run = (items) => {
  const paths = g.generateExecutionPaths(items);
  return g.computeSearchResults({
    starBonuses: [{ val: 0, label: "0" }],
    paths,
    iStart: 0,
    iEnd: 0,
    base: 0,
    fp: 0,
    tp: 10.4,
    x: 0,
  }).results;
};

// A: x*1.3 → floor (13.52) / B: x*1.2 → floor (12.48)  (x = 10.4)
let items = [
  { id: "a1", kind: "node", col: "a", type: "linear", a: 1.3, b: 0 },
  { id: "b1", kind: "node", col: "b", type: "linear", a: 1.2, b: 0 },
  { id: "a2", kind: "node", col: "a", type: "floor" },
  { id: "b2", kind: "node", col: "b", type: "floor" },
];
let r = run(items)[0];
check(
  r && r.resA === 13 && r.resB === 12,
  "全段適用と同じ結果: " + JSON.stringify(r && [r.resA, r.resB]),
);
check(
  Math.abs(r.floorFracA - (10.4 * 1.3 - 13)) < 1e-9,
  "Aの切り捨て量: " + r.floorFracA,
);
check(
  Math.abs(r.floorFracB - (10.4 * 1.2 - 12)) < 1e-9,
  "Bの切り捨て量: " + r.floorFracB,
);

// 末尾がfloorでない(B側にfloorなし) → null
items = [
  { id: "a1", kind: "node", col: "a", type: "linear", a: 1.3, b: 0 },
  { id: "b1", kind: "node", col: "b", type: "linear", a: 1.2, b: 0 },
  { id: "a2", kind: "node", col: "a", type: "floor" },
];
r = run(items)[0];
check(
  r.floorFracA === null && r.floorFracB === null,
  "片側だけfloorならnull: " + [r.floorFracA, r.floorFracB],
);
check(g.formatFloorFrac(r.floorFracA) === "-", "nullは「-」表示");
check(
  g.formatFloorFrac(0) === "0.00000",
  "0は0.00000として区別: " + g.formatFloorFrac(0),
);

// floorが末尾で連続する場合は最後のfloor直前(=整数)なので0
items = [
  { id: "a1", kind: "node", col: "a", type: "linear", a: 1.3, b: 0 },
  { id: "b1", kind: "node", col: "b", type: "linear", a: 1.2, b: 0 },
  { id: "a2", kind: "node", col: "a", type: "floor" },
  { id: "b2", kind: "node", col: "b", type: "floor" },
  { id: "a3", kind: "node", col: "a", type: "floor" },
  { id: "b3", kind: "node", col: "b", type: "floor" },
];
r = run(items)[0];
check(
  r.floorFracA === 0 && r.floorFracB === 0,
  "連続floorでは0: " + [r.floorFracA, r.floorFracB],
);

// 共通行が末尾: 候補ごとに判定が変わる
items = [
  { id: "a1", kind: "node", col: "a", type: "linear", a: 1.3, b: 0 },
  { id: "b1", kind: "node", col: "b", type: "linear", a: 1.2, b: 0 },
  {
    id: "c1",
    kind: "common",
    name: "末尾",
    candidates: [
      { type: "floor", name: "切り捨て" },
      { type: "linear", name: "素通し", a: 1, b: 0 },
    ],
  },
];
const rows = run(items);
const byName = Object.fromEntries(rows.map((x) => [x.pathName, x]));
check(
  byName["切り捨て"].floorFracA !== null,
  "共通行がfloorの分岐では値が出る",
);
check(byName["素通し"].floorFracA === null, "共通行がfloor以外の分岐ではnull");

// 列定義・TSVの整合
check(
  g.RESULT_COLUMNS.slice(-2)
    .map((c) => c.l)
    .join(",") === "Aの切り捨て量,Bの切り捨て量",
  "列名: " + g.RESULT_COLUMNS.slice(-2).map((c) => c.l),
);
const tsv = g.resultRowToTsv(byName["素通し"]).split("\t");
check(
  tsv.length === g.RESULT_COLUMNS.length,
  "TSVの列数が列定義と一致: " + tsv.length,
);
check(tsv[8] === "-" && tsv[9] === "-", "TSVでもnullは「-」: " + tsv.slice(8));

// ソート: null は昇順・降順どちらでも末尾
g.AppState.results = [
  { floorFracA: 0.5 },
  { floorFracA: null },
  { floorFracA: 0 },
];
g.AppState.sort = [{ col: "floorFracA", asc: true }];
g.sortResults();
check(
  JSON.stringify(g.AppState.results.map((x) => x.floorFracA)) ===
    "[0,0.5,null]",
  "昇順: " + JSON.stringify(g.AppState.results),
);
g.AppState.sort = [{ col: "floorFracA", asc: false }];
g.sortResults();
check(
  JSON.stringify(g.AppState.results.map((x) => x.floorFracA)) ===
    "[0.5,0,null]",
  "降順でもnullは末尾: " + JSON.stringify(g.AppState.results),
);

console.log(fail === 0 ? "ALL PASS" : `${fail} FAILURES`);
process.exit(fail ? 1 : 0);
