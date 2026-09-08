/**
 * 反証可能火力探索 — 数値または数式を受け付ける入力欄の振る舞い(検証・増減)。
 */

/** パラメータ入力欄(a/b/cap)のplaceholderに出す数式の記入例。 */
const PARAM_EXPR_PLACEHOLDER = "sqrt(2)*10/3+14";

/** パラメータ入力欄(a/b/cap)のtitle(ホバー時のツールチップ)に出す文法の説明。 */
const PARAM_EXPR_HINT =
  "数値または数式 (四則演算・括弧・単項マイナス・sqrt)。例: sqrt(2)*10/3+14";

// STAR_FORMULAS の定義本体は search-core.js を参照(ファイル先頭コメント参照)。

/**
 * 文字列が「数式ではない、そのままの数値」かどうかを判定する。
 *
 * 増減(スピン)は数値のときだけ効かせる。sqrt(2)*10/3+14 のような数式を増減すると
 * 式そのものを書き換えることになり、何を意図した値だったのかが失われるため。
 *
 * @param {string} text - 入力欄の文字列。
 * @returns {boolean}
 */
function isPlainNumber(text) {
  return /^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(text.trim());
}

/**
 * 整数入力欄(最低保証火力|夜偵・表示火力・表示雷装)の値を整数に正規化する。
 *
 * これらの値は整数のみを扱う。input[type=number] は step 属性に反する値でも
 * 貼り付け等で入力でき、readBaseInputs() の parseInt() が黙って切り捨てるため、
 * 入力確定時に欄の表示自体を整数(かつ min 属性以上)へ書き戻して、
 * 表示値と探索に使う値を一致させる。
 *
 * @param {HTMLInputElement} el - 対象の入力欄。
 */
function normalizeIntInput(el) {
  const min = el.min === "" ? 0 : Number(el.min);
  const n = Math.trunc(Number(el.value));
  el.value = String(Number.isFinite(n) ? Math.max(n, min) : min);
}

/**
 * 数式を受け付ける入力欄の内容を検証し、解釈できなければ赤枠にする。
 *
 * パイプラインのパラメータ欄(updateParam)と違い、値を state へ持たずに入力欄
 * そのものを唯一の保管場所とする欄(基本攻撃力セクションの改修効果欄など)向け。
 * 値は読み取り時(readBaseInputs)に評価する。
 *
 * 解釈できない入力が残ったまま探索を実行しようとした場合は executeSearch() が
 * .input-error を検出して中断する。
 *
 * @param {HTMLInputElement} el - 対象の入力欄。
 * @returns {boolean} 数式として解釈できれば true。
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

/**
 * 入力欄の値が数値かどうかに応じて、増減ボタンの表示を切り替える。
 * 入力のたび(oninput)と、欄を作り直したときに呼ぶ。
 *
 * @param {HTMLInputElement} el - 対象の入力欄。
 */
function refreshStepper(el) {
  const wrap = el.parentElement;
  if (!wrap || !wrap.classList.contains("stepper-wrap")) return;
  wrap.classList.toggle("is-numeric", isPlainNumber(el.value));
}

/**
 * 数値が入っている入力欄の値を1段階増減する(▲▼ボタン・↑↓キーから呼ばれる)。
 *
 * 増減幅は欄ごとに data-step で持たせる(倍率のように細かく動かしたい欄と、
 * cap のように整数で足りる欄とで適した幅が違うため)。Shiftで10倍、Ctrl/⌘で1/10に
 * 切り替えられる。増減後は data-step の桁数に丸める。0.1+0.2 の類の誤差が
 * 積み上がって 1.0000000000000002 のような値が欄に残るのを防ぐため。
 *
 * 値が数式のときは何もしない(isPlainNumber()参照)。
 *
 * @param {HTMLInputElement} el - 対象の入力欄。
 * @param {number} direction - +1 で増加、-1 で減少。
 * @param {{shiftKey: boolean, ctrlKey: boolean, metaKey: boolean}} [event] - 修飾キーの判定に使う。
 */
function stepExprField(el, direction, event) {
  if (!isPlainNumber(el.value)) return;

  const baseStep = Number(el.dataset.step) || 1;
  let step = baseStep;
  if (event && event.shiftKey) step *= 10;
  if (event && (event.ctrlKey || event.metaKey)) step /= 10;

  const decimals = (String(baseStep).split(".")[1] || "").length + 1;
  const next = Number(el.value) + step * direction;
  el.value = String(Number(next.toFixed(decimals)));

  refreshStepper(el);
  // 欄ごとの確定処理(数式の検証・stateへの反映)は onchange 側にあるので、
  // 増減でも同じ経路を通す。
  el.dispatchEvent(new Event("change"));
}

/**
 * 増減ボタンから、同じ入れ物の中の入力欄を増減する。
 *
 * @param {HTMLElement} button - 押された▲▼ボタン。
 * @param {number} direction - +1 で増加、-1 で減少。
 * @param {MouseEvent} event - 修飾キーの判定に使う。
 */
function stepParamField(button, direction, event) {
  const input = button.parentElement.parentElement.querySelector("input");
  if (input) stepExprField(input, direction, event);
}
