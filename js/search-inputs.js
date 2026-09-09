/**
 * 反証可能火力探索 — 「1. 基本攻撃力」セクションの入力欄の読み取りと、探索パターン数の概算表示。
 */

/**
 * @returns {{ N: number, S: number, slotAtMost: boolean, base: number, fp: number,
 *   tp: number, fixedStar: {val: number, label: string} }}
 */
function readBaseInputs() {
  return {
    N: parseInt(document.getElementById("rangeN").value) || 0,
    ...readSlotSelection(),
    base: parseInt(document.getElementById("baseVal").value) || 0,
    fp: parseInt(document.getElementById("fpVal").value) || 0,
    tp: parseInt(document.getElementById("tpVal").value) || 0,
    fixedStar: readFixedStar(),
  };
}

/**
 * 改修スロット数の選択(#slotS)を読み取る。
 *
 * 選択肢には「ちょうどS枠」(値 "2" など)と「0〜S枠」(値 "0-2" など)がある。
 * 後者は、改修されていない枠が混じる可能性を含めて探索したい場合に使う
 * (★の下限が1のため、未改修の枠は「枠数を減らす」ことでしか表せない)。
 *
 * @returns {{ S: number, slotAtMost: boolean }} 枠数の上限と、それ以下も含めるか。
 */
function readSlotSelection() {
  const raw = document.getElementById("slotS").value;
  const atMost = String(raw).startsWith("0-");
  return {
    S: parseInt(atMost ? String(raw).slice(2) : raw) || 0,
    slotAtMost: atMost,
  };
}

/**
 * スロットによる列挙と違い、この値は全ての組み合わせへ常に加算される。入力された
 * 文字列をラベルとして持ち回るのは、結果テーブルの「改修効果式」に
 * 1.5sqrt(3)+0.2*3 のように何を足した結果かをそのまま出すため。
 *
 * 解釈できない入力では0を返すが、その状態では executeSearch() が .input-error を
 * 見て探索を中断するため、この値は使われない。
 *
 * @returns {{ val: number, label: string }} 空欄・0 のときラベルは空文字。
 */
function readFixedStar() {
  const el = document.getElementById("fixedStar");
  if (!el) return { val: 0, label: "" };

  const raw = el.value.trim();
  if (raw === "") return { val: 0, label: "" };

  const result = evaluateExpression(raw);
  if (!result.ok || result.value === 0) {
    return { val: result.ok ? result.value : 0, label: "" };
  }
  return { val: result.value, label: raw };
}

/**
 *   総パターン数 = (N+1) × 改修効果のパターン数 × Π(共通行ごとの候補数)
 *
 * 改修効果のパターン数は、選択中の改修計算関数の数をFとして重複組み合わせ
 * H(10F, S)。1個の選択肢が★値の10通りではなく「関数×★値」の10F通りになるのは、
 * スロットごとに関数と★値を独立に選べるため(starBonusSequence()参照)。
 * 「0〜S枠」なら k=0..S の総和。
 *
 * この式は starBonusSequence() が実際に列挙する数と必ず一致させること。
 *
 * @returns {number} 総パターン数。表示と判定で必ず同じ値を使うため、呼び出し側は
 *   表示された文字列を読み戻さずこの戻り値を使うこと。
 */
function updateEstimates() {
  const { N, S, slotAtMost } = readBaseInputs();
  const fCheckedCount = document.querySelectorAll(".formula-cb:checked").length;

  let starPatterns = 1;
  if (S > 0 && fCheckedCount > 0) {
    // H(10F, k) = C(10F+k-1, k) を漸化式 h *= (10F+i-1)/i (i=1..k) で計算する。
    // 「0〜S枠」を選んでいる場合は k=0..S の総和(k=0 は改修なしの1通り)。
    const n = 10 * fCheckedCount;
    let h = 1;
    let sum = 1;
    for (let k = 1; k <= S; k++) {
      h = (h * (n + k - 1)) / k;
      sum += h;
    }
    starPatterns = slotAtMost ? sum : h;
  } else if (S > 0 && fCheckedCount === 0) {
    // 選択肢が無いので1枠以上は組めない。「0〜S枠」なら0枠の1通りだけが残る。
    starPatterns = slotAtMost ? 1 : 0;
  }

  let pathPatterns = 1;
  AppState.items.forEach((item) => {
    if (item.kind === "common")
      pathPatterns *= Math.max(1, item.candidates.length);
  });

  const total = (N + 1) * starPatterns * pathPatterns;
  document.getElementById("estimateDisplay").textContent =
    Math.round(total).toLocaleString();
  return total;
}
