/**
 * テスト用のサンドボックス。
 *
 * ブラウザ向けのクラシックスクリプト(モジュールではない)をそのまま読み込むため、
 * vm のコンテキストへ index.html と同じ順序で流し込む。読み込む顔ぶれと順序は
 * index.html から引く。テスト側に写しを持つと、本体の読み込み順を変えたときに
 * テストだけが古い順序で通り続けてしまう。
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");

function scriptPaths() {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  return [...html.matchAll(/<script src="(js\/[\w-]+\.js)"><\/script>/g)].map(
    (m) => m[1],
  );
}

function makeElement(id) {
  const classes = new Set();
  const attributes = {};
  return {
    id,
    innerHTML: "",
    textContent: "",
    value: "0",
    min: "0",
    max: "10",
    title: "",
    className: "",
    disabled: false,
    dataset: {},
    style: {},
    children: [],
    appendChild(child) {
      this.children.push(child);
    },
    setAttribute(name, value) {
      attributes[name] = value;
    },
    getAttribute(name) {
      return attributes[name];
    },
    focus() {},
    dispatchEvent() {},
    querySelectorAll: () => [],
    classList: {
      add: (...names) => names.forEach((n) => classes.add(n)),
      remove: (...names) => names.forEach((n) => classes.delete(n)),
      contains: (name) => classes.has(name),
      toggle: (name, on) => {
        const next = on === undefined ? !classes.has(name) : on;
        next ? classes.add(name) : classes.delete(name);
        return next;
      },
      _names: classes,
    },
  };
}

/**
 * @returns {object} sandbox。テストから触る足場は sandbox.dom にまとめてある。
 *   el(id) で要素スタブを取り出し、checkboxes / cards / alerts / copied /
 *   selectionText / keydown() で本体とのやり取りを覗く。
 */
function makeSandbox() {
  const elements = {};
  const dom = {
    el: (id) => (elements[id] ||= makeElement(id)),
    elements,
    checkboxes: [],
    /** #pipelineContainer 配下の data-id を持つカード。既定では無し。 */
    cards: () => [],
    inputErrors: [],
    alerts: [],
    confirmResult: true,
    copied: null,
    selectionText: "",
    keydownHandlers: [],
    keydown(event) {
      for (const handler of dom.keydownHandlers) handler(event);
    },
  };

  const querySelectorAll = (selector) => {
    if (selector.startsWith(".formula-cb")) {
      return selector.includes(":checked")
        ? dom.checkboxes.filter((cb) => cb.checked)
        : dom.checkboxes;
    }
    if (selector.includes(".input-error")) return dom.inputErrors;
    if (selector.includes("[data-id]")) return dom.cards();
    return [];
  };

  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    dom,
    Event: class {
      constructor(type) {
        this.type = type;
      }
    },
    alert: (message) => dom.alerts.push(message),
    confirm: () => dom.confirmResult,
    document: {
      getElementById: dom.el,
      querySelectorAll,
      createElement: () => makeElement(""),
      addEventListener: (type, handler) => {
        if (type === "keydown") dom.keydownHandlers.push(handler);
      },
    },
    window: {
      addEventListener: () => {},
      getSelection: () => dom.selectionText,
    },
    navigator: {
      hardwareConcurrency: 4,
      clipboard: {
        writeText: (text) => {
          dom.copied = text;
          return Promise.resolve();
        },
      },
    },
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const file of scriptPaths()) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), "utf8"), sandbox, {
      filename: file,
    });
  }
  return sandbox;
}

/**
 * const / function 宣言はコンテキストのプロパティにならないため、コンテキスト内で
 * 式として評価して取り出す。
 *
 * @param {string[]} names - 取り出す識別子。
 */
function api(sandbox, names) {
  return vm.runInContext(`({${names.join(",")}})`, sandbox);
}

/** 各テストが共有する、依存の無い表明。 */
function createChecker() {
  const state = { failures: 0 };
  const check = (condition, message) => {
    if (!condition) {
      console.log("FAIL:", message);
      state.failures++;
    }
  };
  check.done = () => {
    console.log(
      state.failures === 0 ? "ALL PASS" : `${state.failures} FAILURES`,
    );
    process.exit(state.failures ? 1 : 0);
  };
  return check;
}

module.exports = { makeSandbox, api, createChecker, ROOT };
