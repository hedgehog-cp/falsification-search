// Worker経路の結果の受け渡し。本物の search-worker.js を別コンテキストで動かし、
// メインスレッド側が区間ごとの {results, total} をそのまま統合して描画できること。
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { makeSandbox, api, createChecker, ROOT } = require("./harness.js");
const check = createChecker();

class FakeWorker {
  constructor(scriptPath) {
    const dir = path.join(ROOT, path.dirname(scriptPath));
    const self = {};
    const context = vm.createContext({
      self,
      importScripts: (...files) =>
        files.forEach((f) =>
          vm.runInContext(fs.readFileSync(path.join(dir, f), "utf8"), context),
        ),
    });
    context.globalThis = context;
    vm.runInContext(
      fs.readFileSync(path.join(ROOT, scriptPath), "utf8"),
      context,
    );
    self.postMessage = (data) =>
      setTimeout(() => this.onmessage({ data: structuredClone(data) }));
    this.self = self;
  }
  postMessage(data) {
    setTimeout(() => this.self.onmessage({ data: structuredClone(data) }));
  }
  terminate() {}
}

async function searchThroughWorkers(axisId) {
  const s = makeSandbox();
  s.Worker = FakeWorker;
  s.console = { ...console, warn: (...args) => (s.warned = args) };
  const g = api(s, ["runSearchParallel", "AppState"]);
  g.AppState.items = [
    {
      id: "c1",
      kind: "common",
      name: "交戦形態",
      candidates: [
        { type: "linear", name: "同航戦", a: 1, b: 0 },
        { type: "linear", name: "反航戦", a: 0.8, b: 0 },
      ],
    },
    { id: "n1", kind: "node", col: "a", type: "linear", a: 1, b: 1 },
    { id: "n2", kind: "node", col: "b", type: "linear", a: 1, b: 0 },
  ];
  g.AppState.axisId = axisId;
  await g.runSearchParallel({
    N: 9,
    S: 0,
    slotAtMost: false,
    base: 0,
    fp: 0,
    tp: 0,
    fixedStar: null,
  });
  return { g, s };
}

(async () => {
  for (const axisId of [null, "c1"]) {
    const { g, s } = await searchThroughWorkers(axisId);
    const label = axisId ? "グループ化あり" : "グループ化なし";
    check(!s.warned, `${label}: 逐次計算へフォールバックしない`);
    check(
      g.AppState.results.length > 0 &&
        g.AppState.results.every((r) => r && typeof r.dispX === "number"),
      `${label}: 保持した全件が結果行である`,
    );
    check(
      g.AppState.totalFound === g.AppState.results.length,
      `${label}: 総数と保持件数が一致する: ${g.AppState.totalFound}/${g.AppState.results.length}`,
    );
    check(
      s.dom.el("resultBody").innerHTML.includes("<tr"),
      `${label}: 表が描画される`,
    );
  }
  check.done();
})();
