/**
 * 反証可能火力探索 — メインスレッドとWeb Worker(search-worker.js)の両方から
 * 共有される計算ロジック。
 *
 * 総当たり探索(runSearchParallel、falsification-search.js参照)は複数の
 * Web Workerに分割して並列実行するが、Workerはメインスレッドの関数・クロージャを
 * 直接参照できない(postMessageで運べるのは構造化複製可能なデータのみで、
 * 関数は複製できない)。そのため NODE_TYPES/STAR_FORMULAS のように apply/fn 等の
 * 関数を値として持つ定義や、それらに依存する計算関数は、メインスレッド用ファイル
 * (falsification-search.js)とワーカー用ファイル(search-worker.js)の双方から
 * 同一の実体を読み込めるよう、この独立したファイルに切り出してある。
 *
 * 読み込み方法:
 *   - メインスレッド: index.html で <script src="search-core.js"> を
 *     falsification-search.js より先に読み込み、以下の定義をグローバル変数・
 *     グローバル関数として共有する。
 *   - Worker: search-worker.js の先頭で importScripts('search-core.js') する
 *     (Workerには <script> タグの代わりにこの仕組みを使う)。
 */

/**
 * 改修計算関数候補。
 *
 * 各候補は「改修値★を1つ受け取り、その改修値による加算量を返す関数」を表す。
 * 「改修計算関数は提示された選択肢候補のみから構成する」という制約に従い、
 * この5候補 (1.0√★, 1.5√★, 0.75√★, 0.2★, 0.3★) 以外を独自に追加してはならない。
 *
 * label は MathJax等による描画を介さないプレーンテキスト(★を含む)として持つ。
 * 「描画処理は必要最小限に留める」という方針による。
 *
 * applied は「実際に★値を代入した計算式」を人が読める記法(例: "1*sqrt(1)")で
 * 返す関数で、結果テーブルの「改修効果式」列の表示(buildStarBonuses()参照)に使う。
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

/**
 * 改修計算関数のid配列から、対応する STAR_FORMULAS のサブセットを解決する。
 * 存在しないid(該当なし)は結果から除外する。
 *
 * postMessageでは関数を含む STAR_FORMULAS そのものではなくid配列だけを
 * メインスレッド↔Worker間でやり取りするため、双方がこの関数で同じ手順で
 * 復元できるようにしてある。
 *
 * @param {string[]} formulaIds - 選択中の改修計算関数のid配列。
 * @returns {Array<{id:string,label:string,fn:Function,applied:Function}>}
 */
function resolveFormulas(formulaIds) {
  return formulaIds
    .map((id) => STAR_FORMULAS.find((f) => f.id === id))
    .filter((f) => !!f);
}

/**
 * 補正ステップの種別ごとの計算ロジックを1箇所に集約したレジストリ。
 * apply(値xにこの補正を適用した結果を返す。applyFnから呼ばれる)のみを持つ。
 *
 * Workerが必要とするのは apply だけなので、ここには apply のみを置く。
 * 種別ごとのUI関心事(<select>の選択肢・パラメータ入力欄・種別変更時の
 * デフォルト値リセット)は falsification-search.js の NODE_TYPES_UI が持つ。
 * 種別キーは両者で対応させてあり、UI側の呼び出し元は NODE_TYPES_UI[type] を見る。
 * 新しい種別を追加するときは、この2箇所の両方に足す必要がある。
 *
 * @type {Record<string, { apply: (x: number, node: object) => number }>}
 */
const NODE_TYPES = {
  linear: {
    // 補正は加算(x+a+b)ではなく乗算(xa+b)として計算する。
    // a は倍率(交戦形態補正の 1.2/1.0/0.8/0.6 等)、b は加算項。
    //
    // a が未定義のノード(他種別からの変更途中など)は乗算の恒等元 1 として扱う。
    // ここで `node.a || 0` としないのは、0 に落とすと値そのものが消えてしまう上に、
    // 「値を0にする補正」として明示的に指定された a=0 まで巻き込んで
    // 1 に読み替えてしまうため(`??` は undefined/null のときだけ既定値を使う)。
    apply: (x, node) => x * (node.a ?? 1) + (node.b ?? 0),
  },
  softcap: {
    apply: (x, node) =>
      x > (node.cap || 0) ? node.cap + Math.sqrt(x - node.cap) : x,
  },
  floor: {
    apply: (x) => Math.floor(x),
  },
  sqrtlinear: {
    // linear(xa+b)に平方根の項(c√x)を足した形。a・b の意味は linear と同じで、
    // a は倍率、b は加算項、c が √x の係数である。
    // linear と softcap(cap+√(x-cap))のどの組み合わせでも書けないため
    // 独立した種別にしてある。
    //
    // 未定義パラメータの既定値も linear に合わせ、a は乗算の恒等元 1、
    // b・c は加算の恒等元 0 として扱う。
    //
    // x が負の場合 √x は NaN になるが、ここで Math.max(x, 0) 等に丸めない。
    // 探索対象の x は最低保証火力・表示火力・表示雷装の合計であり本来非負で、
    // 負になるのは前段の補正の指定自体が意図と違っている場合である。黙って
    // 0 に読み替えると、その誤りが結果テーブル上で見えなくなる。
    apply: (x, node) =>
      x * (node.a ?? 1) + (node.b ?? 0) + (node.c ?? 0) * Math.sqrt(x),
  },
};

/**
 * 汎用的な重複組み合わせ(multiset combination)の列挙。「改修スロットに割り当てる
 * 選択肢」を、要素の型を問わず arr から k 個(重複あり・順序なし)選ぶ全パターンを返す。
 * 返す組み合わせの総数は必ず H(n,k) = C(n+k-1, k) (n = arr.length) に一致する。
 *
 * 改修スロットは互いに区別されず(順序を持たない)、かつ同じ選択肢を複数スロットに
 * 重複して選べる(例: S=2 で 同じ選択肢を2スロットとも選ぶ、という組み合わせも有効)。
 * そのため候補配列から k個を選ぶ際、通常の組み合わせ(重複なし)ではなく
 * 「同じ要素を選び直してよい」重複組み合わせで列挙する必要がある。
 *
 * 呼び出し側(buildStarBonuses())では、arr に「(改修計算関数, ★値)のペア」を渡すことで、
 * 「スロットごとに異なる改修計算関数を使う」パターンも含めて列挙している。
 *
 * 実装は「先頭要素をもう一度選ぶ(同じ配列に留まる)」か「先頭要素を諦めて
 * 残りの配列に進む」かの二択を再帰的に試す標準的な重複組み合わせ列挙法。
 *
 * @template T
 * @param {T[]} arr - 選択候補の配列。
 * @param {number} k - 選ぶ個数 (改修スロット数 S)。
 * @returns {T[][]} 長さkの組み合わせの配列。要素数は必ず C(arr.length+k-1, k)。
 */
function getStarCombinations(arr, k) {
  if (k === 0) return [[]];
  if (arr.length === 0) return [];
  const [first, ...rest] = arr;
  // 先頭要素を(再度)選んで残りk-1個を同じ配列からさらに選ぶ → 重複を許す枝
  const withFirstAgain = getStarCombinations(arr, k - 1).map((c) => [
    first,
    ...c,
  ]);
  // 先頭要素はもう選ばず、残りの配列から選ぶ枝
  const withoutFirst = getStarCombinations(rest, k);
  return [...withFirstAgain, ...withoutFirst];
}

/**
 * 改修値★の組み合わせ一覧(starBonuses)を構築する。
 *
 * 各要素は「その組み合わせでの改修効果の合計値(val)」と「内訳の表示ラベル
 * (label、例: "1*sqrt(1)+0.2*3")」を持つ。合計値のtoFixed()は保存時ではなく
 * 表示時(falsification-search.js の renderTable()/copyResultsAsTsv())に
 * 行うため、labelには合計値の文字列を含めない。
 *
 * 各スロットは「改修計算関数」と「★値」を独立に選べる(同じ探索パターン内で
 * スロットごとに異なる関数を使ってよい。例: スロット1は1.0√★の★1、
 * スロット2は0.2★の★3、を組み合わせた 1.0√1 + 0.2*3 のようなパターンも
 * 探索対象に含める)。そのため列挙する「1個の要素」は★の値そのものではなく
 * 「(関数, ★)のペア」とし、そのペアの集合からSスロット分の重複組み合わせを
 * 取る(スロット自体を区別しないため、順序を持たない多重集合として扱う)。
 * ★値の範囲は1〜10とする(★0は改修効果なしであり、探索対象に含めない)。
 *
 * 固定の改修効果(fixedStar、基本攻撃力セクションの改修効果欄)は、スロットの
 * 組み合わせによらず常に加算される。列挙の対象ではないため候補としては扱わず、
 * ここで全ての組み合わせの合計値とラベルに畳み込む。
 *
 * @param {number} S - 改修スロット数。
 * @param {Array<{id:string,label:string,fn:Function,applied:Function}>} selectedFns
 *   選択中の改修計算関数(STAR_FORMULASのサブセット)。
 * @param {{val:number, label:string}} [fixedStar] - 常に加算する改修効果と、その
 *   表示ラベル(入力された数式そのもの)。ラベルが空文字なら表示には足さない。
 * @param {boolean} [slotAtMost] - true なら 0〜S枠の全ての枠数を列挙する。★の下限は1で
 *   あり未改修の枠を★0として表せないため、改修されていない枠が混じる可能性は
 *   「枠数を減らした組み合わせ」として列挙する。
 * @returns {Array<{val:number, label:string}>}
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
      // 「1*sqrt(1)+0.2*3」のように、実際に★値を代入した計算式そのものを表示する。
      const label = combo
        .map((choice) => choice.fnObj.applied(choice.star))
        .join("+");
      starBonuses.push(withFixed(sum, label));
    }
  }
  return starBonuses;
}

/**
 * 1つの補正ノードを値 x に適用した結果を返す。
 * 実体は NODE_TYPES[node.type].apply() への委譲。
 *
 * @param {number} x - 適用前の値。
 * @param {?object} node - 適用するノード (type/a/b/cap を持つ)。null の場合は x をそのまま返す。
 * @returns {number} 適用後の値。
 */
function applyFn(x, node) {
  if (!node) return x;
  const def = NODE_TYPES[node.type];
  return def ? def.apply(x, node) : x;
}

/**
 * パイプライン(適用順ノード列)を値 x に順番に適用した最終結果を返す。
 * generateExecutionPaths() が返す path.pathA / path.pathB を渡す想定。
 *
 * @param {number} x - パイプラインに投入する初期値。
 * @param {object[]} steps - 適用順に並んだノード列。
 * @returns {number} 全ステップ適用後の最終値。
 */
function applyPipeline(x, steps) {
  return steps.reduce((val, step) => applyFn(val, step), x);
}

/**
 * items(AppState.items相当のプレーンデータ配列)から、あり得る全ての
 * 「A列の適用順パス」と「B列の適用順パス」の組み合わせを再帰的に生成する。
 * 共通行は候補関数ごとに分岐し、共通行の位置に選ばれた候補関数はA列パス・
 * B列パスの両方の対応する位置に同一のものとして挿入・合成される。
 *
 * メインスレッドの AppState.items を直接読まず items を引数で受け取るのは、
 * この関数がWorker側(search-worker.jsから postMessage で渡された items)からも
 * 呼ばれるため(Workerはメインスレッドのグローバル変数 AppState を参照できない)。
 *
 * pathA/pathB/names はいずれも items のインデックス昇順(=パイプライン上の
 * 並び順)を維持する必要がある。呼び出し側で pathA/pathB を先頭から順に
 * applyFn() へ渡して合成するため、この順序が狂うと合成関数の適用順序そのものが
 * 狂う。再帰は末尾(idx+1以降)を先に処理するので、`[item, ...s.pathA]` のように
 * 自分を先頭へ追加して昇順を保つこと。softcap/floorは適用順序に依存する
 * (可換ではない)ため、順序が逆転するとA(x)/B(x)の計算結果自体が誤る。
 *
 * @param {object[]} items - AppState.items相当のパイプライン構成データ。
 * @param {number} [idx=0] - 走査中の items のインデックス (再帰用)。
 * @returns {Array<{ pathA: object[], pathB: object[], names: string[] }>}
 *   各要素が1つの「共通行の分岐パターン」を表す。pathA/pathB はその分岐での
 *   A列/B列それぞれの適用順(パイプライン上の並び順)ノード列、names は
 *   通過した共通行候補の名称列(こちらもパイプライン上の並び順)。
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
 * 改修値の組み合わせ(starBonuses)とパイプラインの分岐パターン(paths)から、
 * 反復変数 i∈[iStart,iEnd] の範囲で A(x)≠B(x) となる反例を計算する。
 *
 * search-worker.js(Worker内)からも、Web Workerが使えない環境でのフォールバック
 * (falsification-search.js の runSearchParallel、file://で直接開いた場合など)
 * からも、この同一の実体を呼び出す。ループ本体を1箇所にまとめることで、
 * 並列(Worker)経路と非並列(フォールバック)経路の計算結果が食い違う心配がない。
 *
 * starBonuses/paths を内部で組み立てず引数で受け取るのは、これらが
 * iStart/iEndに依存しないためである。呼び出し側(runSearchParallel())で
 * 1回だけ計算し、その結果(構造化複製可能なプレーンデータ)を各Workerへ渡す。
 * この関数の内部で計算すると、区間ごとに生成されるWorkerの数だけ
 * 同一の列挙を繰り返すことになる。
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
