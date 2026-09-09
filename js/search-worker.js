/**
 * 反証可能火力探索 — 探索を担うWeb Worker。
 *
 * 計算ループ本体は、Workerが使えない環境(file://で直接開いた場合など)の
 * フォールバック経路とも共有するため js/search-core.js にある。
 * 区間に依存しない paths はメインスレッドで組み立てたものを受け取る。
 * 改修効果は数千万件になりうるので、展開済みの配列ではなく仕様を受け取って
 * ここで組み立てる。
 */
importScripts("search-core.js");

self.onmessage = (e) => {
  const { starSpec, paths, pathGroups, iStart, iEnd, base, fp, tp, limit } =
    e.data;
  // pathGroups が来ていればピボット表示、来ていなければ明細表示。どちらを使うかは
  // メインスレッドが軸の選択状態から決め、対応する片方だけを送ってくる。
  const common = {
    starBonuses: starBonusesFromSpec(starSpec),
    iStart,
    iEnd,
    base,
    fp,
    tp,
    limit,
  };
  self.postMessage(
    pathGroups
      ? computePivotSearchResults({ ...common, pathGroups })
      : computeSearchResults({ ...common, paths }),
  );
};
