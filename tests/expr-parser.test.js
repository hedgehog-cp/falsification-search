const { evaluateExpression } = require("../js/expr-parser.js");
const ok = [
  ["14", 14],
  ["  14  ", 14],
  ["1.5", 1.5],
  [".5", 0.5],
  ["1+2*3", 7],
  ["(1+2)*3", 9],
  ["10/4", 2.5],
  ["-3", -3],
  ["-(3+4)/2", -3.5],
  ["+5", 5],
  ["--5", 5],
  ["2*-3", -6],
  ["sqrt(2)", Math.SQRT2],
  ["sqrt(2)*10/3+14", (Math.SQRT2 * 10) / 3 + 14],
  ["sqrt(4)+sqrt(9)", 5],
  ["sqrt((1+3))", 2],
  ["sqrt(2)*sqrt(2)", 2.0000000000000004],
  ["1-2-3", -4],
  ["8/2/2", 2],
  ["0.1+0.2", 0.30000000000000004],
  ["220", 220],
  // 乗算記号の省略
  ["1.5sqrt(3)", 1.5 * Math.sqrt(3)],
  ["2(3+4)", 14],
  ["sqrt(2)sqrt(2)", 2.0000000000000004],
  ["2 sqrt(9)", 6],
  ["(1+1)(2+2)", 8],
  ["-2sqrt(4)", -4],
  ["1+2sqrt(4)", 5],
];
const ng = [
  "",
  "   ",
  "1+",
  "sqrt",
  "sqrt 2",
  "sqrt(2",
  "(1+2",
  "1 2",
  "1/0",
  "sqrt(-1)",
  "abc",
  "1e3",
  "alert(1)",
  "2**3",
  "1,2",
  "()",
  "*3",
  "1..2",
  "sqrt()",
  "1+/2",
];
let fail = 0;
for (const [src, want] of ok) {
  const r = evaluateExpression(src);
  if (!r.ok || r.value !== want) {
    console.log("FAIL ok-case", JSON.stringify(src), r, "want", want);
    fail++;
  }
}
for (const src of ng) {
  const r = evaluateExpression(src);
  if (r.ok) {
    console.log("FAIL ng-case", JSON.stringify(src), r);
    fail++;
  }
}
console.log(
  fail === 0 ? `ALL PASS (${ok.length + ng.length} cases)` : `${fail} FAILURES`,
);
process.exit(fail ? 1 : 0);
