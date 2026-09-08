/**
 * 反証可能火力探索 — 探索を担うWeb Worker。
 *
 * 計算ループ本体は、Workerが使えない環境(file://で直接開いた場合など)の
 * フォールバック経路とも共有するため js/search-core.js にある。
 * 区間に依存しない starBonuses/paths はメインスレッドで組み立てたものを受け取る。
 */
importScripts("search-core.js");

self.onmessage = (e) => {
  const { starBonuses, paths, iStart, iEnd, base, fp, tp } = e.data;
  const results = computeSearchResults({
    starBonuses,
    paths,
    iStart,
    iEnd,
    base,
    fp,
    tp,
  });
  self.postMessage({ results });
};
