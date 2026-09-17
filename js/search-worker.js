/**
 * 反証可能火力探索 — 探索を担うWeb Worker。
 *
 * 計算本体は、Workerが使えない環境(file://で直接開いた場合など)の
 * フォールバック経路とも共有するため js/search-core.js にある。
 */
importScripts("search-core.js");

self.onmessage = (e) => self.postMessage(computeSearchChunk(e.data));
