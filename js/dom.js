/**
 * 反証可能火力探索 — 画面全体で使う小さなDOM操作。
 */

/**
 * ノード名・候補名などのユーザー入力は、テンプレートリテラルで `value="${...}"` の
 * ようにHTML属性値へ直接埋め込む。未エスケープのまま `"` や `<` が入ると属性や
 * タグの構造が壊れるため、埋め込む箇所では必ずこれを通すこと。
 */
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function flashElement(el, addClasses, removeClasses, durationMs = 500) {
  if (!el) return;
  el.classList.remove(...removeClasses);
  el.classList.add(...addClasses);
  setTimeout(() => {
    el.classList.remove(...addClasses);
    el.classList.add(...removeClasses);
  }, durationMs);
}

function toggleSection(bodyId) {
  const body = document.getElementById(bodyId);
  if (!body) return;
  const collapsed = body.classList.toggle("hidden");
  const chevron = document.getElementById(bodyId.replace("Body", "Chevron"));
  if (chevron) chevron.textContent = collapsed ? "▶" : "▼";
}
