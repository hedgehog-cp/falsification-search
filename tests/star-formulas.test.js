// 改修効果式の一覧。ラベル・計算・結果テーブルに出す式が互いに食い違わないこと。
const { makeSandbox, api } = require("./harness.js");

const s = makeSandbox();
const g = api(s, ["STAR_FORMULAS", "resolveFormulas", "starBonusSequence"]);
let fail = 0;
const check = (c, m) => {
  if (!c) {
    console.log("FAIL:", m);
    fail++;
  }
};

const ids = g.STAR_FORMULAS.map((f) => f.id);
check(new Set(ids).size === ids.length, "idが重複しない: " + ids.join(","));
check(
  g.STAR_FORMULAS.map((f) => f.label).join(" ") ===
    "0.75√★ 1.0√★ 1.2√★ 1.5√★ 0.2★ 0.3★",
  "一覧: " + g.STAR_FORMULAS.map((f) => f.label).join(" "),
);

for (const f of g.STAR_FORMULAS) {
  // ラベル("1.2√★")と、結果テーブルへ出す式("1.2*sqrt(3)")と、実際の計算が
  // 同じ係数・同じ形であること。どれか1つを直して他を忘れると、結果テーブルの式を
  // 手で検算したときにだけ食い違いが出る。
  const [, coefficient, sqrtMark] = /^([\d.]+)(√)?★$/.exec(f.label);
  for (const star of [1, 4, 9, 10]) {
    const expected = sqrtMark
      ? Number(coefficient) * Math.sqrt(star)
      : Number(coefficient) * star;
    check(f.fn(star) === expected, `${f.label} の★${star}: ${f.fn(star)}`);
    // 式表記の係数は末尾の 0 を落とすことがある(1.0√★ → 1*sqrt(3))ので数値で比べる。
    const [, appliedCoefficient, appliedArg] =
      /^([\d.]+)\*(sqrt\(\d+\)|\d+)$/.exec(f.applied(star));
    check(
      Number(appliedCoefficient) === Number(coefficient) &&
        appliedArg === (sqrtMark ? `sqrt(${star})` : String(star)),
      `${f.label} の式表記: ${f.applied(star)}`,
    );
  }
}

// 新しい式を選んだときだけ、その式を含む組み合わせが現れる
const none = { val: 0, label: "" };
const without = [
  ...g.starBonusSequence(1, g.resolveFormulas(["f_1"]), none, false),
];
const withNew = [
  ...g.starBonusSequence(1, g.resolveFormulas(["f_1", "f_6"]), none, false),
];
check(
  without.every((b) => !b.label.includes("1.2*")),
  "選んでいなければ現れない",
);
check(
  withNew.length === without.length * 2,
  "選ぶと★10通りぶん増える: " + withNew.length,
);
check(
  withNew
    .slice(0, without.length)
    .every((b, i) => b.label === without[i].label),
  "既存の式の列挙順は変わらない",
);
check(
  withNew.filter((b) => b.label.startsWith("1.2*sqrt(")).length === 10,
  "★1〜10の10通りが加わる",
);
check(
  withNew.some((b) => b.val === 1.2 * Math.sqrt(7)),
  "値が計算に反映される",
);

console.log(fail === 0 ? "ALL PASS" : `${fail} FAILURES`);
process.exit(fail ? 1 : 0);
