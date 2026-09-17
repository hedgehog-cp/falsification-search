/**
 * 反証可能火力探索 — メインスレッドとWeb Workerが共有する計算ロジック。
 *
 * 関数は postMessage で複製できないため、apply/fn を値に持つ定義とそれを使う計算は
 * 双方から同じ実体を読めるよう独立したファイルに置く(メインスレッドは
 * index.html の <script>、Workerは importScripts で読み込む)。
 */

/**
 * 改修値★1つあたりの加算量。ここに無いものを足してはならない。
 *
 * 並び順は画面の選択欄と組み合わせの列挙順になる。idは構成JSONに保存されるため、
 * 並べ替えても振り直さないこと。
 *
 * @type {Array<{ id: string, label: string, fn: (star: number) => number, applied: (star: number) => string }>}
 */
const STAR_FORMULAS = [
  {
    id: "f_3",
    label: "0.75√★",
    fn: (s) => 0.75 * Math.sqrt(s),
    applied: (s) => `0.75*sqrt(${s})`,
  },
  {
    id: "f_1",
    label: "1.0√★",
    fn: (s) => 1.0 * Math.sqrt(s),
    applied: (s) => `1*sqrt(${s})`,
  },
  {
    id: "f_6",
    label: "1.2√★",
    fn: (s) => 1.2 * Math.sqrt(s),
    applied: (s) => `1.2*sqrt(${s})`,
  },
  {
    id: "f_2",
    label: "1.5√★",
    fn: (s) => 1.5 * Math.sqrt(s),
    applied: (s) => `1.5*sqrt(${s})`,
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
 * 改修効果の全組み合わせを1件ずつ返す。配列に展開しないのは、改修計算関数を5つ
 * 選んで6枠を指定すると 2900万通りになり、組み立てただけでメモリが尽きるため。
 *
 * 列挙する1個の選択肢は★値ではなく「改修計算関数と★値の組」。スロットごとに
 * 別の関数を使うパターン(1.0√1 + 0.2*3 など)も探索対象に含めるため。
 * スロットは互いに区別されず同じ選択肢を複数回選べるので、組み合わせは重複組み合わせ
 * H(10F, k) になる。★は1〜10で、未改修の枠は★0ではなく「枠数を減らした組み合わせ」。
 *
 * 合計値とラベルは組み合わせを配列に組んでから求めるのではなく、再帰の途中で
 * 積み上げる。丸めを一切行わない設計のため、加算の結合順そのものが結果の一部であり、
 * ここで積む順序は必ずラベルの並び順と一致していなければならない。
 *
 * @param {number} S - 改修スロット数。
 * @param {Array<{id:string,label:string,fn:Function,applied:Function}>} selectedFns
 * @param {{val:number, label:string}} [fixedStar] - 全ての組み合わせに常に加算される分。
 * @param {boolean} [slotAtMost] - true なら 0〜S枠を列挙する。
 * @returns {Generator<{val:number, label:string}>} label は "1*sqrt(1)+0.2*3" の形。
 */
function* starBonusSequence(S, selectedFns, fixedStar, slotAtMost) {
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

  function* combinations(k, start, sum, label) {
    if (k === 0) {
      yield withFixed(sum, label);
      return;
    }
    for (let i = start; i < slotChoices.length; i++) {
      const { fnObj, star } = slotChoices[i];
      const applied = fnObj.applied(star);
      yield* combinations(
        k - 1,
        i,
        sum + fnObj.fn(star),
        label ? label + "+" + applied : applied,
      );
    }
  }

  const from = slotAtMost ? 0 : S;
  for (let k = from; k <= S; k++) {
    if (k === 0) {
      // スロットを使わない場合の組み合わせは1通り。固定の改修効果だけが乗る。
      yield withFixed(0, fixedLabel ? "" : "0");
      continue;
    }
    yield* combinations(k, 0, 0, "");
  }
}

/**
 * Workerへは関数を渡せないため、改修効果の列挙は「どう列挙するか」を表す値だけを
 * 渡し、受け取った側で組み立てる。
 *
 * @param {{S: number, formulaIds: string[], fixedStar: {val:number,label:string},
 *   slotAtMost: boolean}} spec
 */
function starBonusesFromSpec(spec) {
  return starBonusSequence(
    spec.S,
    resolveFormulas(spec.formulaIds),
    spec.fixedStar,
    spec.slotAtMost,
  );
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
  } else if (item.kind === "axisSlot") {
    // ピボット表示の軸に選ばれた共通行。候補ごとに分岐させず、位置だけを保った
    // 差し込み口としてA列・B列の双方へ入れる(generateAxisPathGroups()が後から
    // 候補で置き換える)。
    for (const s of sub) {
      res.push({
        pathA: [item, ...s.pathA],
        pathB: [item, ...s.pathB],
        names: s.names,
      });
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
 * A(x) と B(x) を「異なる」とみなす差の下限。明細表示の反例判定とピボット表示の
 * 一致判定は必ず同じ値を使うこと。
 */
const DIFF_EPSILON = 1e-9;

/**
 * A列パス・B列パスの組から、x を与えれば評価できる計算プランを作る。
 *
 * 「末尾がともにfloorか」はxにも改修値にも依存せずパスだけで決まる。内側のループで
 * 毎回判定すると同じ判定を何十万回も繰り返すため、パスごとに1回だけ解決しておく。
 *
 * 末尾のfloorを除いた前段(headA/headB)を持たせるのは、切り捨て量を出すために
 * 「floorに入る直前の値」が要るため。前段だけを適用して自分でMath.floor()すれば、
 * 全段適用と同じ結果を得ながらパイプラインを二度走らせずに済む。
 */
function makePathPlan(pathA, pathB) {
  const lastA = pathA[pathA.length - 1];
  const lastB = pathB[pathB.length - 1];
  const bothEndWithFloor =
    !!lastA && !!lastB && lastA.type === "floor" && lastB.type === "floor";
  return {
    pathA: pathA,
    pathB: pathB,
    bothEndWithFloor: bothEndWithFloor,
    headA: bothEndWithFloor ? pathA.slice(0, -1) : pathA,
    headB: bothEndWithFloor ? pathB.slice(0, -1) : pathB,
  };
}

/**
 * 計算プランに x を通し、A(x)・B(x)・その差・切り捨て量を返す。
 *
 * floorFracA/floorFracB は末尾のfloorが切り捨てた量。末尾がともにfloorでない
 * パスでは求まらないため null とする。
 *
 * 明細表示とピボット表示の双方から呼ぶ唯一の評価点。両者で結果が食い違わない
 * ようにするため、ここ以外でパイプラインを適用しないこと。
 */
function evaluatePathPlan(x, plan) {
  if (plan.bothEndWithFloor) {
    const preA = applyPipeline(x, plan.headA);
    const preB = applyPipeline(x, plan.headB);
    const resA = Math.floor(preA);
    const resB = Math.floor(preB);
    return {
      resA: resA,
      resB: resB,
      diff: resA - resB,
      floorFracA: preA - resA,
      floorFracB: preB - resB,
    };
  }
  const resA = applyPipeline(x, plan.pathA);
  const resB = applyPipeline(x, plan.pathB);
  return {
    resA: resA,
    resB: resB,
    diff: resA - resB,
    floorFracA: null,
    floorFracB: null,
  };
}

/**
 * 共通行を1つ「軸」に選び、その候補ごとの適用順パスを束ねた分岐パターンを返す。
 *
 * generateExecutionPaths() は全ての共通行を直積で展開して「1分岐=1パス」にするが、
 * ピボット表示では「軸以外の分岐は行を分け、軸の候補だけは同じ行の列に並べる」
 * 必要がある。そこで軸の共通行は分岐させず差し込み口(kind:"axisSlot")として
 * 展開し、その後で候補ごとに置き換える。
 *
 * 適用順序(softcap/floorは可換でない)を保つため、候補の差し込み位置は元の共通行が
 * あった位置と同じでなければならない。展開後に候補を末尾へ足すのではなく、
 * 差し込み口をその場で置き換えているのはこのため。
 *
 * @returns {?{candidateNames: string[], groups: Array<{names: string[],
 *   variants: Array<{pathA: object[], pathB: object[]}>}>}} 軸として使えない
 *   (共通行でない、候補が0件、idが無い)場合は null。
 */
function generateAxisPathGroups(items, axisId) {
  const axisItem = items.find(
    (it) =>
      it.kind === "common" && it.id === axisId && it.candidates.length > 0,
  );
  if (!axisItem) return null;

  const slotted = items.map((it) =>
    it === axisItem ? { kind: "axisSlot", id: axisItem.id } : it,
  );
  const restPaths = generateExecutionPaths(slotted);
  const fillSlot = (steps, cand) =>
    steps.map((step) => (step.kind === "axisSlot" ? cand : step));

  return {
    candidateNames: axisItem.candidates.map((c) => c.name || "-"),
    groups: restPaths.map((p) => ({
      names: p.names,
      variants: axisItem.candidates.map((cand) => ({
        pathA: fillSlot(p.pathA, cand),
        pathB: fillSlot(p.pathB, cand),
      })),
    })),
  };
}

/**
 * i∈[iStart,iEnd] の範囲で A(x)≠B(x) となる反例を計算する。
 * Worker経路とフォールバック経路が同じ実体を呼ぶことで、結果が食い違わない。
 *
 * 改修効果は反復変数iより外側で回す。列挙を配列に持たないため、iごとに列挙を
 * やり直すと同じ組み合わせを何度も生成し直すことになる。この順序では結果がdispX昇順
 * では出てこないので、呼び出し側で並べ替えること(mergeResultsAndRender()参照)。
 *
 * @param {object} params
 * @param {Iterable<{val:number, label:string}>} params.starBonuses - 改修効果の列挙。
 *   配列でも starBonusSequence() のジェネレータでもよい。
 * @param {Array<{pathA:object[], pathB:object[], names:string[]}>} params.paths - generateExecutionPaths()の結果。
 * @param {number} params.iStart - 反復変数iの開始値(この値を含む)。
 * @param {number} params.iEnd - 反復変数iの終了値(この値を含む)。
 * @param {number} params.base - 最低保証火力|夜偵。
 * @param {number} params.fp - 表示火力。
 * @param {number} params.tp - 表示雷装。
 * @param {number} [params.limit] - 保持する反例の上限。超えた分は数えるだけで捨てる。
 * @returns {{results: object[], total: number}} results は反例(dispX/starLabel/
 *   starSum/x/pathName/resA/resB/diff/floorFracA/floorFracB)の配列で、上限で
 *   打ち切られることがある。total は打ち切りに関係なく見つかった総数。
 */
function computeSearchResults({
  starBonuses,
  paths,
  iStart,
  iEnd,
  base,
  fp,
  tp,
  limit = Infinity,
}) {
  // 「A列パスとB列パスの末尾がともにfloorか」はxにも改修値にも依存せず、パスだけで
  // 決まる。x の全組み合わせを回す内側のループで毎回判定すると同じ判定を
  // 何十万回も繰り返すことになるため、パスごとに1回だけ解決しておく。
  //
  // 末尾のfloorを除いた前段パス(headA/headB)を持たせるのは、切り捨て量を出すために
  // 「floorに入る直前の値」が要るため。前段だけを適用して自分でMath.floor()すれば、
  // 全段適用と同じ結果(resA/resB)を得ながらパイプラインを二度走らせずに済む。
  const pathPlans = paths.map((path) => makePathPlan(path.pathA, path.pathB));

  const results = [];
  let total = 0;
  for (const sb of starBonuses) {
    for (let i = iStart; i <= iEnd; i++) {
      // dispX: 表示火力 + 表示雷装 + 反復変数i の合計。ゲーム画面上で確認できる値
      // (改修効果も最低保証火力|夜偵も含まない部分)であり、結果テーブルの
      // 最左列に表示する。
      const dispX = fp + tp + i;
      // x: dispX に最低保証火力|夜偵と改修効果値(sb.val)を加えた値。これが実際に
      // A(x)/B(x) の引数として適用される「探索対象火力」そのもの。
      const x = base + dispX + sb.val;

      for (let p = 0; p < pathPlans.length; p++) {
        const cell = evaluatePathPlan(x, pathPlans[p]);
        if (Math.abs(cell.diff) <= DIFF_EPSILON) continue;

        total++;
        if (results.length >= limit) continue;
        results.push({
          dispX: dispX,
          starLabel: sb.label,
          starSum: sb.val,
          x: x,
          pathName: paths[p].names.join(" / ") || "-",
          resA: cell.resA,
          resB: cell.resB,
          diff: cell.diff,
          floorFracA: cell.floorFracA,
          floorFracB: cell.floorFracB,
        });
      }
    }
  }
  return { results: results, total: total };
}

/**
 * ピボット表示用の反例計算。軸に選んだ共通行の候補を「列」として横に並べる。
 *
 * 明細表示が「1分岐=1行」で反例だけを積むのに対し、こちらは「軸以外の分岐 × x =
 * 1行」とし、その行に軸の候補ごとのセルを全て(反例でないものも)持たせる。
 * ピボット表では「この候補では一致した」ことも示す必要があり、それは反例だけを
 * 集めた結果からは復元できないため。
 *
 * 行を積む条件は明細表示と同じで、候補のうち1つでも反例になった場合のみ。
 * パイプラインの評価回数は明細表示と変わらない。
 *
 * @param {Array<{names:string[], variants:Array<{pathA:object[], pathB:object[]}>}>}
 *   params.pathGroups - generateAxisPathGroups() の groups。
 * @returns {{results: object[], total: number}} results の各行は
 *   dispX/starLabel/starSum/x/restPathName/cells。cells は軸の候補と同じ並び順。
 */
function computePivotSearchResults({
  starBonuses,
  pathGroups,
  iStart,
  iEnd,
  base,
  fp,
  tp,
  limit = Infinity,
}) {
  const groupPlans = pathGroups.map((group) => ({
    names: group.names,
    plans: group.variants.map((v) => makePathPlan(v.pathA, v.pathB)),
  }));

  const results = [];
  let total = 0;
  for (const sb of starBonuses) {
    for (let i = iStart; i <= iEnd; i++) {
      const dispX = fp + tp + i;
      const x = base + dispX + sb.val;

      for (const group of groupPlans) {
        const cells = group.plans.map((plan) => evaluatePathPlan(x, plan));
        if (!cells.some((c) => Math.abs(c.diff) > DIFF_EPSILON)) continue;

        total++;
        if (results.length >= limit) continue;
        results.push({
          dispX: dispX,
          starLabel: sb.label,
          starSum: sb.val,
          x: x,
          restPathName: group.names.join(" / ") || "-",
          cells: cells,
        });
      }
    }
  }
  return { results: results, total: total };
}

/**
 * Workerと逐次フォールバックが共有する、1区間ぶんの探索の入口。戻り値の形を
 * 経路ごとに組み立てると片方だけが食い違うため、どちらもこの関数の結果をそのまま使う。
 *
 * @param {{ starSpec: object, paths?: object[], pathGroups?: object[],
 *   iStart: number, iEnd: number, base: number, fp: number, tp: number,
 *   limit: number }} request - pathGroups があればピボット表示、無ければ明細表示。
 * @returns {{ results: object[], total: number }}
 */
function computeSearchChunk({
  starSpec,
  paths,
  pathGroups,
  iStart,
  iEnd,
  base,
  fp,
  tp,
  limit,
}) {
  const common = {
    starBonuses: starBonusesFromSpec(starSpec),
    iStart,
    iEnd,
    base,
    fp,
    tp,
    limit,
  };
  return pathGroups
    ? computePivotSearchResults({ ...common, pathGroups })
    : computeSearchResults({ ...common, paths });
}
