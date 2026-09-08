/**
 * 反証可能火力探索 — 数式パラメータの評価。
 *
 * 目的:
 *   部分式の構築(パイプライン)で各補正ステップに与えるパラメータ a / b / cap を、
 *   数値リテラルだけでなく "sqrt(2)*10/3+14" のような数式でも入力できるようにする。
 *   ゲーム内の補正値には √2 や 分数で表される定数が現れるため、利用者が電卓で
 *   丸めた値を転記するのではなく、定数の定義そのものを欄に書けるようにする。
 *
 * 依存:
 *   なし(単独で読み込める)。index.html では他のスクリプトより先に読み込む。
 *
 * 【eval()を使わない理由】
 *   このページはGitHub Pagesで静的配信され、パイプラインの入力値は共有された
 *   URL・貼り付けテキスト等の経路で第三者由来の文字列になりうる。eval() や
 *   new Function() はそのような文字列を任意コードとして実行してしまうため、
 *   受け付ける文法を下記に限定した再帰下降パーサを自前で持つ。
 *
 * 【文法】(EBNF風。空白は字句解析で読み飛ばす)
 *   expression := term (("+" | "-") term)*
 *   term       := unary (("*" | "/" | ε) unary)*
 *   unary      := ("+" | "-") unary | primary
 *   primary    := NUMBER | "sqrt" "(" expression ")" | "(" expression ")"
 *   NUMBER     := digits ["." digits] | "." digits   (指数表記 1e3 は受け付けない)
 *
 * term の ε は乗算記号の省略(1.5sqrt(3) = 1.5*sqrt(3)、2(3+4) = 2*(3+4))である。
 * 省略を認めるのは次が "(" か "sqrt" のときだけで、数値が並ぶ場合(1 2)は認めない。
 * 数値の並びは掛け算のつもりというより打ち間違いであることが多く、
 * 黙って積として解釈すると誤りに気付けないため。
 */

/**
 * 数式文字列を評価して数値を返す。
 *
 * 呼び出し側(falsification-search.js の updateParamExpr())が「入力を採用するか、
 * 欄をエラー表示にして直前の有効値を維持するか」を分岐できるよう、失敗を例外では
 * なく戻り値の ok:false で表す。0除算・sqrt(負数)・オーバーフローの結果である
 * NaN / ±Infinity も「有効な数値ではない」として ok:false に含める
 * (これらをそのままパラメータに採用すると探索結果が全件NaNになり、原因が
 * どの入力欄にあるのか画面から分からなくなるため)。
 *
 * @param {string} src - 評価する数式文字列。
 * @returns {{ok: true, value: number} | {ok: false}} 評価結果。
 */
function evaluateExpression(src) {
  const text = String(src);
  let pos = 0;

  /** 空白を読み飛ばす。 */
  const skipSpaces = () => {
    while (pos < text.length && /\s/.test(text[pos])) pos++;
  };

  /**
   * 次の非空白文字が期待した記号かを見るだけ(消費しない)。
   * @param {string} ch - 期待する1文字。
   * @returns {boolean}
   */
  const peekIs = (ch) => {
    skipSpaces();
    return text[pos] === ch;
  };

  // 【失敗の伝え方】パース失敗は内部的には例外(ParseError)で脱出し、
  // 最後にこの関数の try/catch が ok:false へ変換する。再帰下降の各関数から
  // 「失敗したかもしれない値」を戻り値で伝搬させると、全ての呼び出し箇所で
  // 判定と早期returnが必要になり、文法そのものの見通しが悪くなるため。
  const fail = () => {
    throw new ParseError();
  };

  /** primary := NUMBER | "sqrt" "(" expression ")" | "(" expression ")" */
  const parsePrimary = () => {
    skipSpaces();
    if (pos >= text.length) fail();

    if (text[pos] === "(") {
      pos++;
      const value = parseExpression();
      if (!peekIs(")")) fail();
      pos++;
      return value;
    }

    if (text.startsWith("sqrt", pos)) {
      pos += 4;
      if (!peekIs("(")) fail();
      pos++;
      const value = parseExpression();
      if (!peekIs(")")) fail();
      pos++;
      return Math.sqrt(value);
    }

    // 指数表記(1e3)を受け付けないのは、"1e" までしか書かれていない途中状態を
    // 数値として黙って解釈しないため。定数の記述には必要ない。
    const numberMatch = /^(?:\d+(?:\.\d+)?|\.\d+)/.exec(text.slice(pos));
    if (!numberMatch) fail();
    pos += numberMatch[0].length;
    return parseFloat(numberMatch[0]);
  };

  /** unary := ("+" | "-") unary | primary */
  const parseUnary = () => {
    skipSpaces();
    if (text[pos] === "-") {
      pos++;
      return -parseUnary();
    }
    if (text[pos] === "+") {
      pos++;
      return parseUnary();
    }
    return parsePrimary();
  };

  /** term := unary (("*" | "/" | ε) unary)* */
  const parseTerm = () => {
    let value = parseUnary();
    for (;;) {
      skipSpaces();
      const op = text[pos];
      if (op === "*" || op === "/") {
        pos++;
        const rhs = parseUnary();
        value = op === "*" ? value * rhs : value / rhs;
        continue;
      }
      // 乗算記号の省略(1.5sqrt(3) / 2(3+4))。
      if (op === "(" || text.startsWith("sqrt", pos)) {
        value = value * parseUnary();
        continue;
      }
      return value;
    }
  };

  /** expression := term (("+" | "-") term)* */
  const parseExpression = () => {
    let value = parseTerm();
    for (;;) {
      skipSpaces();
      const op = text[pos];
      if (op !== "+" && op !== "-") return value;
      pos++;
      const rhs = parseTerm();
      value = op === "+" ? value + rhs : value - rhs;
    }
  };

  try {
    const value = parseExpression();
    // 末尾に解釈できない残りがある場合("1 2" や "1+")は失敗扱いにする。
    skipSpaces();
    if (pos !== text.length) return { ok: false };
    if (!Number.isFinite(value)) return { ok: false };
    return { ok: true, value: value };
  } catch (e) {
    if (e instanceof ParseError) return { ok: false };
    throw e;
  }
}

/** evaluateExpression() 内部でのみ使う、構文エラーを表す例外クラス。 */
class ParseError extends Error {}

// Node.js(単体テスト)から読み込めるようにする。ブラウザでは module が
// 未定義のため、この行は評価されない。
if (typeof module !== "undefined") module.exports = { evaluateExpression };
