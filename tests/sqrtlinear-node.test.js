// 種別 f(x)=xa+b+c√x (a・bの意味はlinearと同じ、cが√xの係数)
const { makeSandbox, api } = require("./harness.js");

const s = makeSandbox();
const el = s.dom.el;
const g = api(s, [
  "NODE_TYPES",
  "NODE_TYPES_UI",
  "applyPipeline",
  "AppState",
  "updateParam",
  "updateNodeType",
  "getParamsUI",
  "nodeTypeOptionsHtml",
  "renderPipeline",
]);

let fail = 0;
const check = (c, m) => {
  if (!c) {
    console.log("FAIL:", m);
    fail++;
  }
};
const near = (a, b) => Math.abs(a - b) < 1e-12;

// 計算: 既定値 a=0.3, b=10, c=1 で f(x)=0.3x+10+√x
const node = { type: "sqrtlinear", a: 0.3, b: 10, c: 1 };
check(
  near(g.applyPipeline(100, [node]), 0.3 * 100 + 10 + 10),
  "f(100)=0.3*100+10+√100: " + g.applyPipeline(100, [node]),
);
check(
  near(g.applyPipeline(2, [node]), 0.3 * 2 + 10 + Math.SQRT2),
  "f(2): " + g.applyPipeline(2, [node]),
);
check(near(g.applyPipeline(0, [node]), 10), "f(0)=b");
check(
  Number.isNaN(g.applyPipeline(-1, [node])),
  "負のxは NaN のまま(黙って0に丸めない)",
);

// 未指定パラメータの既定は linear と同じ(a=1, b=0, c=0)
check(
  near(g.applyPipeline(9, [{ type: "sqrtlinear" }]), 9),
  "a/b/c 未指定なら恒等: " + g.applyPipeline(9, [{ type: "sqrtlinear" }]),
);
check(
  near(g.applyPipeline(9, [{ type: "sqrtlinear", a: 0, c: 2 }]), 6),
  "cだけ効かせる: 2*√9",
);
check(
  near(g.applyPipeline(9, [{ type: "sqrtlinear", a: 0, c: 0, b: 5 }]), 5),
  "bは加算項",
);

// 種別の既定値とUI
check(
  JSON.stringify(g.NODE_TYPES_UI.sqrtlinear.defaults()) ===
    '{"a":0.3,"b":10,"c":1}',
  "既定値",
);
check(
  g.NODE_TYPES_UI.sqrtlinear.label === "f(x)=xa+b+c√x",
  "セレクトのラベルは式の形: " + g.NODE_TYPES_UI.sqrtlinear.label,
);
check(
  g.nodeTypeOptionsHtml("sqrtlinear").includes('value="sqrtlinear"'),
  "種別セレクトの選択肢に出る",
);
const html = g.getParamsUI({
  id: "n1",
  type: "sqrtlinear",
  a: 0.3,
  b: 10,
  c: 1,
});
check(
  ["'a'", "'b'", "'c'"].every((k) =>
    html.includes(`updateParam(this, 'n1', null, ${k})`),
  ),
  "a/b/c の3欄が出る",
);

// 数式入力が c にも効く
g.AppState.items = [
  {
    id: "n1",
    kind: "node",
    col: "a",
    type: "sqrtlinear",
    name: "新規補正",
    a: 0.3,
    b: 10,
    c: 1,
  },
];
const input = {
  value: "sqrt(2)*10/3+14",
  title: "",
  classList: { add() {}, remove() {} },
};
g.updateParam(input, "n1", null, "c");
check(
  Math.abs(g.AppState.items[0].c - ((Math.SQRT2 * 10) / 3 + 14)) < 1e-12,
  "c に数式を入れられる: " + g.AppState.items[0].c,
);
check(g.AppState.items[0].cExpr === "sqrt(2)*10/3+14", "cExpr が保持される");

// 種別を変えたら c と cExpr が残らない
g.updateNodeType("n1", "linear");
check(g.AppState.items[0].cExpr === undefined, "種別変更で cExpr が消える");
// 数値パラメータ自体は他種別と同じく残るが(softcapのcapも同様)、
// linear は c を見ないため計算には影響しない。
check(
  Math.abs(g.applyPipeline(100, [g.AppState.items[0]]) - 100) < 1e-12,
  "種別変更後は新しい種別の式で計算される(残った c は無視される): " +
    g.applyPipeline(100, [g.AppState.items[0]]),
);
g.updateNodeType("n1", "sqrtlinear");
check(
  JSON.stringify([
    g.AppState.items[0].a,
    g.AppState.items[0].b,
    g.AppState.items[0].c,
  ]) === "[0.3,10,1]",
  "この種別に戻すと既定値にリセットされる",
);

console.log(fail === 0 ? "ALL PASS" : `${fail} FAILURES`);
process.exit(fail ? 1 : 0);
