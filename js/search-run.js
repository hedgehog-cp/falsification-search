/**
 * 反証可能火力探索 — 反例探索の実行。Web Worker(js/search-worker.js)への分配と、結果の統合まで。
 */

const HEAVY_SEARCH_THRESHOLD = 500000;

/**
 * 保持する反例の上限。反例は評価件数と同オーダーになりうる(片方の補正が全域で
 * 1ずれる構成なら全件が反例になる)ため、上限が無いと結果を持っただけでメモリが尽きる。
 * 超えた分は数えるだけで捨て、総数は正しく表示する。
 */
const MAX_STORED_RESULTS = 200000;
const DEFAULT_DISPLAY_DECIMALS = 5;

function executeSearch() {
  if (!warnBeforeSearch()) return;

  const inputs = readBaseInputs();
  AppState.displayDecimals = readDisplayDecimals();

  const btn = document.getElementById("executeBtn");
  const originalLabel = btn.textContent;
  btn.disabled = true;
  btn.textContent = "計算中…";
  setPipelineEditingLocked(true);

  // 「計算中…」を描画する猶予を1フレーム空けてから探索へ入る。
  setTimeout(() => {
    runSearchParallel(inputs)
      .catch((err) => {
        console.error(err);
        alert(
          "探索中にエラーが発生しました。詳細はブラウザの開発者ツールのコンソールを確認してください。",
        );
      })
      .finally(() => {
        btn.disabled = false;
        btn.textContent = originalLabel;
        setPipelineEditingLocked(false);
      });
  }, 0);
}

/** @returns {boolean} 探索を続けてよければ true。 */
function warnBeforeSearch() {
  // 解釈できない欄の値は直前の有効値のままで、画面の表示と探索に使う値が食い違う。
  const invalidCount = document.querySelectorAll(".input-error").length;
  if (invalidCount > 0) {
    alert(
      `⚠️ 数式として解釈できない入力欄が${invalidCount}件あります(赤枠)。修正してから実行してください。`,
    );
    return false;
  }

  const undefinedType = findUndefinedNodeType();
  if (undefinedType) {
    alert(
      `⚠️ 補正の種別「${undefinedType}」には計算方法が定義されていません。その段は無視されるため、探索を中止しました。`,
    );
    return false;
  }

  const empty = emptyColumns();
  if (empty.length > 0) {
    const names = empty
      .map((col) => (col === "a" ? "補正関数A(x)" : "近似関数B(x)"))
      .join("と");
    alert(`⚠️ 警告: ${names}に補正がありません。f(x)=x として比較します。`);
  }

  if (isIdenticalAB()) {
    alert(
      "⚠️ 警告: 補正関数Aと近似関数Bの構成が完全に一致しています。差分は検出されません。",
    );
  }

  const estimate = updateEstimates();
  if (estimate > HEAVY_SEARCH_THRESHOLD) {
    return confirm(
      `パターン数が膨大(${estimate.toLocaleString()}件)です。実行しますか?`,
    );
  }
  return true;
}

/**
 * 桁数はキーボード入力ならmax属性を越えられ、0〜100の外を toFixed() に渡すと
 * RangeError になる。上限は欄のmax属性から読み、ここに複製しない。
 */
function readDisplayDecimals() {
  const el = document.getElementById("displayDecimals");
  const value = parseInt(el.value);
  return Number.isFinite(value)
    ? Math.min(Math.max(value, 0), parseInt(el.max))
    : DEFAULT_DISPLAY_DECIMALS;
}

/**
 * 探索はWorker上で非同期に走るため、実行中も入力欄を編集できてしまう。編集されると
 * 画面の入力条件と、これから表示される結果の入力条件が食い違う。
 *
 * ロック対象はHTML側の data-lock-during-search 属性で宣言する(列挙漏れを防ぐため、
 * 探索条件に影響するUIはこの属性を持つコンテナの内側に置くこと)。
 * pointer-events:none はマウス操作しか防げないので、フォーム部品には disabled も付ける。
 * キーボードショートカットは各ハンドラ側でガードする(undo()参照)。
 */
function setPipelineEditingLocked(locked) {
  document.querySelectorAll("[data-lock-during-search]").forEach((el) => {
    el.classList.toggle("opacity-60", locked);
    el.classList.toggle("pointer-events-none", locked);
    el.querySelectorAll("input, select, button, textarea").forEach(
      (control) => {
        control.disabled = locked;
      },
    );
  });
}

/**
 * 余りを先頭側の区間へ1つずつ配ることで、区間数を必ず workerCount 個にする。
 * 単純に ceil(total/workerCount) 幅で切ると区間数が足りず、並列度が落ちる
 * (total=51, workerCount=16 なら4幅×13区間にしかならない)。
 *
 * @returns {Array<{ iStart: number, iEnd: number }>} 両端を含む区間。
 */
function splitIntoChunks(total, workerCount) {
  const baseSize = Math.floor(total / workerCount);
  const remainder = total % workerCount;
  const chunks = [];
  let start = 0;
  for (let w = 0; w < workerCount; w++) {
    const size = baseSize + (w < remainder ? 1 : 0);
    chunks.push({ iStart: start, iEnd: start + size - 1 });
    start += size;
  }
  return chunks;
}

function runWorkerChunk(chunk, payload) {
  return new Promise((resolve, reject) => {
    const worker = new Worker("js/search-worker.js");
    worker.onmessage = (e) => {
      worker.terminate();
      resolve(e.data.results);
    };
    worker.onerror = (err) => {
      worker.terminate();
      reject(err);
    };
    worker.postMessage({ ...payload, iStart: chunk.iStart, iEnd: chunk.iEnd });
  });
}

function runSearchSequential(starSpec, plan, N, base, fp, tp) {
  const common = {
    starBonuses: starBonusesFromSpec(starSpec),
    iStart: 0,
    iEnd: N,
    base,
    fp,
    tp,
    limit: MAX_STORED_RESULTS,
  };
  return plan.pathGroups
    ? computePivotSearchResults({ ...common, pathGroups: plan.pathGroups })
    : computeSearchResults({ ...common, paths: plan.paths });
}

/**
 * 反復変数 i ごとの計算は互いに独立しているため、i の範囲をCPUコア数ぶんの区間へ
 * 分けてWorkerで並列に計算する。
 *
 * file:// で直接開くとChromium系はWorker生成を拒否する。失敗の現れ方(同期的な
 * SecurityErrorか、生成後の非同期な読み込み失敗か)はブラウザによって違い、事前判定の
 * try/catch では捕まえられないため、まず並列で試し、失敗したら逐次計算をやり直す。
 *
 * catch() は Promise.all の直後にだけ置くこと。.then(mergeResultsAndRender).catch()
 * の順にすると描画側の不具合まで「Workerが使えない」と誤診断し、全件の再計算を招く。
 *
 * @param {{N: number, S: number, slotAtMost: boolean, base: number, fp: number,
 *   tp: number, fixedStar: {val: number, label: string}}} inputs - readBaseInputs()の結果。
 * @returns {Promise<void>} 計算・結果統合・描画が完了したら解決する。
 */
function runSearchParallel({ N, S, slotAtMost, base, fp, tp, fixedStar }) {
  const formulaIds = Array.from(
    document.querySelectorAll(".formula-cb:checked"),
  ).map((cb) => cb.value);

  // 改修効果は展開すると数千万件になりうるので、列挙の仕様だけを渡して各Workerに
  // 組み立てさせる。展開した配列を渡すと、メインスレッドでの組み立てとWorker数ぶんの
  // 構造化複製の両方でメモリが尽きる。
  const starSpec = { S, formulaIds, fixedStar, slotAtMost };

  // 結果の形は計算に入る時点で確定させる。探索中に軸の選択が変わっても、
  // いま計算している結果と列構成が食い違わないようにするため。
  const axis = AppState.axisId
    ? generateAxisPathGroups(AppState.items, AppState.axisId)
    : null;
  const plan = axis
    ? { pathGroups: axis.groups }
    : { paths: generateExecutionPaths(AppState.items) };

  const total = N + 1;
  const workerCount = Math.max(
    1,
    Math.min(navigator.hardwareConcurrency || 4, total),
  );
  const chunks = splitIntoChunks(total, workerCount);
  // 上限は区間ごとに掛ける。合算しても MAX_STORED_RESULTS を超えない。
  const payload = {
    starSpec,
    ...plan,
    base,
    fp,
    tp,
    limit: Math.ceil(MAX_STORED_RESULTS / chunks.length),
  };

  const tasks = chunks.map((chunk) => runWorkerChunk(chunk, payload));

  return Promise.all(tasks)
    .catch((err) => {
      console.warn(
        "Web Workerでの並列探索に失敗したため、単一スレッドでの逐次計算にフォールバックします。",
        err,
      );
      return [runSearchSequential(starSpec, plan, N, base, fp, tp)];
    })
    .then((chunkResults) =>
      mergeResultsAndRender(chunkResults, axis && axis.candidateNames),
    );
}

/**
 * 各区間の中身は改修効果の列挙順に積まれるため、dispX 昇順にはなっていない
 * (computeSearchResults()参照)。既定キーで並べ替えてから描画する。
 *
 * @param {Array<{results: object[], total: number}>} chunkResults - 区間ごとの結果。
 * @param {?string[]} pivotColumns - ピボット表示なら軸の候補名。明細表示なら null。
 */
function mergeResultsAndRender(chunkResults, pivotColumns = null) {
  AppState.results = chunkResults.flatMap((chunk) => chunk.results);
  AppState.pivotColumns = pivotColumns || null;
  AppState.totalFound = chunkResults.reduce((n, chunk) => n + chunk.total, 0);
  AppState.sort = [{ col: "dispX", asc: true }];
  sortResults();

  if (document.getElementById("resultsBody").classList.contains("hidden")) {
    toggleSection("resultsBody");
  }
  document.getElementById("resultCount").textContent = renderResultCountLabel();

  AppState.page = 0;
  AppState.selectedRows.clear();
  AppState.selectionAnchor = null;
  renderTable();

  flashSearchCompletion();
}

/** 打ち切りが起きたことは、件数の表示そのもので伝える。 */
function renderResultCountLabel() {
  const stored = AppState.results.length;
  const found = AppState.totalFound;
  return stored < found
    ? `${found.toLocaleString()} 件中 ${stored.toLocaleString()} 件を保持`
    : `${found.toLocaleString()} 件`;
}

/** 件数が前回と変わらなくても、実行が完了したことが分かるようにする。 */
function flashSearchCompletion() {
  flashElement(
    document.getElementById("resultCount"),
    ["bg-emp-2"],
    ["bg-gray-800"],
  );
  flashElement(
    document.getElementById("noResultsMsg"),
    ["bg-emp-2", "font-bold"],
    [],
  );
}
