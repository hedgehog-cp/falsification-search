// 改修効果の遅延列挙。丸めを行わない以上、加算の結合順そのものが結果の一部なので、
// 配列に展開する素直な実装と列挙順・値・結果の並びがビット単位で一致すること。
const { makeSandbox, api } = require("./harness.js");
const s = makeSandbox();
const g = api(s, [
  "starBonusSequence",
  "starBonusesFromSpec",
  "resolveFormulas",
  "computeSearchResults",
  "generateExecutionPaths",
  "sortResults",
  "AppState",
  "STAR_FORMULAS",
]);
let fail = 0;
const check = (c, m) => {
  if (!c) {
    console.log("FAIL:", m);
    fail++;
  }
};
const bits = (n) => {
  const b = Buffer.alloc(8);
  b.writeDoubleBE(n);
  return b.toString("hex");
};

// ---- 参照実装: 組み合わせを配列に展開してから合計する素直な版 ----
function oldGetStarCombinations(arr, k) {
  if (k === 0) return [[]];
  if (arr.length === 0) return [];
  const [first, ...rest] = arr;
  return [
    ...oldGetStarCombinations(arr, k - 1).map((c) => [first, ...c]),
    ...oldGetStarCombinations(rest, k),
  ];
}
function oldBuildStarBonuses(S, selectedFns, fixedStar, slotAtMost) {
  const fixedVal = fixedStar ? fixedStar.val : 0;
  const fixedLabel = fixedStar ? fixedStar.label : "";
  const withFixed = (val, label) => ({
    val: val + fixedVal,
    label: fixedLabel ? (label ? `${fixedLabel}+${label}` : fixedLabel) : label,
  });
  const slotChoices = [];
  for (const fnObj of selectedFns)
    for (let st = 1; st <= 10; st++) slotChoices.push({ fnObj, star: st });
  const out = [];
  const from = slotAtMost ? 0 : S;
  for (let k = from; k <= S; k++) {
    if (k === 0) {
      out.push(withFixed(0, fixedLabel ? "" : "0"));
      continue;
    }
    for (const combo of oldGetStarCombinations(slotChoices, k)) {
      out.push(
        withFixed(
          combo.reduce((acc, c) => acc + c.fnObj.fn(c.star), 0),
          combo.map((c) => c.fnObj.applied(c.star)).join("+"),
        ),
      );
    }
  }
  return out;
}

// ---- 1. 列挙が完全一致(順序・ラベル・値のビット表現) ----
const allIds = g.STAR_FORMULAS.map((f) => f.id);
let compared = 0;
for (const ids of [
  [],
  ["f_1"],
  ["f_4"],
  ["f_1", "f_4"],
  ["f_1", "f_2", "f_5"],
  allIds,
])
  for (const S of [0, 1, 2, 3])
    for (const atMost of [false, true])
      for (const fixed of [
        { val: 0, label: "" },
        { val: 2.5, label: "1.5sqrt(3)" },
      ]) {
        const fns = g.resolveFormulas(ids);
        const now = [...g.starBonusSequence(S, fns, fixed, atMost)];
        const before = oldBuildStarBonuses(S, fns, fixed, atMost);
        const where = `ids=[${ids}] S=${S} atMost=${atMost} fixed=${fixed.val}`;
        if (now.length !== before.length) {
          check(false, `${where}: 件数 ${now.length} vs ${before.length}`);
          continue;
        }
        const diff = now.findIndex(
          (e, i) =>
            e.label !== before[i].label || bits(e.val) !== bits(before[i].val),
        );
        check(
          diff === -1,
          `${where}: ${diff}番目が違う ${JSON.stringify(now[diff])} vs ${JSON.stringify(before[diff])}`,
        );
        compared += now.length;
      }
console.log(`  列挙の一致を ${compared.toLocaleString()} 件で確認`);

// ---- 2. spec からの組み立てが同じもの ----
{
  const spec = {
    S: 2,
    formulaIds: ["f_1", "f_4"],
    fixedStar: { val: 1, label: "1" },
    slotAtMost: true,
  };
  const a = [...g.starBonusesFromSpec(spec)];
  const b = [
    ...g.starBonusSequence(
      2,
      g.resolveFormulas(["f_1", "f_4"]),
      { val: 1, label: "1" },
      true,
    ),
  ];
  check(
    JSON.stringify(a) === JSON.stringify(b),
    "starBonusesFromSpec は同じ列挙を返す",
  );
}

// ---- 3. 探索結果がループ順の入れ替え後も一致(並べ替えたうえで) ----
{
  const items = [
    { id: "1", kind: "node", col: "a", type: "linear", a: 1.2, b: 0 },
    { id: "2", kind: "node", col: "b", type: "linear", a: 1.2001, b: 0 },
    {
      id: "3",
      kind: "common",
      candidates: [
        { type: "linear", name: "同航", a: 1.0, b: 0 },
        { type: "linear", name: "反航", a: 0.8, b: 0 },
      ],
    },
    { id: "4", kind: "node", col: "a", type: "softcap", cap: 180 },
    { id: "5", kind: "node", col: "b", type: "softcap", cap: 180 },
    { id: "6", kind: "node", col: "a", type: "floor" },
    { id: "7", kind: "node", col: "b", type: "floor" },
  ];
  const paths = g.generateExecutionPaths(items);
  const fns = g.resolveFormulas(["f_1", "f_2"]);
  const arg = { paths, base: 5, fp: 50, tp: 0 };

  // 参照実装の順序(iを外側にして1件ずつ計算)
  const before = [];
  const sbArray = oldBuildStarBonuses(2, fns, { val: 0, label: "" }, true);
  for (let i = 0; i <= 30; i++)
    before.push(
      ...g.computeSearchResults({
        ...arg,
        starBonuses: sbArray,
        iStart: i,
        iEnd: i,
      }).results,
    );

  // 現在の経路: 区間ごとに計算 → 連結 → dispX で並べ替え
  const chunks = [
    [0, 7],
    [8, 15],
    [16, 23],
    [24, 30],
  ];
  const now = chunks.flatMap(
    ([a, b]) =>
      g.computeSearchResults({
        ...arg,
        starBonuses: g.starBonusesFromSpec({
          S: 2,
          formulaIds: ["f_1", "f_2"],
          fixedStar: { val: 0, label: "" },
          slotAtMost: true,
        }),
        iStart: a,
        iEnd: b,
      }).results,
  );
  g.AppState.results = now;
  g.AppState.sort = [{ col: "dispX", asc: true }];
  g.sortResults();

  check(
    before.length > 100,
    "比較に足る件数の反例が出ている: " + before.length,
  );
  check(
    before.length === now.length,
    `件数一致 ${before.length} vs ${now.length}`,
  );
  check(
    JSON.stringify(before) === JSON.stringify(g.AppState.results),
    "並べ替え後の結果配列が完全一致(値も並びも)",
  );
}

// ---- 4. 列挙を配列に持たない(メモリが件数に比例しない) ----
{
  const seq = g.starBonusesFromSpec({
    S: 4,
    formulaIds: ["f_1", "f_2", "f_3", "f_4", "f_5"],
    fixedStar: { val: 0, label: "" },
    slotAtMost: false,
  });
  if (typeof global.gc !== "function") {
    console.log("  (--expose-gc なしのためメモリ計測は省略)");
  } else {
    global.gc();
    const m0 = process.memoryUsage().heapUsed;
    let n = 0,
      last = null;
    for (const sb of seq) {
      n++;
      last = sb;
    }
    global.gc();
    const grew = (process.memoryUsage().heapUsed - m0) / 1048576;
    console.log(
      `  F=5 S=4: ${n.toLocaleString()}件を走査してヒープ増加 ${grew.toFixed(1)}MB (展開時は約95MB)`,
    );
    check(n === 292825, "H(50,4)=292,825 件: " + n);
    check(
      grew < 10,
      `走査してもヒープが件数に比例しない: +${grew.toFixed(1)}MB`,
    );
    check(last !== null, "最後まで列挙できる");
  }
}

console.log(fail === 0 ? "ALL PASS" : `${fail} FAILURES`);
process.exit(fail ? 1 : 0);
