// 探索を守る仕掛け — 反例の保持件数の上限と、実行前の構成チェック。
const { makeSandbox, api } = require("./harness.js");
let fail = 0;
const check = (c, m) => {
  if (!c) {
    console.log("FAIL:", m);
    fail++;
  }
};

// --- 反例は上限まで保持し、総数は打ち切りに影響されない ---
{
  const g = api(makeSandbox(), [
    "computeSearchResults",
    "generateExecutionPaths",
    "starBonusesFromSpec",
  ]);
  // 全域で1ずれる構成 = 評価した全件が反例になる
  const paths = g.generateExecutionPaths([
    { id: "1", kind: "node", col: "a", type: "linear", a: 1, b: 1 },
    { id: "2", kind: "node", col: "b", type: "linear", a: 1, b: 0 },
  ]);
  const sb = [{ val: 0, label: "0" }];
  const all = g.computeSearchResults({
    starBonuses: sb,
    paths,
    iStart: 0,
    iEnd: 999,
    base: 0,
    fp: 0,
    tp: 0,
  });
  check(
    all.results.length === 1000 && all.total === 1000,
    `上限なしなら全件保持: ${all.results.length}/${all.total}`,
  );

  const capped = g.computeSearchResults({
    starBonuses: sb,
    paths,
    iStart: 0,
    iEnd: 999,
    base: 0,
    fp: 0,
    tp: 0,
    limit: 25,
  });
  check(
    capped.results.length === 25,
    "上限ぶんだけ保持: " + capped.results.length,
  );
  check(capped.total === 1000, "総数は打ち切りに影響されない: " + capped.total);
  check(
    JSON.stringify(capped.results) === JSON.stringify(all.results.slice(0, 25)),
    "保持されるのは先頭から順の25件",
  );

  const zero = g.computeSearchResults({
    starBonuses: sb,
    paths,
    iStart: 0,
    iEnd: 9,
    base: 0,
    fp: 0,
    tp: 0,
    limit: 0,
  });
  check(
    zero.results.length === 0 && zero.total === 10,
    "limit=0 でも総数は数える",
  );
}

// --- 区間ごとの上限を合算しても全体の上限を超えない ---
{
  const s = makeSandbox();
  const g = api(s, [
    "mergeResultsAndRender",
    "AppState",
    "MAX_STORED_RESULTS",
    "splitIntoChunks",
  ]);
  const chunkLimit = Math.ceil(g.MAX_STORED_RESULTS / 8);
  check(chunkLimit * 8 >= g.MAX_STORED_RESULTS, "区間ごとの上限は切り上げ");
  check(
    chunkLimit * 8 - g.MAX_STORED_RESULTS < 8,
    `合算しても上限をほぼ超えない (${chunkLimit * 8})`,
  );

  const row = (dispX) => ({
    dispX,
    starLabel: "0",
    starSum: 0,
    x: dispX,
    pathName: "-",
    resA: 1,
    resB: 0,
    diff: 1,
    floorFracA: null,
    floorFracB: null,
  });
  g.mergeResultsAndRender([
    { results: [row(3), row(1)], total: 500 },
    { results: [row(2)], total: 100 },
  ]);
  check(g.AppState.results.length === 3, "保持分を連結");
  check(
    g.AppState.totalFound === 600,
    "総数は区間の合計: " + g.AppState.totalFound,
  );
  check(
    g.AppState.results.map((r) => r.dispX).join(",") === "1,2,3",
    "dispX昇順に並べ替わる",
  );
  check(
    s.dom.elements.resultCount.textContent === "600 件中 3 件を保持",
    "打ち切りを件数表示で伝える: " + s.dom.elements.resultCount.textContent,
  );

  g.mergeResultsAndRender([{ results: [row(1), row(2)], total: 2 }]);
  check(
    s.dom.elements.resultCount.textContent === "2 件",
    "打ち切りが無ければ件数だけ: " + s.dom.elements.resultCount.textContent,
  );
}

// --- 計算方法が定義されていない種別は探索を中止させる ---
{
  const s = makeSandbox();
  const g = api(s, ["AppState", "findUndefinedNodeType", "warnBeforeSearch"]);
  g.AppState.items = [
    { id: "1", kind: "node", col: "a", type: "linear", a: 1, b: 0 },
    { id: "2", kind: "node", col: "b", type: "linear", a: 1, b: 0 },
  ];
  check(g.findUndefinedNodeType() === null, "既知の種別だけなら null");

  g.AppState.items.push({
    id: "3",
    kind: "node",
    col: "a",
    type: "mystery",
    name: "謎",
  });
  check(
    g.findUndefinedNodeType() === "mystery",
    "未定義の種別を見つける: " + g.findUndefinedNodeType(),
  );

  g.AppState.items.pop();
  g.AppState.items.push({
    id: "4",
    kind: "common",
    candidates: [{ type: "linear", a: 1, b: 0 }, { type: "unknown2" }],
  });
  check(
    g.findUndefinedNodeType() === "unknown2",
    "共通行の候補も見る: " + g.findUndefinedNodeType(),
  );

  s.dom.alerts.length = 0;
  check(g.warnBeforeSearch() === false, "未定義の種別があれば探索を中止する");
  check(
    s.dom.alerts.some((m) => m.includes("unknown2")),
    "どの種別かを伝える: " + s.dom.alerts.join(" / "),
  );
}

// --- 補正が1つも無い列は警告する(中止はしない) ---
{
  const s = makeSandbox();
  const g = api(s, ["AppState", "emptyColumns", "warnBeforeSearch"]);
  g.AppState.items = [
    { id: "1", kind: "node", col: "a", type: "linear", a: 1.2, b: 0 },
    { id: "2", kind: "node", col: "b", type: "linear", a: 1.1, b: 0 },
  ];
  check(g.emptyColumns().length === 0, "両列にあれば空なし");

  g.AppState.items = [
    { id: "1", kind: "node", col: "a", type: "linear", a: 1.2, b: 0 },
  ];
  check(g.emptyColumns().join() === "b", "B列が空: " + g.emptyColumns());
  s.dom.alerts.length = 0;
  check(g.warnBeforeSearch() === true, "警告するが中止はしない");
  check(
    s.dom.alerts.some(
      (m) => m.includes("近似関数B(x)") && m.includes("f(x)=x"),
    ),
    "恒等として比較すると伝える: " + s.dom.alerts.join(" / "),
  );

  g.AppState.items = [
    { id: "c", kind: "common", candidates: [{ type: "linear", a: 1, b: 0 }] },
  ];
  check(
    g.emptyColumns().join() === "a,b",
    "共通行だけでは両列とも空: " + g.emptyColumns(),
  );
}

// --- 構成の読み込みは Ctrl+Z で入力欄ごと元に戻る ---
{
  const s = makeSandbox();
  const g = api(s, [
    "AppState",
    "undo",
    "pushHistory",
    "validateConfig",
    "applyConfig",
    "buildConfig",
    "addNode",
    "CONFIG_INPUT_IDS",
  ]);
  s.dom.el("executeBtn").disabled = false;
  const ids = Object.values(g.CONFIG_INPUT_IDS);
  s.dom.checkboxes.push(
    { value: "f_1", checked: true },
    { value: "f_2", checked: true },
    { value: "f_3", checked: false },
  );

  const before = {
    base: "5",
    fp: "50",
    tp: "0",
    fixedStar: "1.5sqrt(3)",
    rangeN: "20",
    slotS: "0-2",
    displayDecimals: "5",
  };
  for (const [key, id] of Object.entries(g.CONFIG_INPUT_IDS))
    s.dom.el(id).value = before[key];
  const itemsBefore = JSON.stringify(g.AppState.items);
  const formulasBefore = s.dom.checkboxes.map((c) => c.checked).join();

  const cfg = {
    version: 1,
    inputs: {
      base: "999",
      fp: "111",
      tp: "7",
      fixedStar: "0",
      rangeN: "3",
      slotS: "2",
      displayDecimals: "2",
      formulaIds: ["f_3"],
    },
    items: [
      { kind: "node", col: "a", type: "linear", a: 2, b: 0, name: "X" },
      { kind: "node", col: "b", type: "linear", a: 3, b: 0, name: "Y" },
    ],
  };
  const v = g.validateConfig(cfg);
  check(v.ok, "検証を通る構成: " + JSON.stringify(v.error));
  g.applyConfig(cfg, v.items);
  check(
    s.dom.el("baseVal").value === "999" && g.AppState.items.length === 2,
    "読み込みが反映される",
  );
  check(
    s.dom.checkboxes.map((c) => c.checked).join() === "false,false,true",
    "改修効果式も反映される",
  );

  g.undo();
  for (const [key, id] of Object.entries(g.CONFIG_INPUT_IDS))
    check(
      s.dom.el(id).value === before[key],
      `Ctrl+Z で ${id} が戻る: "${s.dom.el(id).value}" (期待 "${before[key]}")`,
    );
  check(JSON.stringify(g.AppState.items) === itemsBefore, "補正式も戻る");
  check(
    s.dom.checkboxes.map((c) => c.checked).join() === formulasBefore,
    "改修効果式の選択も戻る",
  );

  // 通常の編集では入力欄を巻き戻さない(履歴に積まれていないため)
  s.dom.el("baseVal").value = "77";
  g.addNode("a");
  s.dom.el("fpVal").value = "88";
  g.undo();
  check(
    s.dom.el("baseVal").value === "77" && s.dom.el("fpVal").value === "88",
    `パイプライン編集のUndoは入力欄に触れない: ${s.dom.el("baseVal").value}/${s.dom.el("fpVal").value}`,
  );
  check(JSON.stringify(g.AppState.items) === itemsBefore, "items だけが戻る");
}

console.log(fail === 0 ? "ALL PASS" : `${fail} FAILURES`);
process.exit(fail ? 1 : 0);
