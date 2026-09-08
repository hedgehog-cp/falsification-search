/**
 * 反証可能火力探索 — 「1. 基本攻撃力」セクションの入力欄の読み取りと、探索パターン数の概算表示。
 */

/**
 * 「1. 基本攻撃力」セクションの5入力欄(探索範囲N・改修スロット数S・最低保証火力・
 * 表示火力・表示雷装)を読み取って返す。updateEstimates() と executeSearch() が
 * 同じ5つの getElementById(...).value 読み取りを必要とするため共通化してある
 * (updateEstimatesはN・Sしか使わないが、呼び出し側で必要な分だけ分割代入すればよい)。
 *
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
 * 改修効果欄(#fixedStar)を読み取り、加算値と表示ラベルを返す。
 *
 * 改修スロットによる列挙(buildStarBonuses)と違い、この欄の値は全ての組み合わせに
 * 常に加算される。値と一緒に入力された文字列そのものをラベルとして持ち回るのは、
 * 結果テーブルの「改修効果式」に 1.5sqrt(3)+0.2*3 のように「何を足した結果か」を
 * そのまま出すため。
 *
 * 空欄は0として扱う。数式として解釈できない場合も0を返すが、その状態では
 * executeSearch() が .input-error を見て探索を中断するため、この値は使われない。
 *
 * @returns {{ val: number, label: string }} 加算値と、入力された数式そのもの
 *   (空欄・0 の場合は空文字。ラベルに足す意味がないため)。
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
 * 現在の入力値(N, S, 改修計算関数の選択状況, 共通行の候補数)から
 * 総探索パターン数を概算し、#estimateDisplay に表示する。
 *
 * 計算式は
 *   総パターン数 = (N+1) × 改修関数パターン数 × Π(共通行ごとの候補関数数)
 * である。改修関数パターン数は、各スロットが独立に「改修計算関数×★値」を選べる
 * (search-core.js の buildStarBonuses()参照)ことを踏まえ、選択中の関数数をF、
 * スロット数をSとして重複組み合わせ H(10F, S) で計算する(「1個の選択肢」が
 * 10通りの★値ではなく「関数×★値」の10F通りになるため)。「0〜S枠」を選んで
 * いる場合は k=0..S の総和になる。
 * この式は buildStarBonuses() が実際に列挙するパターン数と一致させること。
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
    starPatterns = 0;
  }

  let pathPatterns = 1;
  AppState.items.forEach((item) => {
    if (item.kind === "common")
      pathPatterns *= Math.max(1, item.candidates.length);
  });

  const total = (N + 1) * starPatterns * pathPatterns;
  document.getElementById("estimateDisplay").textContent =
    Math.round(total).toLocaleString();
}
