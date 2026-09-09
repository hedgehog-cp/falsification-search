/**
 * 反証可能火力探索 — メインスレッドとWeb Workerが共有する計算ロジック。
 *
 * 関数は postMessage で複製できないため、apply/fn を値に持つ定義とそれを使う計算は
 * 双方から同じ実体を読めるよう独立したファイルに置く(メインスレッドは
 * index.html の <script>、Workerは importScripts で読み込む)。
 */

/**
 * 改修値★1つあたりの加算量。この5候補以外を足してはならない。
 *
 * @type {Array<{ id: string, label: string, fn: (star: number) => number, applied: (star: number) => string }>}
 */
const STAR_FORMULAS = [
  {
    id: "f_1",
    label: "1.0√★",
    fn: (s) => 1.0 * Math.sqrt(s),
    applied: (s) => `1*sqrt(${s})`,
  },
  {
    id: "f_2",
    label: "1.5√★",
    fn: (s) => 1.5 * Math.sqrt(s),
    applied: (s) => `1.5*sqrt(${s})`,
  },
  {
    id: "f_3",
    label: "0.75√★",
    fn: (s) => 0.75 * Math.sqrt(s),
    applied: (s) => `0.75*sqrt(${s})`,
  },
  {
    id: "f_4",
    label: "0.2★",
    fn: (s) => 0.2 * s,
    applied: (s) => `0.2*${s}`,
  },
  {
    id: "f_5",
    label: "0.3★",
    fn: (s) => 0.3 * s,
    applied: (s) => `0.3*${s}`,
  },
];

/** 未知のidは黙って除く。 */
function resolveFormulas(formulaIds) {
  return formulaIds
    .map((id) => STAR_FORMULAS.find((f) => f.id === id))
    .filter((f) => !!f);
}

/**
 * 種別を1つ足すときは、ここと js/node-types-ui.js の NODE_TYPES_UI の両方に足す。
 * 未指定のパラメータは恒等元(a=1、b・c=0)として扱う。
 *
 * @type {Record<string, { apply: (x: number, node: object) => number }>}
 */
const NODE_TYPES = {
  linear: {
    // ?? を使うのは、明示的に指定された a=0 を恒等元1に読み替えないため。
    apply: (x, node) => x * (node.a ?? 1) + (node.b ?? 0),
  },
  softcap: {
    apply: (x, node) => {
      const cap = node.cap ?? 0;
      return x > cap ? cap + Math.sqrt(x - cap) : x;
    },
  },
  floor: {
    apply: (x) => Math.floor(x),
  },
  sqrtlinear: {
    // 負のxで √x が NaN になるのは意図どおり。xは本来非負で、負になるのは前段の
    // 指定が間違っている場合であり、0に丸めるとその誤りが結果から見えなくなる。
    apply: (x, node) =>
      x * (node.a ?? 1) + (node.b ?? 0) + (node.c ?? 0) * Math.sqrt(x),
  },
};

/**
 * 重複組み合わせ(順序なし・重複あり)の列挙。改修スロットは互いに区別されず、
 * 同じ選択肢を複数のスロットに選べるため、通常の組み合わせではこれになる。
 *
 * @template T
 * @param {T[]} arr - 選択候補。
 * @param {number} k - 選ぶ個数。
 * @returns {T[][]} 要素数は H(n,k) = C(arr.length+k-1, k)。
 */
function getStarCombinations(arr, k) {
  if (k === 0) return [[]];
  if (arr.length === 0) return [];
  const [first, ...rest] = arr;
  const withFirstAgain = getStarCombinations(arr, k - 1).map((c) => [
    first,
    ...c,
  ]);
  const withoutFirst = getStarCombinations(rest, k);
  return [...withFirstAgain, ...withoutFirst];
}

/**
 * 列挙する1個の選択肢は★値ではなく「改修計算関数と★値の組」。スロットごとに
 * 別の関数を使うパターン(1.0√1 + 0.2*3 など)も探索対象に含めるため。
 * ★は1〜10で、未改修の枠は★0ではなく「枠数を減らした組み合わせ」で表す。
 *
 * @param {number} S - 改修スロット数。
 * @param {Array<{id:string,label:string,fn:Function,applied:Function}>} selectedFns
 * @param {{val:number, label:string}} [fixedStar] - 全ての組み合わせに常に加算される分。
 * @param {boolean} [slotAtMost] - true なら 0〜S枠を列挙する。
 * @returns {Array<{val:number, label:string}>} label は "1*sqrt(1)+0.2*3" の形。
 */
function buildStarBonuses(S, selectedFns, fixedStar, slotAtMost) {
  const fixedVal = fixedStar ? fixedStar.val : 0;
  const fixedLabel = fixedStar ? fixedStar.label : "";
  const withFixed = (val, label) => ({
    val: val + fixedVal,
    label: fixedLabel ? (label ? `${fixedLabel}+${label}` : fixedLabel) : label,
  });

  const slotChoices = [];
  for (const fnObj of selectedFns) {
    for (let s = 1; s <= 10; s++) {
      slotChoices.push({ fnObj, star: s });
    }
  }

  const starBonuses = [];
  const from = slotAtMost ? 0 : S;
  for (let k = from; k <= S; k++) {
    if (k === 0) {
      // スロットを使わない場合の組み合わせは1通り。固定の改修効果だけが乗る。
      starBonuses.push(withFixed(0, fixedLabel ? "" : "0"));
      continue;
    }
    for (const combo of getStarCombinations(slotChoices, k)) {
      const sum = combo.reduce(
        (acc, choice) => acc + choice.fnObj.fn(choice.star),
        0,
      );
      const label = combo
        .map((choice) => choice.fnObj.applied(choice.star))
        .join("+");
      starBonuses.push(withFixed(sum, label));
    }
  }
  return starBonuses;
}

/** 未知の種別・null は恒等として扱う。 */
function applyFn(x, node) {
  if (!node) return x;
  const def = NODE_TYPES[node.type];
  return def ? def.apply(x, node) : x;
}

function applyPipeline(x, steps) {
  return steps.reduce((val, step) => applyFn(val, step), x);
}

/**
 * 共通行の候補ごとに分岐した、A列・B列それぞれの適用順ノード列を返す。
 *
 * softcap/floor は可換でないため、pathA/pathB は items の並び順を保たなければ
 * 計算結果そのものが変わる。再帰は末尾から処理するので、自分を先頭へ足すこと。
 *
 * @param {object[]} items - AppState.items 相当(Workerからも呼ぶため引数で受け取る)。
 * @param {number} [idx=0] - 再帰用。
 * @returns {Array<{ pathA: object[], pathB: object[], names: string[] }>}
 */
function generateExecutionPaths(items, idx = 0) {
  if (idx >= items.length) return [{ pathA: [], pathB: [], names: [] }];

  const item = items[idx];
  const sub = generateExecutionPaths(items, idx + 1);
  const res = [];

  if (item.kind === "node") {
    for (const s of sub) {
      const newA = item.col === "a" ? [item, ...s.pathA] : s.pathA;
      const newB = item.col === "b" ? [item, ...s.pathB] : s.pathB;
      res.push({ pathA: newA, pathB: newB, names: s.names });
    }
  } else if (item.kind === "common") {
    if (item.candidates.length === 0) {
      for (const s of sub) res.push(s);
    } else {
      for (const cand of item.candidates) {
        for (const s of sub) {
          res.push({
            pathA: [cand, ...s.pathA],
            pathB: [cand, ...s.pathB],
            names: [cand.name || "-", ...s.names],
          });
        }
      }
    }
  }

  return res;
}

/**
 * i∈[iStart,iEnd] の範囲で A(x)≠B(x) となる反例を計算する。
 * Worker経路とフォールバック経路が同じ実体を呼ぶことで、結果が食い違わない。
 *
 * @param {object} params
 * @param {Array<{val:number, label:string}>} params.starBonuses - buildStarBonuses()の結果。
 * @param {Array<{pathA:object[], pathB:object[], names:string[]}>} params.paths - generateExecutionPaths()の結果。
 * @param {number} params.iStart - 反復変数iの開始値(この値を含む)。
 * @param {number} params.iEnd - 反復変数iの終了値(この値を含む)。
 * @param {number} params.base - 最低保証火力|夜偵。
 * @param {number} params.fp - 表示火力。
 * @param {number} params.tp - 表示雷装。
 * @returns {object[]} 反例(dispX/starLabel/starSum/x/pathName/resA/resB/diff/
 *   floorFracA/floorFracB)の配列。
 */
function computeSearchResults({
  starBonuses,
  paths,
  iStart,
  iEnd,
  base,
  fp,
  tp,
}) {
  // 「A列パスとB列パスの末尾がともにfloorか」はxにも改修値にも依存せず、パスだけで
  // 決まる。x の全組み合わせを回す内側のループで毎回判定すると同じ判定を
  // 何十万回も繰り返すことになるため、パスごとに1回だけ解決しておく。
  //
  // 末尾のfloorを除いた前段パス(headA/headB)を持たせるのは、切り捨て量を出すために
  // 「floorに入る直前の値」が要るため。前段だけを適用して自分でMath.floor()すれば、
  // 全段適用と同じ結果(resA/resB)を得ながらパイプラインを二度走らせずに済む。
  const pathPlans = paths.map((path) => {
    const lastA = path.pathA[path.pathA.length - 1];
    const lastB = path.pathB[path.pathB.length - 1];
    const bothEndWithFloor =
      !!lastA && !!lastB && lastA.type === "floor" && lastB.type === "floor";
    return {
      path: path,
      bothEndWithFloor: bothEndWithFloor,
      headA: bothEndWithFloor ? path.pathA.slice(0, -1) : path.pathA,
      headB: bothEndWithFloor ? path.pathB.slice(0, -1) : path.pathB,
    };
  });

  const results = [];
  for (let i = iStart; i <= iEnd; i++) {
    // dispX: 表示火力 + 表示雷装 + 反復変数i の合計。ゲーム画面上で確認できる値
    // (改修効果も最低保証火力|夜偵も含まない部分)であり、結果テーブルの
    // 最左列に表示する。
    const dispX = fp + tp + i;

    for (const sb of starBonuses) {
      // x: dispX に最低保証火力|夜偵と改修効果値(sb.val)を加えた値。これが実際に
      // A(x)/B(x) の引数として適用される「探索対象火力」そのもの。
      const x = base + dispX + sb.val;

      for (const plan of pathPlans) {
        // floorFracA/floorFracB: 末尾のfloorが切り捨てた量(floor直前の値の小数部)。
        // 末尾がともにfloorでないパスでは求まらないため null とし、
        // 結果テーブル・TSVでは「-」として表示する。
        let valA;
        let valB;
        let floorFracA = null;
        let floorFracB = null;
        if (plan.bothEndWithFloor) {
          const preA = applyPipeline(x, plan.headA);
          const preB = applyPipeline(x, plan.headB);
          valA = Math.floor(preA);
          valB = Math.floor(preB);
          floorFracA = preA - valA;
          floorFracB = preB - valB;
        } else {
          valA = applyPipeline(x, plan.path.pathA);
          valB = applyPipeline(x, plan.path.pathB);
        }

        if (Math.abs(valA - valB) > 1e-9) {
          results.push({
            dispX: dispX,
            starLabel: sb.label,
            starSum: sb.val,
            x: x,
            pathName: plan.path.names.join(" / ") || "-",
            resA: valA,
            resB: valB,
            diff: valA - valB,
            floorFracA: floorFracA,
            floorFracB: floorFracB,
          });
        }
      }
    }
  }
  return results;
}
