// 実ブラウザでの通し確認。探索を実行し、エラー無く結果が描画されること。
// DOMスタブでは確かめられない、Worker生成・importScripts・構造化複製を含む経路を通す。
// Worker は http で配信したときだけ使われ、file:// では逐次計算へ切り替わるので両方を見る。
//
// ブラウザは CHROME_PATH、無ければ Playwright が取得した Chromium を使う。
const { spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");
const { createChecker, ROOT } = require("./harness.js");
const check = createChecker();

const SEARCH_TIMEOUT_MS = 60000;

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const cache = path.join(os.homedir(), ".cache", "ms-playwright");
  const builds = fs.existsSync(cache)
    ? fs
        .readdirSync(cache)
        .filter((d) => /^chromium-\d+$/.test(d))
        .sort()
        .reverse()
    : [];
  for (const build of builds) {
    const candidate = path.join(cache, build, "chrome-linux64", "chrome");
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
};

function serveRoot() {
  const server = http.createServer((req, res) => {
    const file = path.join(ROOT, decodeURIComponent(req.url.split("?")[0]));
    const target = file.endsWith(path.sep)
      ? path.join(file, "index.html")
      : file;
    if (!target.startsWith(ROOT) || !fs.existsSync(target)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(target)] || "application/octet-stream",
    });
    fs.createReadStream(target).pipe(res);
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve(server)),
  );
}

function launchChrome(executable) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "fs-chrome-"));
  const chrome = spawn(executable, [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--remote-debugging-port=0",
    `--user-data-dir=${userDataDir}`,
    "about:blank",
  ]);
  const endpoint = new Promise((resolve, reject) => {
    let stderr = "";
    chrome.stderr.on("data", (chunk) => {
      stderr += chunk;
      const match = stderr.match(/DevTools listening on (ws:\/\/\S+)/);
      if (match) resolve(match[1]);
    });
    chrome.on("exit", (code) =>
      reject(new Error(`Chromium が起動しなかった (exit ${code})\n${stderr}`)),
    );
  });
  const exited = new Promise((resolve) => chrome.once("exit", resolve));
  // シグナルで止めると補助プロセスが終了後もプロファイルへ書き込み、削除と競合する。
  // CDP で閉じられなかったときだけシグナルに頼る。
  const close = async (cdp) => {
    await cdp?.send("Browser.close").catch(() => chrome.kill());
    if (!cdp) chrome.kill();
    await exited;
    fs.rmSync(userDataDir, { recursive: true, force: true });
  };
  return { endpoint, close };
}

function connect(url) {
  const socket = new WebSocket(url);
  let nextId = 1;
  const pending = new Map();
  const listeners = [];
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      message.error
        ? reject(new Error(message.error.message))
        : resolve(message.result);
    } else {
      listeners.forEach((listener) => listener(message));
    }
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  return new Promise((resolve) => {
    socket.onopen = () =>
      resolve({
        send,
        onEvent: (listener) => listeners.push(listener),
        close: () => socket.close(),
      });
  });
}

async function openPage(cdp, url) {
  const { targetId } = await cdp.send("Target.createTarget", {
    url: "about:blank",
  });
  const { sessionId } = await cdp.send("Target.attachToTarget", {
    targetId,
    flatten: true,
  });
  const send = (method, params) => cdp.send(method, params, sessionId);

  const problems = [];
  const warnings = [];
  let loaded;
  const loadedPromise = new Promise((resolve) => (loaded = resolve));
  cdp.onEvent(({ method, params, sessionId: from }) => {
    if (from !== sessionId) return;
    if (method === "Page.loadEventFired") loaded();
    if (method === "Runtime.exceptionThrown") {
      problems.push(params.exceptionDetails.exception?.description);
    }
    if (method === "Runtime.consoleAPICalled") {
      const text = params.args.map((a) => a.description ?? a.value).join(" ");
      if (params.type === "error") problems.push(text);
      if (params.type === "warning") warnings.push(text);
    }
    if (method === "Page.javascriptDialogOpening") {
      if (params.message.includes("エラー")) problems.push(params.message);
      send("Page.handleJavaScriptDialog", { accept: true });
    }
  });

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Page.navigate", { url });
  await loadedPromise;

  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.text);
    return result.value;
  };
  const close = () => cdp.send("Target.closeTarget", { targetId });
  return { evaluate, problems, warnings, close };
}

/** 探索ボタンを押し、ボタンが元に戻るまで待って表示の概要を返す。 */
const RUN_SEARCH = `new Promise((resolve, reject) => {
  const btn = document.getElementById("executeBtn");
  btn.click();
  const startedAt = Date.now();
  const poll = () => {
    if (!btn.disabled) {
      resolve({
        count: document.getElementById("resultCount").textContent,
        rows: document.querySelectorAll("#resultBody tr:not(:has(#noResultsMsg))").length,
      });
    } else if (Date.now() - startedAt > ${SEARCH_TIMEOUT_MS}) {
      reject(new Error("探索が終わらない"));
    } else {
      setTimeout(poll, 50);
    }
  };
  setTimeout(poll, 50);
})`;

const importConfig = (config) => `(() => {
  document.getElementById("importText").value = ${JSON.stringify(JSON.stringify(config))};
  importConfigFromText();
})()`;

const SELECT_FIRST_AXIS = `(() => {
  const select = document.getElementById("axisSelect");
  const option = [...select.options].find((o) => o.value);
  if (!option) return null;
  select.value = option.value;
  select.dispatchEvent(new Event("change"));
  return option.textContent;
})()`;

/** A列とB列でソフトキャップの値だけが違い、必ず反例が出る構成。 */
const DIFFERING_CONFIG = {
  version: 1,
  inputs: { base: "5", fp: "200", tp: "0", rangeN: "50" },
  items: [
    {
      id: "c1",
      kind: "common",
      name: "交戦形態補正",
      candidates: [
        { type: "linear", name: "同航戦", a: 1, b: 0 },
        { type: "linear", name: "反航戦", a: 0.8, b: 0 },
      ],
    },
    { id: "n1", kind: "node", col: "a", type: "softcap", cap: 220 },
    { id: "n2", kind: "node", col: "b", type: "softcap", cap: 200 },
    { id: "n3", kind: "node", col: "a", type: "floor" },
    { id: "n4", kind: "node", col: "b", type: "floor" },
  ],
};

async function searchScenario(cdp, label, url, { config, grouped, viaWorker }) {
  const page = await openPage(cdp, url);
  try {
    if (config) await page.evaluate(importConfig(config));
    if (grouped) {
      check(
        await page.evaluate(SELECT_FIRST_AXIS),
        `${label}: グループ化の軸を選べる`,
      );
    }
    const outcome = await page.evaluate(RUN_SEARCH);
    check(
      page.problems.length === 0,
      `${label}: エラーが出ない\n  ${page.problems.join("\n  ")}`,
    );
    check(
      /^[\d,]+ 件/.test(outcome.count),
      `${label}: 件数が表示される (${outcome.count})`,
    );
    if (config) {
      check(
        outcome.rows > 0,
        `${label}: 反例の行が描画される (${outcome.count})`,
      );
    }
    const fellBack = page.warnings.some((w) => w.includes("フォールバック"));
    check(
      fellBack === !viaWorker,
      `${label}: ${viaWorker ? "Workerで計算する" : "逐次計算へ切り替わる"}`,
    );
  } finally {
    await page.close();
  }
}

(async () => {
  const executable = findChrome();
  if (!executable) {
    check(
      false,
      "Chromium が見つからない。CHROME_PATH を指定するか `npx playwright install chromium` を実行する",
    );
    check.done();
  }

  const server = await serveRoot();
  const chrome = launchChrome(executable);
  let cdp;
  try {
    cdp = await connect(await chrome.endpoint);
    const httpUrl = `http://127.0.0.1:${server.address().port}/index.html`;
    const fileUrl = pathToFileURL(path.join(ROOT, "index.html")).href;
    for (const [scheme, url, viaWorker] of [
      ["http", httpUrl, true],
      ["file", fileUrl, false],
    ]) {
      for (const [name, config] of [
        ["初期表示", null],
        ["反例あり", DIFFERING_CONFIG],
      ]) {
        for (const grouped of [false, true]) {
          const label = `${scheme}・${name}${grouped ? "・グループ化" : ""}`;
          await searchScenario(cdp, label, url, { config, grouped, viaWorker });
        }
      }
    }
  } catch (error) {
    check(false, error.stack);
  } finally {
    await chrome.close(cdp);
    cdp?.close();
    server.close();
  }
  check.done();
})();
