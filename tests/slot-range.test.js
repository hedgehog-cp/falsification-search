// 改修スロット数の「0〜S枠」指定(★の下限が1のため、未改修の枠は枠数を減らして表す)。
const { makeSandbox, api } = require("./harness.js");

const s = makeSandbox();
const el = s.dom.el;
const checkboxes = s.dom.checkboxes;
const g = api(s, [
  "AppState",
  "starBonusSequence",
  "resolveFormulas",
  "readSlotSelection",
  "readBaseInputs",
  "updateEstimates",
  "STAR_FORMULAS",
]);

let fail = 0;
const check = (c, m) => {
  if (!c) {
    console.log("FAIL:", m);
    fail++;
  }
};
const H = (n, k) => {
  let h = 1;
  for (let i = 1; i <= k; i++) h = (h * (n + i - 1)) / i;
  return h;
};

// --- セレクトの読み取り ---
el("slotS").value = "3";
check(
  JSON.stringify(g.readSlotSelection()) === '{"S":3,"slotAtMost":false}',
  "ちょうど3枠: " + JSON.stringify(g.readSlotSelection()),
);
el("slotS").value = "0-3";
check(
  JSON.stringify(g.readSlotSelection()) === '{"S":3,"slotAtMost":true}',
  "0〜3枠: " + JSON.stringify(g.readSlotSelection()),
);
el("slotS").value = "0";
check(
  JSON.stringify(g.readSlotSelection()) === '{"S":0,"slotAtMost":false}',
  "0枠",
);

// --- 列挙 ---
const fns = g.resolveFormulas(["f_1"]); // 1.0√★ の1種類 → 選択肢は10通り
const none = { val: 0, label: "" };

let exact2 = [...g.starBonusSequence(2, fns, none, false)];
check(
  exact2.length === H(10, 2),
  `ちょうど2枠は H(10,2)=${H(10, 2)}: ` + exact2.length,
);

let upto2 = [...g.starBonusSequence(2, fns, none, true)];
check(
  upto2.length === 1 + H(10, 1) + H(10, 2),
  `0〜2枠は 1+H(10,1)+H(10,2)=${1 + H(10, 1) + H(10, 2)}: ` + upto2.length,
);
check(
  upto2[0].val === 0 && upto2[0].label === "0",
  "先頭は改修なしの1通り: " + JSON.stringify(upto2[0]),
);
check(
  upto2.filter((b) => b.label.split("+").length === 1 && b.label !== "0")
    .length === H(10, 1),
  "1枠ぶんの組み合わせが含まれる",
);
check(
  upto2.filter((b) => b.label.split("+").length === 2).length === H(10, 2),
  "2枠ぶんの組み合わせが含まれる",
);
check(
  exact2.every((b) => upto2.some((u) => u.label === b.label)),
  "ちょうどS枠の組み合わせは全て含まれる",
);

// ★0が無くても「未改修の枠が混じる」場合を表せる(★1未満の枠は枠数を減らして表現)
check(
  upto2.some((b) => b.val === 0),
  "改修なしの組み合わせがある",
);

// 固定改修効果との併用
const fixed = { val: 2.5, label: "1.5sqrt(3)" };
const withFixed = [...g.starBonusSequence(1, fns, fixed, true)];
check(
  withFixed[0].val === 2.5 && withFixed[0].label === "1.5sqrt(3)",
  "0枠でも固定分は乗る: " + JSON.stringify(withFixed[0]),
);
check(
  withFixed[1].label.startsWith("1.5sqrt(3)+"),
  "1枠の組み合わせにも固定分が付く: " + withFixed[1].label,
);

// S=0 は指定によらず1通り
check([...g.starBonusSequence(0, fns, none, true)].length === 1, "0枠は1通り");
check(
  [...g.starBonusSequence(0, fns, none, false)].length === 1,
  "0枠は1通り(ちょうど指定)",
);

// --- 概算件数 ---
g.AppState.items = [];
checkboxes.length = 0;
g.STAR_FORMULAS.forEach((f, i) =>
  checkboxes.push({ value: f.id, checked: i === 0 }),
);
el("rangeN").value = "0";
el("baseVal").value = "0";
el("fpVal").value = "0";
el("tpVal").value = "0";
el("fixedStar").value = "0";

el("slotS").value = "2";
g.updateEstimates();
check(
  el("estimateDisplay").textContent === H(10, 2).toLocaleString(),
  "ちょうど2枠の概算: " + el("estimateDisplay").textContent,
);
el("slotS").value = "0-2";
g.updateEstimates();
check(
  el("estimateDisplay").textContent ===
    (1 + H(10, 1) + H(10, 2)).toLocaleString(),
  "0〜2枠の概算: " + el("estimateDisplay").textContent,
);
check(
  Number(el("estimateDisplay").textContent.replace(/,/g, "")) ===
    [...g.starBonusSequence(2, fns, none, true)].length,
  "概算件数と実際の列挙数が一致する",
);

console.log(fail === 0 ? "ALL PASS" : `${fail} FAILURES`);
process.exit(fail ? 1 : 0);
