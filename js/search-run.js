/**
 * 反証可能火力探索 — 反例探索の実行。Web Worker(js/search-worker.js)への分配と、結果の統合まで。
 */

/**
 * 反例探索を開始する(executeSearch ボタンの onclick から呼ばれるエントリポイント)。
 *
 * 探索本体 (runSearchParallel) は N×改修組み合わせ×共通分岐×パス数 のネストした
 * ループで、件数によっては数百ms〜数秒かかる重い処理になる。そのままでは
 * 「計算中なのか、固まっているのか、不一致0件で終わっただけなのか」が見た目上
 * 区別できないため、ここで先にボタンを「計算中…」表示・押下不可にしてから
 * setTimeout(...,0) で1フレーム分処理を遅延させ、ブラウザに「計算中」の表示を
 * 描画する猶予を与えたうえで実際の探索 (runSearchParallel) を実行する。
 * 完了時はボタンを元に戻し、結果件数バッジと「不一致はありませんでした」
 * メッセージを一瞬光らせる(flashSearchCompletion)ことで、結果が0件のまま
 * 変化しなくても「今回の実行はここまで完了した」ことが分かるようにしている
 * (alert によるモーダル通知は使わない)。
 *
 * 補正関数Aと近似関数Bの構成が完全に一致している場合は、実行してもすべて差分ゼロになる
 * (=無意味な実行である)ことを alert() で伝える(同一性警告)。
 * これは実行前の確認事項であり、計算中/完了とは別軸の情報のためalertのままにしている。
 */
function executeSearch() {
  // 数式として解釈できないパラメータ欄(updateParam()が.input-errorを付けたもの)が
  // 残っている場合、その欄の値は直前の有効値のままであり、画面の表示と探索に
  // 使われる値が食い違う。気付かないまま実行して誤った反例を読むことになるため、
  // ここで実行を止めて修正を促す。
  const invalidCount = document.querySelectorAll(".input-error").length;
  if (invalidCount > 0) {
    alert(
      `⚠️ 数式として解釈できない入力欄が${invalidCount}件あります(赤枠)。修正してから実行してください。`,
    );
    return;
  }

  if (isIdenticalAB()) {
    alert(
      "⚠️ 警告: 補正関数Aと近似関数Bの構成が完全に一致しています。差分は検出されません。",
    );
  }

  const { N, S, slotAtMost, base, fp, tp, fixedStar } = readBaseInputs();

  const estStr = document
    .getElementById("estimateDisplay")
    .textContent.replace(/,/g, "");
  if (parseInt(estStr) > 500000) {
    if (!confirm(`パターン数が膨大(${estStr}件)です。実行しますか?`)) return;
  }

  // 表示桁数は入力欄のonchangeには反応させず、実行のこのタイミングでまとめて
  // 読み取る(displayDecimalsのJSDoc参照)。上限は入力欄自身のmax属性から
  // 読み取る(値をここに複製して二重管理にしない)。範囲外の値(キーボード
  // 直接入力はHTMLのmax属性による制限を受けない)をtoFixed()にそのまま渡すと
  // Number.prototype.toFixed() は引数が0〜100の範囲外だとRangeErrorを投げる
  // 仕様のため、ここで必ず0〜maxへクランプする。
  const decimalsEl = document.getElementById("displayDecimals");
  const decimalsInput = parseInt(decimalsEl.value);
  const decimalsMax = parseInt(decimalsEl.max);
  displayDecimals = Number.isFinite(decimalsInput)
    ? Math.min(Math.max(decimalsInput, 0), decimalsMax)
    : 5;

  const btn = document.getElementById("executeBtn");
  const originalLabel = btn.textContent;
  btn.disabled = true;
  btn.textContent = "計算中…";
  setPipelineEditingLocked(true);

  setTimeout(() => {
    runSearchParallel(N, S, slotAtMost, base, fp, tp, fixedStar)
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

/**
 * 探索の入力条件となるUI ── data-lock-during-search 属性を持つコンテナ
 * (現状は index.html の #section1Body と #pipelineSection の2つ。
 * 1節: 基本攻撃力の入力欄・改修計算関数チェックボックス。2節: 共通補正/
 * 補正の追加ボタン・複製ボタン・#pipelineContainer内のノード編集・D&D) ──
 * の有効/無効を切り替える。
 *
 * 探索はWeb Worker上で非同期に走る(runSearchParallel())ため、実行中も画面の
 * 他の部分を操作できてしまう。実行中にこれらを編集すると「画面に表示されている
 * 入力条件」と「実際に探索された(これから表示される結果が対応する)入力条件」が
 * 食い違うため、探索実行中は編集不可にする。
 *
 * ロック対象をJS側の固定リストで列挙せず、HTML側の data-lock-during-search 属性で
 * 宣言する形にしてあるのは、列挙漏れを防ぐため。探索条件に影響する新しいUI要素を
 * 追加する場合は、この属性を持つコンテナの内側に置くこと。属性さえ付いていれば
 * 自動的にロック対象に含まれる。
 *
 * pointer-events:none はマウスでのクリック/ドラッグ操作しか防げない
 * (フォーカス済み、またはTabキーでフォーカス移動した input/select は
 * キーボードから編集できてしまう)ため、input/select/button/textarea
 * には別途 disabled 属性を設定する。これらの対象外(D&Dのドラッグハンドル
 * など)は pointer-events:none のみに頼る。また、キーボードショートカット
 * (Ctrl+Zのundo())は #executeBtn の disabled 状態を個別にチェックして
 * ガードしている(undo()参照)。
 *
 * @param {boolean} locked - true で編集不可にする。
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
 * total件(反復変数i=0〜total-1)の作業を、workerCount個の区間へできるだけ
 * 均等に分割する。
 *
 * 単純に Math.ceil(total/workerCount) 幅で区切ると割り切れない場合に
 * workerCount個より少ない区間しか生成されず、意図した並列度に届かない
 * (例: total=51, workerCount=16 だと ceil(51/16)=4幅の区間が13個しかできず
 * 16並列にならない)。そのため余り(remainder)分だけ先頭側の区間に1個ずつ
 * 多く割り振り、区間数が必ず workerCount 個になるようにする。
 *
 * @param {number} total - 分割対象の総件数。
 * @param {number} workerCount - 分割する区間数(=起動するWorker数)。
 * @returns {Array<{ iStart: number, iEnd: number }>} 各区間の [iStart, iEnd](両端含む)。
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

/**
 * 1つのWorker(search-worker.js)を起動し、担当区間(chunk)の探索結果を
 * 計算させて受け取る。成功・失敗いずれの場合もWorkerは必ず terminate() し、
 * リソース(スレッド)を残さないようにする。
 *
 * @param {{ iStart: number, iEnd: number }} chunk - このWorkerが担当するiの区間。
 * @param {object} payload - chunk以外の共通パラメータ(starBonuses/paths/base/fp/tp)。
 * @returns {Promise<object[]>} この区間で見つかった反例(A(x)≠B(x))の配列。
 */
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

/**
 * Web Workerでの並列実行が失敗した場合のフォールバック。メインスレッド上で
 * computeSearchResults() を1回呼び、範囲全体(0〜N)を一度に計算する。
 * 並列化されない(=単一コアのみ使用)以外はWorker経路と同じ結果を返す
 * (実際の計算ループはsearch-core.jsの同一関数を使うため、結果は完全に一致する)。
 *
 * @param {Array<{val:number, label:string}>} starBonuses - buildStarBonuses()の結果(runSearchParallel()で計算済み)。
 * @param {Array<{pathA:object[], pathB:object[], names:string[]}>} paths - generateExecutionPaths()の結果(同上)。
 * @param {number} N - 探索範囲(反復変数iの上限)。
 * @param {number} base - 最低保証火力|夜偵。
 * @param {number} fp - 表示火力。
 * @param {number} tp - 表示雷装。
 * @returns {object[]} 反例(A(x)≠B(x))の配列。
 */
function runSearchSequential(starBonuses, paths, N, base, fp, tp) {
  return computeSearchResults({
    starBonuses,
    paths,
    iStart: 0,
    iEnd: N,
    base,
    fp,
    tp,
  });
}

/**
 * 反例探索の本体。可能な場合は複数のWeb Worker(search-worker.js)に分割して
 * 並列実行し、Workerが使えない環境ではメインスレッドでの逐次計算にフォールバックする。
 *
 * 初期値 x = 最低保証火力|夜偵 + 表示火力 + 表示雷装 + 反復変数i + 改修効果 を
 * あらゆる i (0〜N), 改修値の組み合わせ, 共通行の分岐パターンについて求め、
 * それぞれA列パス・B列パスを適用した結果 A(x), B(x) を比較する。
 * A(x) ≠ B(x) となった組み合わせのみを AppState.results に集約し、結果テーブルを描画する。
 *
 * 【並列化】この探索は反復変数 i (0〜N) が最も外側のループで、i ごとの計算は
 * 互いに独立している。そこで i の範囲を navigator.hardwareConcurrency
 * (実行環境のCPU論理コア数)個の連続区間に分割し(splitIntoChunks)、区間ごとに
 * 1つのWorkerを起動して並列に計算させる(runWorkerChunk)。単一スレッドの
 * 同期ループでは複数CPUコアを使えないうえ、実行中は画面(UI)が完全に
 * ブロックされる(setTimeout(...,0)による遅延は「計算中」表示を描画する猶予に
 * なるだけで、計算自体は速くならない)。
 *
 * 【フォールバック】HTMLファイルを file:// で直接開いた場合、Chromium系
 * ブラウザはWorker生成そのものを拒否する。GitHub Pages等のHTTP(S)配信では
 * 問題なく並列化されるが、file://でのローカル動作確認でも探索機能自体は
 * 使えるよう、Worker側で何らかの失敗が起きた場合は単一コアでの逐次計算
 * (runSearchSequential)に自動でフォールバックする。
 *
 * このフォールバックは「事前にWorkerが使えるか判定してから分岐する」方式では
 * なく、「まず並列実行を試し、失敗したら逐次計算をやり直す」方式にしてある。
 * file://下でのWorker生成失敗の起こり方はブラウザによって同期的な例外
 * (SecurityError)だったり非同期的な失敗(生成自体は成功したように見えるが、
 * スクリプトの読み込みが後から失敗する)だったりし、事前判定の同期的な
 * try/catch では検知できないケースがあるため。Promise.all(tasks) の失敗を
 * catch する方式なら、失敗の起こり方に関わらず必ず検知できる。
 *
 * catch() は Promise.all(tasks) の直後にだけ挟み、後段の
 * .then(mergeResultsAndRender) は catch の外に置くこと。
 * .then(mergeResultsAndRender).catch(...) の順にすると、
 * mergeResultsAndRender()(結果統合・テーブル描画)側の不具合まで
 * 「Workerが使えない」と誤診断し、結果件数が多いほど高くつく無駄な全件再計算を
 * 招く。Worker失敗時のフォールバック結果を(chunk単位の配列と同じ形の)配列として
 * catch から返し、成功時・フォールバック時のどちらも同じ
 * .then(mergeResultsAndRender) を通すことで、mergeResultsAndRender() 自体の
 * 不具合はここで揉み消さず executeSearch() 側の最終catchへ伝播する。
 *
 * NODE_TYPES.apply や STAR_FORMULAS.fn 等の関数は postMessage で複製できないため、
 * Workerには関数そのものではなく構造化複製可能なプレーンデータのみを渡す。
 * starBonuses(改修値の組み合わせ)とpaths(パイプラインの分岐パターン)は
 * iStart/iEndに依存せず全チャンク共通のため、ここで1回だけ計算してから
 * Workerへ渡す(computeSearchResults()のJSDoc参照)。
 *
 * @param {number} N - 探索範囲(反復変数iの上限)。
 * @param {number} S - 改修スロット数。
 * @param {boolean} slotAtMost - S枠以下(0〜S枠)も探索対象に含めるか。
 * @param {number} base - 最低保証火力|夜偵。
 * @param {number} fp - 表示火力。
 * @param {number} tp - 表示雷装。
 * @param {{val:number, label:string}} fixedStar - 常に加算する改修効果(readFixedStar()の結果)。
 * @returns {Promise<void>} 計算・結果統合・描画が完了したら解決する。
 */
function runSearchParallel(N, S, slotAtMost, base, fp, tp, fixedStar) {
  const formulaIds = Array.from(
    document.querySelectorAll(".formula-cb:checked"),
  ).map((cb) => cb.value);
  const selectedFns = resolveFormulas(formulaIds);
  const starBonuses = buildStarBonuses(S, selectedFns, fixedStar, slotAtMost);
  const paths = generateExecutionPaths(AppState.items);

  const total = N + 1;
  const workerCount = Math.max(
    1,
    Math.min(navigator.hardwareConcurrency || 4, total),
  );
  const chunks = splitIntoChunks(total, workerCount);
  const payload = { starBonuses, paths, base, fp, tp };

  const tasks = chunks.map((chunk) => runWorkerChunk(chunk, payload));

  // catch() は Promise.all(tasks) の直後にだけ挟む(理由はJSDoc参照)。
  return Promise.all(tasks)
    .catch((err) => {
      console.warn(
        "Web Workerでの並列探索に失敗したため、単一スレッドでの逐次計算にフォールバックします。",
        err,
      );
      return [runSearchSequential(starBonuses, paths, N, base, fp, tp)];
    })
    .then(mergeResultsAndRender);
}

/**
 * chunk単位の結果配列(Worker経路)または単一の結果配列(フォールバック経路)を
 * AppState.results へ統合し、結果テーブルの描画・完了フィードバックまで行う。
 * runSearchParallel() の両経路(Worker並列/非並列フォールバック)から共通で呼ぶ。
 *
 * @param {object[][]} resultsPerChunk - 各区間(またはフォールバックの単一区間)の結果配列の配列。
 */
function mergeResultsAndRender(resultsPerChunk) {
  // Worker経路: Promise.all は各要素を「解決順」ではなく「渡した配列の順序」で
  // 返す仕様のため、resultsPerChunk は必ず chunks(=splitIntoChunksが返す
  // iStart昇順の区間列)と同じ順序になる。各chunk自身の内部ループもi昇順で
  // 結果を積んでいる(search-core.js の computeSearchResults 参照)。
  // フォールバック経路(runSearchSequential)も同様に単一のi昇順ループである。
  // したがって flat() した時点で全体が必ず dispX 昇順になっており、
  // 下で AppState.sort を dispX 昇順にリセットする値と既に一致しているため、
  // ここで改めて sortResults() を呼ぶ必要はない(結果件数が多いほど
  // コストの大きいO(n log n)処理を、保証済みの並び順に対して重ねて走らせない)。
  //
  // デフォルトのソートキーを x(dispXに最低保証火力|夜偵と改修効果値を加えた値)ではなく
  // dispX にしているのはこの保証を成立させるため。x は同じi(dispX)の中でも
  // 改修値の組み合わせ(starBonuses、列挙順は合計値の大小と無関係)によって
  // 前後しうるため、xを既定ソートキーにすると上記の不変条件が崩れる。
  AppState.results = resultsPerChunk.flat();

  // 探索結果セクションは常時表示だが、折りたたまれている状態で実行された場合は
  // 結果が見えないままになってしまうため展開する。
  if (document.getElementById("resultsBody").classList.contains("hidden")) {
    toggleSection("resultsBody");
  }
  document.getElementById("resultCount").textContent =
    `${AppState.results.length.toLocaleString()} 件`;

  AppState.sort = [{ col: "dispX", asc: true }];
  AppState.page = 0;
  // 前回の探索結果に対する行選択は、結果が総入れ替えになった時点で意味を失う。
  AppState.selectedRows.clear();
  AppState.selectionAnchor = null;
  renderTable();

  // 件数が前回と同じ(0件のまま等)でも「今回の実行が完了した」ことが視覚的に
  // 分かるよう、結果件数バッジと「不一致はありませんでした」メッセージを
  // 一瞬だけ強調表示する。
  flashSearchCompletion();
}

/**
 * 探索完了時のフィードバック。結果件数バッジ(#resultCount)を一瞬強調色にし、
 * 結果0件の場合に表示される「不一致はありませんでした」(#noResultsMsg、
 * 0件でない場合はDOMに存在しないため flashElement 側で無視される)も同様に強調する。
 * 探索結果の件数が前回の実行と変わらない場合でも、
 * 「今回のクリックで探索が完了した」ことをユーザーに伝えるためのフィードバック。
 *
 * 強調色は「総当たり探索を実行」ボタンと同じ bg-emp-2 に統一している
 * (Tailwind標準の green-600 等を使うと、既定の配色にない色が増えてしまい、
 * かつボタンと似て非なる緑が並んで紛らわしくなるため)。
 */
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
