// パラメータ入力欄(updateParam / paramFieldValue / getParamsUI)の結合テスト。
const { makeSandbox, api } = require("./harness.js");

const s = makeSandbox();
const errorEls = s.dom.inputErrors;

/** 個々のパラメータ入力欄に見立てたスタブ。 */
function makeInput() {
  return s.dom.el("input:" + Math.random());
}
const g = api(s, [
  "AppState",
  "updateParam",
  "paramFieldValue",
  "getParamsUI",
  "evaluateExpression",
  "applyPipeline",
]);
const { AppState, updateParam, paramFieldValue, getParamsUI, applyPipeline } =
  g;

let fail = 0;
const check = (cond, msg) => {
  if (!cond) {
    console.log("FAIL:", msg);
    fail++;
  }
};

// 個別ノード: 数式を入力 → 値と数式の両方が入る
AppState.items = [
  { id: "n1", kind: "node", col: "a", type: "linear", name: "t", a: 1, b: 0 },
];
const el = makeInput();
el.value = " sqrt(2)*10/3+14 ";
updateParam(el, "n1", null, "a");
const n = AppState.items[0];
check(
  Math.abs(n.a - ((Math.SQRT2 * 10) / 3 + 14)) < 1e-12,
  "評価値が入る: " + n.a,
);
check(n.aExpr === "sqrt(2)*10/3+14", "数式が入る: " + n.aExpr);
check(!el.classList.contains("input-error"), "正常時はエラークラスなし");
check(el.title.startsWith("= "), "titleに評価値: " + el.title);
check(
  paramFieldValue(n, "a", 1) === "sqrt(2)*10/3+14",
  "再描画時は数式を表示: " + paramFieldValue(n, "a", 1),
);

// 不正入力: state は変わらず、赤枠が付く
const before = n.a,
  beforeExpr = n.aExpr;
const bad = makeInput();
bad.value = "sqrt(2)*/3";
updateParam(bad, "n1", null, "a");
check(n.a === before && n.aExpr === beforeExpr, "不正入力でstateが変わらない");
check(bad.classList.contains("input-error"), "不正入力で赤枠が付く");

// 共通行の候補
AppState.items = [
  {
    id: "c1",
    kind: "common",
    name: "c",
    candidates: [{ type: "softcap", name: "x", cap: 220 }],
  },
];
const el2 = makeInput();
el2.value = "(200+40)/2";
updateParam(el2, "c1", 0, "cap");
check(AppState.items[0].candidates[0].cap === 120, "候補のcapが更新される");
check(
  AppState.items[0].candidates[0].capExpr === "(200+40)/2",
  "候補のcapExprが入る",
);

// HTMLエスケープ(数式に < や " が混ざる異常値でも属性が壊れない)
check(
  paramFieldValue({ a: 1, aExpr: '1+"<x>' }, "a", 0) === "1+&quot;&lt;x&gt;",
  "数式表示はエスケープされる",
);

// getParamsUI が新しい onchange を出力している
const html = getParamsUI({ id: "n9", type: "linear", a: 2, b: 3 });
check(
  html.includes(`updateParam(this, 'n9', null, 'a')`),
  "個別ノードのonchange: " + html.match(/onchange="[^"]*"/)[0],
);
const html2 = getParamsUI({ type: "linear", a: 2, b: 3 }, "c9", 1);
check(html2.includes(`updateParam(this, 'c9', 1, 'b')`), "候補のonchange");
check(!html.includes('type="number"'), "パラメータ欄はtextになっている");

// 評価値がパイプライン計算に届く(数式は計算経路に持ち込まない)
check(
  applyPipeline(10, [{ type: "linear", a: 2, b: 1, aExpr: "1+1" }]) === 21,
  "applyPipelineは評価値のみを使う",
);

console.log(fail === 0 ? "ALL PASS" : `${fail} FAILURES`);
process.exit(fail ? 1 : 0);
