// 数式欄の増減(値が数値のときだけ効く ▲▼ / ↑↓)。
const { makeSandbox, api } = require("./harness.js");

const s = makeSandbox();
const el = s.dom.el;
const keyHandlers = s.dom.keydownHandlers;
const g = api(s, [
  "isPlainNumber",
  "stepExprField",
  "refreshStepper",
  "paramFieldHtml",
  "NODE_TYPES_UI",
  "getParamsUI",
]);

let fail = 0;
const check = (c, m) => {
  if (!c) {
    console.log("FAIL:", m);
    fail++;
  }
};

// 入力欄のスタブ(.stepper-wrap に包まれている状態)
function field(value, step) {
  const wrapClasses = new Set(["stepper-wrap"]);
  const inputClasses = new Set(["stepper-input"]);
  let changed = 0;
  const input = {
    value,
    dataset: { step: String(step) },
    changed: () => changed,
    classList: { contains: (c) => inputClasses.has(c) },
    parentElement: {
      classList: {
        contains: (c) => wrapClasses.has(c),
        toggle: (c, on) => (on ? wrapClasses.add(c) : wrapClasses.delete(c)),
        has: (c) => wrapClasses.has(c),
      },
    },
    dispatchEvent: () => {
      changed++;
      return true;
    },
    isNumericWrap: () => wrapClasses.has("is-numeric"),
  };
  return input;
}

// --- 数値判定 ---
[
  ["0", true],
  ["12", true],
  ["-3.5", true],
  ["+2", true],
  [".5", true],
  ["  7  ", true],
  ["1.5sqrt(3)", false],
  ["sqrt(2)", false],
  ["1+2", false],
  ["", false],
  ["1e3", false],
].forEach(([src, want]) => {
  check(
    g.isPlainNumber(src) === want,
    `isPlainNumber(${JSON.stringify(src)}) === ${want}`,
  );
});

// --- 増減 ---
let f = field("5", 1);
g.stepExprField(f, 1);
check(f.value === "6", "1増える: " + f.value);
g.stepExprField(f, -1);
check(f.value === "5", "1減る");
check(
  f.changed() === 2,
  "increment/decrementのたびにchangeが飛ぶ: " + f.changed(),
);

f = field("1.2", 0.0001);
g.stepExprField(f, 1);
check(f.value === "1.2001", "細かい刻み: " + f.value);
g.stepExprField(f, 1, { shiftKey: true });
check(f.value === "1.2011", "Shiftで10倍: " + f.value);
g.stepExprField(f, -1, { ctrlKey: true });
check(f.value === "1.20109", "Ctrlで1/10: " + f.value);

// 浮動小数の誤差を残さない
f = field("0.3", 0.1);
g.stepExprField(f, 1);
check(f.value === "0.4", "0.3+0.1が0.4になる(誤差を丸める): " + f.value);

// 負の値・小数点始まり
f = field("-1", 1);
g.stepExprField(f, -1);
check(f.value === "-2", "負の値: " + f.value);
f = field(".5", 0.5);
g.stepExprField(f, 1);
check(f.value === "1", "小数点始まり: " + f.value);

// 数式のときは何もしない
f = field("1.5sqrt(3)", 1);
g.stepExprField(f, 1);
check(
  f.value === "1.5sqrt(3)" && f.changed() === 0,
  "数式は増減しない: " + f.value,
);

// --- 表示の切り替え ---
f = field("12", 1);
g.refreshStepper(f);
check(f.isNumericWrap(), "数値なら増減ボタンを出す");
f.value = "sqrt(2)";
g.refreshStepper(f);
check(!f.isNumericWrap(), "数式になったら隠す");

// --- ↑↓キー ---
f = field("5", 1);
let prevented = false;
keyHandlers.forEach((h) =>
  h({
    target: f,
    key: "ArrowUp",
    preventDefault: () => {
      prevented = true;
    },
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
  }),
);
check(f.value === "6" && prevented, "↑キーで増える: " + f.value);
keyHandlers.forEach((h) =>
  h({
    target: f,
    key: "ArrowDown",
    preventDefault: () => {},
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
  }),
);
check(f.value === "5", "↓キーで減る");

// stepper-input でない要素は無視する
const plain = { value: "5", dataset: {}, classList: { contains: () => false } };
keyHandlers.forEach((h) =>
  h({
    target: plain,
    key: "ArrowUp",
    preventDefault: () => {},
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
  }),
);
check(plain.value === "5", "対象外の要素は増減しない");

// --- テンプレート ---
const html = g.getParamsUI({ id: "n1", type: "linear", a: 1.2, b: 0 });
check(html.includes('data-step="0.0001"'), "a/b の刻みは0.0001");
check(
  html.includes("stepper-wrap w-24 is-numeric"),
  "数値なら初期表示から増減ボタンが出る",
);
check(html.includes("stepParamField(this, 1, event)"), "▲ボタンが付く");
check(
  html.includes('oninput="refreshStepper(this)"'),
  "入力のたびに表示を更新する",
);
const exprHtml = g.getParamsUI({
  id: "n2",
  type: "linear",
  a: 1.2,
  aExpr: "1.5sqrt(3)",
  b: 0,
});
check(
  !exprHtml.includes("stepper-wrap w-24 is-numeric>") &&
    exprHtml.includes('value="1.5sqrt(3)"'),
  "数式が入っている欄は増減ボタンなしで描画される",
);
const capHtml = g.getParamsUI({ id: "n3", type: "softcap", cap: 220 });
check(capHtml.includes('data-step="1"'), "cap の刻みは1");

console.log(fail === 0 ? "ALL PASS" : `${fail} FAILURES`);
process.exit(fail ? 1 : 0);
