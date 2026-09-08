/**
 * 反証可能火力探索 — 補正パラメータに書ける数式の評価。
 *
 * 入力値は貼り付けテキスト等で第三者由来の文字列になりうるため、eval() や
 * new Function() は使わず、受け付ける文法を次に限った再帰下降パーサを自前で持つ。
 *
 *   expression := term (("+" | "-") term)*
 *   term       := unary (("*" | "/" | ε) unary)*
 *   unary      := ("+" | "-") unary | primary
 *   primary    := NUMBER | "sqrt" "(" expression ")" | "(" expression ")"
 *   NUMBER     := digits ["." digits] | "." digits   (指数表記 1e3 は受け付けない)
 *
 * term の ε は乗算記号の省略(1.5sqrt(3)、2(3+4))。省略を認めるのは次が "(" か
 * "sqrt" のときだけで、数値の並び(1 2)は打ち間違いとみなして拒否する。
 */

/**
 * 失敗を例外ではなく ok:false で返すのは、呼び出し側が「採用するか、赤枠にして
 * 直前の有効値を保つか」を分岐するため。0除算や sqrt(負数) の NaN/±Infinity も
 * ok:false に含める。採用すると探索結果が全件NaNになり原因を追えなくなる。
 *
 * @param {string} src
 * @returns {{ok: true, value: number} | {ok: false}}
 */
function evaluateExpression(src) {
  const text = String(src);
  let pos = 0;

  const skipSpaces = () => {
    while (pos < text.length && /\s/.test(text[pos])) pos++;
  };

  /** 消費せずに次の非空白文字を見る。 */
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
