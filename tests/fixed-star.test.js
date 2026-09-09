// 基本攻撃力セクションの固定改修効果欄(#fixedStar)。
const { makeSandbox, api } = require("./harness.js");

const s = makeSandbox();
const el = s.dom.el;
const g = api(s, [
  "readBaseInputs",
  "readFixedStar",
  "validateExprField",
  "starBonusSequence",
  "resolveFormulas",
  "computeSearchResults",
  "generateExecutionPaths",
  "STAR_FORMULAS",
]);

let fail = 0;
const check = (c, m) => {
  if (!c) {
    console.log("FAIL:", m);
    fail++;
  }
};
const near = (a, b) => Math.abs(a - b) < 1e-12;
const setField = (v) => {
  el("fixedStar").value = v;
};

// --- 読み取り ---
setField("1.5sqrt(3)");
let fx = g.readFixedStar();
check(near(fx.val, 1.5 * Math.sqrt(3)), "数式が評価される: " + fx.val);
check(fx.label === "1.5sqrt(3)", "入力された数式がラベルになる: " + fx.label);
setField("  12  ");
check(
  g.readFixedStar().val === 12 && g.readFixedStar().label === "12",
  "数値も入る",
);
setField("");
check(
  g.readFixedStar().val === 0 && g.readFixedStar().label === "",
  "空欄は0でラベルなし",
);
setField("0");
check(
  g.readFixedStar().val === 0 && g.readFixedStar().label === "",
  "0はラベルに出さない",
);
setField("sqrt(2)*/3");
check(
  g.readFixedStar().val === 0,
  "解釈できない入力は0(実行はexecuteSearchが止める)",
);

// --- バリデーション表示 ---
const bad = el("fixedStar");
bad.value = "sqrt(2)*/3";
check(g.validateExprField(bad) === false, "不正な入力で false");
check(bad.classList.contains("input-error"), "赤枠が付く");
bad.value = "1.5sqrt(3)";
check(g.validateExprField(bad) === true, "正しい入力で true");
check(!bad.classList.contains("input-error"), "赤枠が外れる");
check(bad.title.startsWith("= "), "titleに評価値: " + bad.title);
bad.value = "";
check(g.validateExprField(bad) === true, "空欄は正常扱い");

// --- 改修効果の組み合わせへの畳み込み ---
const fns = g.resolveFormulas(["f_1"]); // 1.0√★
const fixed = { val: 2.5, label: "1.5sqrt(3)" };

let bonuses = [...g.starBonusSequence(0, fns, fixed)];
check(bonuses.length === 1, "S=0では1通り");
check(bonuses[0].val === 2.5, "S=0でも固定分が乗る: " + bonuses[0].val);
check(
  bonuses[0].label === "1.5sqrt(3)",
  "S=0のラベルは固定分のみ: " + bonuses[0].label,
);

bonuses = [...g.starBonusSequence(1, fns, fixed)];
check(bonuses.length === 10, "★1〜10の10通り: " + bonuses.length);
check(
  near(bonuses[0].val, 2.5 + 1),
  "★1: 固定分+1*sqrt(1) = " + bonuses[0].val,
);
check(
  bonuses[0].label === "1.5sqrt(3)+1*sqrt(1)",
  "ラベルは固定分+内訳: " + bonuses[0].label,
);

// 固定分なしのときは従来どおり
const none = { val: 0, label: "" };
check(
  [...g.starBonusSequence(0, fns, none)][0].label === "0",
  "固定分なしのS=0は従来どおり「0」",
);
check(
  [...g.starBonusSequence(1, fns, none)][0].label === "1*sqrt(1)",
  "固定分なしのラベルは内訳のみ",
);
check(
  [...g.starBonusSequence(1, fns)][0].val === 1,
  "第3引数なしでも従来どおり動く",
);

// --- x に算入される ---
const items = [
  { id: "a1", kind: "node", col: "a", type: "linear", a: 1, b: 0 },
  { id: "b1", kind: "node", col: "b", type: "linear", a: 2, b: 0 },
];
const rows = g.computeSearchResults({
  starBonuses: [...g.starBonusSequence(0, fns, fixed)],
  paths: g.generateExecutionPaths(items),
  iStart: 0,
  iEnd: 0,
  base: 5,
  fp: 50,
  tp: 0,
}).results;
check(rows.length === 1, "反例が1件");
check(
  near(rows[0].x, 5 + 50 + 0 + 0 + 2.5),
  "x に固定改修効果が算入される: " + rows[0].x,
);
check(near(rows[0].starSum, 2.5), "改修効果値の列にも出る: " + rows[0].starSum);
check(
  rows[0].dispX === 50,
  "表示火力+表示雷装+探索変数には含めない: " + rows[0].dispX,
);

console.log(fail === 0 ? "ALL PASS" : `${fail} FAILURES`);
process.exit(fail ? 1 : 0);
