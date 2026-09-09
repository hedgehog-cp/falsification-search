// 構成の入出力(JSON書き出し・読み込み、数式テキスト)。
const { makeSandbox, api } = require("./harness.js");

const s = makeSandbox();
const el = s.dom.el;
const g = api(s, [
  "AppState",
  "buildConfig",
  "copyConfigAsJson",
  "validateConfig",
  "applyConfig",
  "importConfigFromText",
  "STAR_FORMULAS",
]);
const checkboxes = s.dom.checkboxes;

// #pipelineContainer 配下のカード(data-id を持つ要素)に見立てたスタブ。
// renderPipeline() の代わりに、その時点の AppState.items から引く。
const cardsById = new Map();
const cardOf = (id) => {
  if (!cardsById.has(id)) {
    const card = s.dom.el("card:" + id);
    card.setAttribute("data-id", id);
    cardsById.set(id, card);
  }
  return cardsById.get(id);
};
s.dom.cards = () => g.AppState.items.map((item) => cardOf(item.id));

let fail = 0;
const check = (c, m) => {
  if (!c) {
    console.log("FAIL:", m);
    fail++;
  }
};

// 入力欄の初期値
Object.entries({
  baseVal: "5",
  fpVal: "50",
  tpVal: "0",
  fixedStar: "1.5sqrt(3)",
  rangeN: "20",
  slotS: "2",
  displayDecimals: "5",
}).forEach(([k, v]) => (el(k).value = v));
checkboxes.length = 0;
g.STAR_FORMULAS.forEach((f, i) =>
  checkboxes.push({ value: f.id, checked: i < 2 }),
);

g.AppState.items = [
  {
    id: "n1",
    kind: "node",
    col: "a",
    type: "linear",
    name: "火力補正",
    a: 1.2,
    b: 0,
    aExpr: "1.2",
  },
  {
    id: "n2",
    kind: "node",
    col: "b",
    type: "linear",
    name: "火力補正",
    a: 1.2,
    b: 0,
  },
  {
    id: "c1",
    kind: "common",
    name: "交戦形態",
    candidates: [
      { type: "linear", name: "同航戦", a: 1, b: 0 },
      { type: "linear", name: "反航戦", a: 0.8, b: 0 },
    ],
  },
  {
    id: "n3",
    kind: "node",
    col: "a",
    type: "softcap",
    name: "ソフトキャップ補正",
    cap: 220,
  },
  { id: "n4", kind: "node", col: "a", type: "floor", name: "切り捨て補正" },
  {
    id: "n5",
    kind: "node",
    col: "b",
    type: "sqrtlinear",
    name: "PT",
    a: 0.3,
    b: 10,
    c: 1,
  },
];

// --- 書き出し ---
const cfg = g.buildConfig();
check(cfg.version === 1, "version が入る");
check(
  cfg.inputs.base === "5" && cfg.inputs.fixedStar === "1.5sqrt(3)",
  "入力状態が文字列のまま入る",
);
check(
  cfg.inputs.slotS === "2" && cfg.inputs.rangeN === "20",
  "探索範囲・スロット数が入る",
);
check(
  JSON.stringify(cfg.inputs.formulaIds) ===
    JSON.stringify(g.STAR_FORMULAS.slice(0, 2).map((f) => f.id)),
  "選択中の改修計算関数だけが入る: " + cfg.inputs.formulaIds,
);
check(cfg.items.length === 6, "パイプラインが入る");
g.copyConfigAsJson();
check(
  s.dom.copied && JSON.parse(s.dom.copied).version === 1,
  "JSONがクリップボードへ渡る",
);

// --- 読み込み ---
const json = JSON.stringify(g.buildConfig());
g.AppState.items = [];
["baseVal", "fpVal", "fixedStar"].forEach((k) => (el(k).value = ""));
checkboxes.forEach((c) => (c.checked = false));
el("importText").value = json;
g.importConfigFromText();
check(
  g.AppState.items.length === 6,
  "パイプラインが復元される: " + g.AppState.items.length,
);
check(
  el("baseVal").value === "5" && el("fixedStar").value === "1.5sqrt(3)",
  "入力状態が復元される",
);
check(
  checkboxes.filter((c) => c.checked).length === 2,
  "改修計算関数の選択が復元される",
);
check(g.AppState.items[0].aExpr === "1.2", "パラメータの数式表記が保たれる");
check(
  new Set(g.AppState.items.map((i) => i.id)).size === 6,
  "idは重複せず振り直される",
);
check(
  el("importStatus").textContent === "",
  "成功時は文言を出さない: " + el("importStatus").textContent,
);
check(el("importText").value === "", "読み込みに成功したら欄は空に戻る");
// 書き換わった欄と、改修計算関数・パイプラインが一瞬強調される
check(
  el("baseVal").classList.contains("flash-applied"),
  "変わった入力欄が強調される",
);
check(
  el("formulaCheckboxes").classList.contains("flash-applied"),
  "改修計算関数の選択が変われば強調される",
);
check(
  !el("slotS").classList.contains("flash-applied"),
  "値が変わらなかった欄は強調しない",
);
// 補正ステップのカードは自前の背景色を持つため、コンテナではなくカード自体を強調する。
check(
  g.AppState.items.every((it) =>
    cardOf(it.id).classList.contains("flash-applied"),
  ),
  "総入れ替えになったカードは全て強調される",
);

// 同じ構成をもう一度読み込んだときは、中身が変わっていないので強調しない
// (前回の強調は600ms後に外れるが、テストではタイマーを待たずに自分で戻す)
cardsById.clear();
["baseVal", "fpVal", "tpVal", "fixedStar", "formulaCheckboxes"].forEach((k) =>
  el(k).classList.remove("flash-applied"),
);
el("importText").value = JSON.stringify(g.buildConfig());
g.importConfigFromText();
check(
  g.AppState.items.every(
    (it) => !cardOf(it.id).classList.contains("flash-applied"),
  ),
  "変更がなければカードを強調しない",
);
check(
  !el("baseVal").classList.contains("flash-applied"),
  "変更がなければ入力欄も強調しない",
);

// 1件だけ変えた構成を読み込むと、その要素だけが強調される
cardsById.clear();
const oneChanged = g.buildConfig();
oneChanged.items = oneChanged.items.map((it, i) =>
  i === 3 ? { ...it, cap: 180 } : it,
);
el("importText").value = JSON.stringify(oneChanged);
g.importConfigFromText();
const flashed = g.AppState.items.filter((it) =>
  cardOf(it.id).classList.contains("flash-applied"),
);
check(
  flashed.length === 1 && flashed[0].cap === 180,
  "変わった補正だけが強調される: " + flashed.length,
);

// プロパティの並び順が違うだけなら変更扱いにしない
cardsById.clear();
const reordered = g.buildConfig();
reordered.items = reordered.items.map((it) => {
  const swapped = {};
  Object.keys(it)
    .sort()
    .reverse()
    .forEach((k) => (swapped[k] = it[k]));
  return swapped;
});
el("importText").value = JSON.stringify(reordered);
g.importConfigFromText();
check(
  g.AppState.items.every(
    (it) => !cardOf(it.id).classList.contains("flash-applied"),
  ),
  "キーの順序違いは変更扱いにしない",
);

// --- 検証で弾く ---
const bad = [
  ['{"version":2,"items":[]}', "バージョン"],
  ['{"version":1}', "items がありません"],
  ['{"version":1,"items":[{"kind":"node","col":"c","type":"linear"}]}', "col"],
  [
    '{"version":1,"items":[{"kind":"node","col":"a","type":"unknown"}]}',
    "未知の補正種別",
  ],
  [
    '{"version":1,"items":[{"kind":"node","col":"a","type":"linear","a":"x"}]}',
    "数値ではありません",
  ],
  ['{"version":1,"items":[{"kind":"common"}]}', "candidates"],
  ['{"version":1,"items":[{"kind":"group"}]}', "未知の種類"],
];
for (const [src, expect] of bad) {
  const before = g.AppState.items.length;
  el("importText").value = src;
  el("importStatus").textContent = "";
  g.importConfigFromText();
  check(
    el("importStatus").textContent.includes(expect),
    `不正な構成を弾く (${expect}): ` + el("importStatus").textContent,
  );
  check(g.AppState.items.length === before, "弾いたときは何も変更しない");
}
el("importText").value = "{ not json";
g.importConfigFromText();
check(
  el("importStatus").textContent.startsWith("JSONとして読めません"),
  "壊れたJSON: " + el("importStatus").textContent,
);
el("importText").value = "";
el("importStatus").textContent = "残っていた文言";
g.importConfigFromText();
check(
  el("importStatus").textContent === "",
  "空欄なら何も言わない(常時表示の欄なので毎回の催促は出さない)",
);

console.log(fail === 0 ? "ALL PASS" : `${fail} FAILURES`);
process.exit(fail ? 1 : 0);
