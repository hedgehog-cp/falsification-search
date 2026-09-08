/**
 * 反証可能火力探索 — 画面全体で使う小さなDOM操作。
 */

/**
 * 文字列をHTML属性値として安全に埋め込めるようエスケープする。
 *
 * ノード名・候補名などのユーザー入力はテンプレートリテラルで
 * `value="${...}"` のようにHTML属性値へ直接埋め込んでいるため、
 * 未エスケープのまま `"` や `<` を含む文字列が入ると属性やタグの構造が壊れる。
 * ユーザー入力をHTML属性値へ埋め込む箇所では必ずこの関数を通すこと。
 *
 * @param {*} str - エスケープ対象の値 (文字列以外は String() で文字列化される)。
 * @returns {string} HTML属性値として安全な文字列。
 */
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * 要素のクラスを一瞬だけ入れ替えて元に戻す、汎用の「フラッシュ」演出。
 *
 * @param {?Element} el - 対象要素 (null の場合は何もしない。存在しない場合があるため)。
 * @param {string[]} addClasses - フラッシュ中に追加するクラス。
 * @param {string[]} removeClasses - フラッシュ中に取り除く(終了後に戻す)クラス。
 * @param {number} [durationMs=500] - フラッシュを維持する時間(ミリ秒)。
 */
function flashElement(el, addClasses, removeClasses, durationMs = 500) {
  if (!el) return;
  el.classList.remove(...removeClasses);
  el.classList.add(...addClasses);
  setTimeout(() => {
    el.classList.remove(...addClasses);
    el.classList.add(...removeClasses);
  }, durationMs);
}

/**
 * 各セクションの折りたたみ/展開を切り替える。
 * bodyId で指定した要素の hidden クラスをトグルし、対応するシェブロンアイコン
 * (id は bodyId の末尾 "Body" を "Chevron" に置き換えたもの) の向きを合わせて更新する。
 * セクション見出し行の onclick から呼び出される。
 *
 * @param {string} bodyId - 折りたたみ対象のコンテンツ要素のid。
 */
function toggleSection(bodyId) {
  const body = document.getElementById(bodyId);
  if (!body) return;
  const collapsed = body.classList.toggle("hidden");
  const chevron = document.getElementById(bodyId.replace("Body", "Chevron"));
  if (chevron) chevron.textContent = collapsed ? "▶" : "▼";
}
