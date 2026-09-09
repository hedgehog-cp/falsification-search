// 軸の共通行を列に展開するピボット探索(generateAxisPathGroups / computePivotSearchResults)。
const { makeSandbox, api } = require("./harness.js");

const s = makeSandbox();
const g = api(s, [
  "generateExecutionPaths",
  "generateAxisPathGroups",
  "computeSearchResults",
  "computePivotSearchResults",
  "DIFF_EPSILON",
]);

let fail = 0;
const check = (c, m) => {
  if (!c) {
    console.log("FAIL:", m);
    fail++;
  }
};

// A: x*1.3 → floor / B: x*1.2 → floor、共通行「交戦形態」(4候補)を末尾より前に置く
const engage = {
  id: "c1",
  kind: "common",
  name: "交戦形態",
  candidates: [
    { type: "linear", name: "同航戦", a: 1.0, b: 0 },
    { type: "linear", name: "反航戦", a: 0.8, b: 0 },
    { type: "linear", name: "T字有利", a: 1.2, b: 0 },
    { type: "linear", name: "T字不利", a: 0.6, b: 0 },
  ],
};
const items = [
  { id: "a1", kind: "node", col: "a", type: "linear", a: 1.3, b: 0 },
  { id: "b1", kind: "node", col: "b", type: "linear", a: 1.2999, b: 0 },
  engage,
  { id: "a2", kind: "node", col: "a", type: "floor" },
  { id: "b2", kind: "node", col: "b", type: "floor" },
];
const args = {
  starBonuses: [{ val: 0, label: "0" }],
  iStart: 0,
  iEnd: 40,
  base: 0,
  fp: 50,
  tp: 0,
};

const axis = g.generateAxisPathGroups(items, "c1");
check(axis !== null, "軸が解決できる");
check(
  JSON.stringify(axis.candidateNames) ===
    '["同航戦","反航戦","T字有利","T字不利"]',
  "列見出し: " + axis.candidateNames,
);
check(
  axis.groups.length === 1,
  "共通行が軸だけなら行キーの分岐は1通り: " + axis.groups.length,
);
check(axis.groups[0].variants.length === 4, "variantsは候補数ぶん");
// 適用順が保たれているか(交戦形態はfloorより前)
const v = axis.groups[0].variants[1];
check(
  v.pathA.map((n) => n.name || n.type).join(",") === "linear,反航戦,floor",
  "A列の適用順(軸候補は元の共通行の位置に入る): " +
    v.pathA.map((n) => n.name || n.type),
);

const flat = g.computeSearchResults({
  ...args,
  paths: g.generateExecutionPaths(items),
}).results;
const pivot = g.computePivotSearchResults({
  ...args,
  pathGroups: axis.groups,
}).results;

// ピボット行のセルは、明細の同じ (x, 候補) と完全に一致する
let compared = 0;
for (const row of pivot) {
  axis.candidateNames.forEach((name, idx) => {
    const cell = row.cells[idx];
    const det = flat.find((r) => r.x === row.x && r.pathName === name);
    if (Math.abs(cell.diff) > g.DIFF_EPSILON) {
      check(!!det, `明細に対応する反例がある (x=${row.x}, ${name})`);
      if (det) {
        compared++;
        check(
          det.resA === cell.resA &&
            det.resB === cell.resB &&
            det.diff === cell.diff,
          `値が一致 (x=${row.x}, ${name})`,
        );
        check(
          det.floorFracA === cell.floorFracA &&
            det.floorFracB === cell.floorFracB,
          `切り捨て量が一致 (x=${row.x}, ${name})`,
        );
      }
    } else {
      check(!det, `一致セルは明細に反例として現れない (x=${row.x}, ${name})`);
    }
  });
}
check(compared > 0, "比較対象の反例が存在する: " + compared);

// 反例の総数は明細と一致する(取りこぼし・重複がない)
const pivotCounterexamples = pivot.reduce(
  (n, r) => n + r.cells.filter((c) => Math.abs(c.diff) > g.DIFF_EPSILON).length,
  0,
);
check(
  pivotCounterexamples === flat.length,
  `反例の総数が明細と一致: ピボット${pivotCounterexamples} / 明細${flat.length}`,
);
check(
  pivot.every((r) => r.cells.some((c) => Math.abs(c.diff) > g.DIFF_EPSILON)),
  "1つも反例がない行は積まれない",
);
check(
  pivot.every((r) => r.restPathName === "-"),
  "軸以外の共通行がなければ残り分岐は「-」",
);

// 軸以外の共通行がある場合は行キーに残る
const items2 = [
  ...items.slice(0, 2),
  engage,
  {
    id: "c2",
    kind: "common",
    name: "弾着",
    candidates: [
      { type: "linear", name: "単発", a: 1, b: 0 },
      { type: "linear", name: "連撃", a: 1.1, b: 0 },
    ],
  },
  ...items.slice(3),
];
const axis2 = g.generateAxisPathGroups(items2, "c1");
check(
  axis2.groups.length === 2,
  "軸以外の共通行は行キーとして展開される: " + axis2.groups.length,
);
check(
  JSON.stringify(axis2.groups.map((gr) => gr.names)) === '[["単発"],["連撃"]]',
  "残り分岐の名前: " + JSON.stringify(axis2.groups.map((gr) => gr.names)),
);
const pivot2 = g.computePivotSearchResults({
  ...args,
  pathGroups: axis2.groups,
}).results;
check(
  new Set(pivot2.map((r) => r.restPathName)).size >= 1,
  "restPathNameが行キーに入る",
);
const flat2 = g.computeSearchResults({
  ...args,
  paths: g.generateExecutionPaths(items2),
}).results;
check(
  pivot2.reduce(
    (n, r) =>
      n + r.cells.filter((c) => Math.abs(c.diff) > g.DIFF_EPSILON).length,
    0,
  ) === flat2.length,
  "共通行2つでも反例総数が一致",
);

// 軸として使えないid
check(
  g.generateAxisPathGroups(items, "a1") === null,
  "個別ノードidは軸にできない",
);
check(g.generateAxisPathGroups(items, "nope") === null, "存在しないidはnull");
check(
  g.generateAxisPathGroups(
    [{ id: "c9", kind: "common", name: "空", candidates: [] }],
    "c9",
  ) === null,
  "候補0件の共通行はnull",
);

console.log(fail === 0 ? "ALL PASS" : `${fail} FAILURES`);
process.exit(fail ? 1 : 0);
