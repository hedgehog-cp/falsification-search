/**
 * 反証可能火力探索 — 数値または数式を受け付ける入力欄の振る舞い(検証・増減)。
 */

const PARAM_EXPR_PLACEHOLDER = "sqrt(2)*10/3+14";

const PARAM_EXPR_HINT =
  "数値または数式 (四則演算・括弧・単項マイナス・sqrt)。例: sqrt(2)*10/3+14";

/** 増減後の値を丸める桁数。0.1 を足すたびに 1.0000000000000002 が残るのを防ぐ。 */
function decimalsOf(step) {
  return (String(step).split(".")[1] || "").length + 1;
}

function isPlainNumber(text) {
  return /^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(text.trim());
}

/**
 * input[type=number] は step 属性に反する値でも貼り付けで入力でき、読み取り側の
 * parseInt() が黙って切り捨てる。欄の表示自体を書き戻して、見えている値と探索に
 * 使う値を一致させる。
 */
function normalizeIntInput(el) {
  const min = el.min === "" ? 0 : Number(el.min);
  const n = Math.trunc(Number(el.value));
  el.value = String(Number.isFinite(n) ? Math.max(n, min) : min);
}

/**
 * 値をstateへ持たず入力欄そのものを保管場所とする欄(改修効果欄など)の検証。
 * 解釈できない入力が残ったまま探索しようとした場合は executeSearch() が
 * .input-error を見て中断する。
 */
function validateExprField(el) {
  const raw = el.value.trim();
  const result = raw === "" ? { ok: true, value: 0 } : evaluateExpression(raw);
  if (!result.ok) {
    el.classList.add("input-error");
    el.title = "数式として解釈できません。" + PARAM_EXPR_HINT;
    return false;
  }
  el.classList.remove("input-error");
  el.title = `= ${result.value}\n${PARAM_EXPR_HINT}`;
  return true;
}

function refreshStepper(el) {
  const wrap = el.parentElement;
  if (!wrap || !wrap.classList.contains("stepper-wrap")) return;
  wrap.classList.toggle("is-numeric", isPlainNumber(el.value));
}

/**
 * 数値が入っている欄を data-step ぶん増減する(Shiftで10倍、Ctrl/⌘で1/10)。
 * 数式のときは増減しない。式そのものを書き換えることになり、何を意図した値
 * だったのかが失われるため。
 */
function stepExprField(el, direction, event) {
  if (!isPlainNumber(el.value)) return;

  const baseStep = Number(el.dataset.step) || 1;
  let step = baseStep;
  if (event && event.shiftKey) step *= 10;
  if (event && (event.ctrlKey || event.metaKey)) step /= 10;

  const next = Number(el.value) + step * direction;
  el.value = String(Number(next.toFixed(decimalsOf(baseStep))));

  refreshStepper(el);
  // 欄ごとの確定処理(検証・stateへの反映)は onchange にあるため、増減も同じ経路を通す。
  el.dispatchEvent(new Event("change"));
}

function stepParamField(button, direction, event) {
  const input = button.parentElement.parentElement.querySelector("input");
  if (input) stepExprField(input, direction, event);
}
