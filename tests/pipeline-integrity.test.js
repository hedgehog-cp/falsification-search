// 構成そのものの整合性 — 補正の既定値、項目idの一意性、A/Bの一致判定、
// 概算パターン数、入力欄の正規化。
const { makeSandbox, api } = require("./harness.js");
let fail = 0;
const check = (c, m) => {
  if (!c) {
    console.log("FAIL:", m);
    fail++;
  }
};

// --- softcap は cap 未指定でも NaN を返さず、構成JSONは欠落を受け付けない ---
{
  const s = makeSandbox();
  const g = api(s, ["applyFn", "validateConfig"]);
  check(
    Number.isFinite(g.applyFn(5, { type: "softcap" })),
    "cap未指定でもNaNにならない: " + g.applyFn(5, { type: "softcap" }),
  );
  check(
    g.applyFn(5, { type: "softcap" }) ===
      g.applyFn(5, { type: "softcap", cap: 0 }),
    "cap未指定は cap=0 と同じ扱い(比較側と本体で食い違わない)",
  );
  check(
    g.applyFn(300, { type: "softcap", cap: 220 }) === 220 + Math.sqrt(80),
    "cap超えは従来どおり",
  );
  check(
    g.applyFn(100, { type: "softcap", cap: 220 }) === 100,
    "cap以下は素通し",
  );

  const bad = {
    version: 1,
    inputs: {},
    items: [{ kind: "node", col: "a", type: "softcap", name: "SC" }],
  };
  const r = g.validateConfig(bad);
  check(
    !r.ok && r.error.includes("cap"),
    "cap を欠く構成JSONは拒否する: " + JSON.stringify(r),
  );

  const good = {
    version: 1,
    inputs: {},
    items: [{ kind: "node", col: "a", type: "softcap", cap: 220 }],
  };
  check(g.validateConfig(good).ok, "cap があれば通る");
  const sq = {
    version: 1,
    inputs: {},
    items: [{ kind: "node", col: "a", type: "sqrtlinear", a: 0.3, b: 10 }],
  };
  check(!g.validateConfig(sq).ok, "sqrtlinear の c 欠落も拒否する");
  const floorOnly = {
    version: 1,
    inputs: {},
    items: [{ kind: "node", col: "a", type: "floor" }],
  };
  check(
    g.validateConfig(floorOnly).ok,
    "パラメータを持たない floor はそのまま通る",
  );
}

// --- 項目idは同一ミリ秒に連続追加しても衝突しない ---
{
  const s = makeSandbox();
  const g = api(s, ["AppState", "addCommonRow", "addNode", "removeItem"]);
  g.AppState.items = [];
  const realNow = Date.now;
  Date.now = () => 1700000000000;
  g.addCommonRow();
  g.addCommonRow();
  g.addNode("a");
  g.addNode("a");
  Date.now = realNow;
  const ids = g.AppState.items.map((i) => i.id);
  check(
    new Set(ids).size === 4,
    "同一ミリ秒に4件追加してもidが重複しない: " + ids.join(","),
  );
  g.removeItem(ids[0]);
  check(
    g.AppState.items.length === 3,
    "削除は1件だけに効く: 残り" + g.AppState.items.length,
  );
}

// --- A/Bの一致判定は種別の全パラメータを見る ---
{
  const s = makeSandbox();
  const g = api(s, ["AppState", "isIdenticalAB"]);
  const node = (col, o) => ({
    id: col + JSON.stringify(o),
    kind: "node",
    col,
    ...o,
  });
  g.AppState.items = [
    node("a", { type: "sqrtlinear", a: 0.3, b: 10, c: 1 }),
    node("b", { type: "sqrtlinear", a: 0.3, b: 10, c: 5 }),
  ];
  check(
    !g.isIdenticalAB(),
    "sqrtlinear の c だけが違う A/B を一致と誤判定しない",
  );
  g.AppState.items[1].c = 1;
  check(g.isIdenticalAB(), "全パラメータが同じなら一致");
  g.AppState.items[1].name = "別名";
  check(g.isIdenticalAB(), "名称の違いは一致判定に影響しない");
  g.AppState.items = [
    node("a", { type: "softcap", cap: 220 }),
    node("b", { type: "softcap", cap: 221 }),
  ];
  check(!g.isIdenticalAB(), "softcap の cap 違いを検出");
  g.AppState.items = [
    node("a", { type: "linear", a: 1, b: 0 }),
    node("b", { type: "floor" }),
  ];
  check(!g.isIdenticalAB(), "種別が違えば一致しない");
  g.AppState.items = [
    {
      id: "c",
      kind: "common",
      candidates: [{ type: "sqrtlinear", a: 1, b: 0, c: 2 }],
    },
    node("a", { type: "linear", a: 1, b: 0 }),
    node("b", { type: "linear", a: 1, b: 0 }),
  ];
  check(g.isIdenticalAB(), "共通行はA/B双方に等しく効くので一致のまま");
}

// --- 概算パターン数は実際の列挙と一致し、数値として返る ---
{
  const s = makeSandbox();
  const g = api(s, [
    "AppState",
    "updateEstimates",
    "starBonusSequence",
    "resolveFormulas",
  ]);
  g.AppState.items = [];
  s.dom.el("rangeN").value = "0";
  const none = { val: 0, label: "" };
  for (const [slot, atMost, S] of [
    ["2", false, 2],
    ["0-2", true, 2],
  ]) {
    s.dom.el("slotS").value = slot;
    const est = g.updateEstimates();
    const actual = [
      ...g.starBonusSequence(S, g.resolveFormulas([]), none, atMost),
    ].length;
    check(
      est === actual,
      `改修関数0個 slotS=${slot}: 概算${est} = 実列挙${actual}`,
    );
  }
  check(
    typeof g.updateEstimates() === "number",
    "updateEstimates は数値を返す",
  );
  s.dom.elements.estimateDisplay.textContent = "壊れた表示";
  check(
    typeof g.updateEstimates() === "number",
    "表示文字列に依存せず再計算する",
  );
}

// --- 探索範囲は整数に正規化される ---
{
  const s = makeSandbox();
  const g = api(s, ["normalizeIntInput", "readBaseInputs"]);
  const el = s.dom.el("rangeN");
  for (const [input, want] of [
    ["-3.7", "0"],
    ["1e3", "1000"],
    ["7.9", "7"],
    ["abc", "0"],
  ]) {
    el.value = input;
    g.normalizeIntInput(el);
    check(
      el.value === want,
      `探索範囲 "${input}" → "${want}" (実際 "${el.value}")`,
    );
  }
  el.value = "1e3";
  g.normalizeIntInput(el);
  s.dom.el("slotS").value = "0";
  s.dom.el("baseVal").value = "0";
  s.dom.el("fpVal").value = "0";
  s.dom.el("tpVal").value = "0";
  s.dom.el("fixedStar").value = "0";
  check(
    g.readBaseInputs().N === 1000,
    "正規化後は parseInt でも同じ値: " + g.readBaseInputs().N,
  );
}

// --- パイプラインを編集すると概算パターン数の表示も追随する ---
{
  const s = makeSandbox();
  const g = api(s, [
    "AppState",
    "updateEstimates",
    "addCommonRow",
    "addCand",
    "removeCand",
    "removeItem",
    "addNode",
  ]);
  // updateEstimates() は表示も書き換えるので、比べる前に表示側を控える。
  const checkShown = (label) => {
    const shown = s.dom.elements.estimateDisplay.textContent;
    const actual = g.updateEstimates().toLocaleString();
    check(shown === actual, `${label}: 表示 ${shown} / 実際 ${actual}`);
  };
  s.dom.el("rangeN").value = "20";
  s.dom.el("slotS").value = "0";
  for (const id of ["baseVal", "fpVal", "tpVal"]) s.dom.el(id).value = "0";

  g.updateEstimates();
  const commonId = g.AppState.items.find((it) => it.kind === "common").id;

  g.addCand(commonId);
  checkShown("候補を追加");
  g.removeCand(commonId, 0);
  checkShown("候補を削除");
  g.addCommonRow();
  checkShown("共通補正を追加");
  g.removeItem(commonId);
  checkShown("共通補正を削除");
  g.addNode("a");
  checkShown("補正を追加");
}

console.log(fail === 0 ? "ALL PASS" : `${fail} FAILURES`);
process.exit(fail ? 1 : 0);
