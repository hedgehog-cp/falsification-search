// 結果行の選択(クリック/Shift/Ctrl)と Ctrl+C コピーの結合テスト。
const { makeSandbox, api } = require("./harness.js");

const s = makeSandbox();
const el = s.dom.el;
const keyHandlers = s.dom.keydownHandlers;
const g = api(s, [
  "AppState",
  "onResultRowClick",
  "clearRowSelection",
  "resultRowToTsv",
  "copySelectedRowsAsTsv",
  "renderTable",
  "mergeResultsAndRender",
  "RESULT_COLUMNS",
]);
const {
  AppState,
  onResultRowClick,
  clearRowSelection,
  resultRowToTsv,
  renderTable,
  RESULT_COLUMNS,
} = g;

let fail = 0;
const check = (c, m) => {
  if (!c) {
    console.log("FAIL:", m);
    fail++;
  }
};
const mkRow = (i) => ({
  dispX: i,
  starLabel: "1*sqrt(1)",
  starSum: 1,
  x: 10 + i,
  pathName: "同航戦",
  resA: 1 + i,
  resB: 2 + i,
  diff: -1,
  floorFracA: 0.5,
  floorFracB: null,
});
AppState.results = Array.from({ length: 5 }, (_, i) => mkRow(i));
renderTable();

const ev = (mods = {}) =>
  Object.assign({ ctrlKey: false, metaKey: false, shiftKey: false }, mods);
const sel = () =>
  AppState.results
    .filter((r) => AppState.selectedRows.has(r))
    .map((r) => r.dispX);

// 単一選択
onResultRowClick(1, ev());
check(JSON.stringify(sel()) === "[1]", "単一選択: " + sel());
// 単一クリックは既存選択を置き換える
onResultRowClick(3, ev());
check(JSON.stringify(sel()) === "[3]", "単一選択で置き換え: " + sel());
// Ctrl+クリックで追加、もう一度で解除
onResultRowClick(0, ev({ ctrlKey: true }));
check(JSON.stringify(sel()) === "[0,3]", "Ctrl追加: " + sel());
onResultRowClick(0, ev({ ctrlKey: true }));
check(JSON.stringify(sel()) === "[3]", "Ctrl解除: " + sel());
// Shift範囲(基点は直前のCtrlクリック位置=0)
onResultRowClick(2, ev({ shiftKey: true }));
check(JSON.stringify(sel()) === "[0,1,2]", "Shift範囲(逆順基点含む): " + sel());
// Shift+Ctrl は既存選択に加算
onResultRowClick(4, ev()); // anchor=4, 選択=[4]
onResultRowClick(3, ev({ shiftKey: true, ctrlKey: true }));
check(JSON.stringify(sel()) === "[3,4]", "Shift+Ctrlで加算: " + sel());
// Escape相当
clearRowSelection();
check(sel().length === 0, "選択解除");

// ソートで並べ替えても選択は追随する(オブジェクト参照で保持)
onResultRowClick(1, ev());
const picked = AppState.results[1];
AppState.results.reverse();
check(AppState.selectedRows.has(picked), "並べ替え後も同じ行が選択されている");
AppState.results.reverse();

// Ctrl+C: 文字選択中はブラウザ標準に譲る
let prevented = false;
const keyEv = (key, mods = {}) =>
  Object.assign(
    {
      key,
      preventDefault: () => {
        prevented = true;
      },
    },
    ev(mods),
  );
s.dom.selectionText = "18.714";
s.dom.copied = null;
prevented = false;
keyHandlers.forEach((h) => h(keyEv("c", { ctrlKey: true })));
check(s.dom.copied === null && !prevented, "文字選択中はコピーを横取りしない");

// Ctrl+C: 選択行をTSVでコピー(見出し行なし・画面の並び順)
s.dom.selectionText = "";
AppState.selectedRows.clear();
onResultRowClick(0, ev());
onResultRowClick(2, ev({ ctrlKey: true }));
s.dom.copied = null;
prevented = false;
keyHandlers.forEach((h) => h(keyEv("c", { ctrlKey: true })));
setTimeout(() => {
  const lines = s.dom.copied === null ? [] : s.dom.copied.split("\r\n");
  check(prevented, "Ctrl+Cでブラウザ既定を抑止");
  check(
    lines.length === 2,
    "選択2行がコピーされる: " + JSON.stringify(s.dom.copied),
  );
  check(lines[0] === resultRowToTsv(AppState.results[0]), "1行目が一致");
  check(lines[1] === resultRowToTsv(AppState.results[2]), "2行目が一致");
  check(!/最低保証|表示火力/.test(s.dom.copied || ""), "見出し行を含まない");
  check(
    resultRowToTsv(AppState.results[0]).split("\t").length ===
      RESULT_COLUMNS.length,
    "TSVの列数が列定義と一致",
  );

  // 未選択なら何もしない
  AppState.selectedRows.clear();
  s.dom.copied = null;
  prevented = false;
  keyHandlers.forEach((h) => h(keyEv("c", { ctrlKey: true })));
  check(s.dom.copied === null && !prevented, "未選択時はCtrl+Cを横取りしない");

  console.log(fail === 0 ? "ALL PASS" : `${fail} FAILURES`);
  process.exit(fail ? 1 : 0);
}, 10);
