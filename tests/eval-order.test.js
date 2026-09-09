// 評価順の固定。丸めを入れない以上、結合順の違いがそのまま結果の違いになる。
// このテストが落ちたら「速くなった/整理した」ではなく「結果が変わった」と読むこと。
const { makeSandbox, api } = require("./harness.js");
const g = api(makeSandbox(), [
  "applyFn",
  "applyPipeline",
  "generateExecutionPaths",
  "computeSearchResults",
  "sortResults",
  "AppState",
  "starBonusSequence",
  "resolveFormulas",
  "NODE_TYPES",
]);
let fail = 0;
const check = (c, m) => {
  if (!c) {
    console.log("FAIL:", m);
    fail++;
  }
};
const bits = (n) => {
  const b = Buffer.alloc(8);
  b.writeDoubleBE(n);
  return b.toString("hex");
};

// --- 1. 結合順が実際に観測できることの確認(前提が崩れたら以降は無意味) ---
check(0.7 * 90 !== (90 * 70) / 100, "同値な式でも結合順で値が違う");
check(
  Math.floor(0.7 * 90) !== Math.floor((90 * 70) / 100),
  "その差が floor で ±1 になる",
);

// --- 2. linear は (x*a)+b の順 ---
check(
  bits(g.applyFn(0.1, { type: "linear", a: 0.2, b: 0.3 })) ===
    bits(0.1 * 0.2 + 0.3),
  "linear は (x*a)+b",
);

// --- 3. sqrtlinear は ((x*a)+b)+c*sqrt(x) の順 ---
{
  const x = 7.3,
    a = 0.31,
    b = 10.7,
    c = 1.9;
  check(
    bits(g.applyFn(x, { type: "sqrtlinear", a, b, c })) ===
      bits(x * a + b + c * Math.sqrt(x)),
    "sqrtlinear は ((x*a)+b)+c√x",
  );
  check(
    bits(x * a + b + c * Math.sqrt(x)) !== bits(x * a + (b + c * Math.sqrt(x))),
    "この結合順は観測可能(別の順だと値が変わる)",
  );
}

// --- 4. softcap は cap + sqrt(x - cap) の順 ---
check(
  bits(g.applyFn(300.7, { type: "softcap", cap: 220.3 })) ===
    bits(220.3 + Math.sqrt(300.7 - 220.3)),
  "softcap は cap+√(x-cap)",
);

// --- 5. パイプラインは items の並び順どおりに左から適用される ---
{
  const sc = { type: "softcap", cap: 220 },
    fl = { type: "floor" },
    li = { type: "linear", a: 1.2, b: 0 };
  const x = 190.4;
  check(
    bits(g.applyPipeline(x, [li, sc, fl])) ===
      bits(Math.floor(g.applyFn(g.applyFn(x, li), sc))),
    "linear→softcap→floor",
  );
  check(
    g.applyPipeline(x, [li, sc, fl]) !== g.applyPipeline(x, [sc, li, fl]),
    "順を入れ替えると結果が変わる(可換でない)",
  );
  check(
    g.applyPipeline(190.9, [fl, li]) !== g.applyPipeline(190.9, [li, fl]),
    "floor の位置も結果を変える",
  );
}

// --- 6. generateExecutionPaths が items の並びを保つ ---
{
  const items = [
    { id: "1", kind: "node", col: "a", type: "linear", a: 1.2, b: 0 },
    {
      id: "2",
      kind: "common",
      name: "交戦",
      candidates: [
        { type: "linear", name: "同航", a: 1.0, b: 0 },
        { type: "linear", name: "反航", a: 0.8, b: 0 },
      ],
    },
    { id: "3", kind: "node", col: "a", type: "floor" },
  ];
  const paths = g.generateExecutionPaths(items);
  check(paths.length === 2, "候補数ぶんの経路");
  check(
    paths.every(
      (p) => p.pathA.map((n) => n.type).join(">") === "linear>linear>floor",
    ),
    "A列は items 順: " + paths[0].pathA.map((n) => n.type).join(">"),
  );
  check(
    paths.map((p) => p.names[0]).join(",") === "同航,反航",
    "候補の列挙順も定義順: " + paths.map((p) => p.names[0]).join(","),
  );
}

// --- 7. 改修効果の合計は列挙順どおりに左から足す(ラベルの見た目と一致すること) ---
{
  const sb = [
    ...g.starBonusSequence(
      2,
      g.resolveFormulas(["f_1", "f_4"]),
      { val: 0, label: "" },
      false,
    ),
  ];
  for (const b of sb.slice(0, 40)) {
    // ラベル "1*sqrt(3)+0.2*7" を左から足した値と、保持している val が同一ビットであること
    const terms = b.label.split("+").map((t) => {
      const m = /^([\d.]+)\*(?:sqrt\((\d+)\)|(\d+))$/.exec(t);
      return (
        Number(m[1]) *
        (m[2] !== undefined ? Math.sqrt(Number(m[2])) : Number(m[3]))
      );
    });
    check(
      bits(b.val) === bits(terms.reduce((s, t) => s + t, 0)),
      `ラベルの並び順どおりに足した値と一致: ${b.label} → ${b.val}`,
    );
  }
  const labels = sb.map((b) => b.label);
  check(
    labels.length === new Set(labels).size,
    "同じ組み合わせが二重に現れない",
  );
}

// --- 8. x の組み立て順 base + (fp+tp+i) + starSum ---
{
  const paths = [
    {
      pathA: [{ type: "linear", a: 1.2, b: 0 }],
      pathB: [{ type: "floor" }],
      names: [],
    },
  ];
  const sb = [{ val: 0.30000000000000004, label: "s" }];
  const r = g.computeSearchResults({
    starBonuses: sb,
    paths,
    iStart: 3,
    iEnd: 3,
    base: 5.1,
    fp: 50.2,
    tp: 0.3,
  }).results;
  check(
    bits(r[0].x) === bits(5.1 + (50.2 + 0.3 + 3) + 0.30000000000000004),
    "x = base + (fp+tp+i) + 改修効果値: " + r[0].x,
  );
  check(bits(r[0].dispX) === bits(50.2 + 0.3 + 3), "dispX = fp+tp+i");
}

// --- 9. Worker経路(区間分割)と逐次経路がビット一致すること ---
{
  const items = [
    { id: "1", kind: "node", col: "a", type: "linear", a: 1.2, b: 0 },
    { id: "2", kind: "node", col: "b", type: "linear", a: 1.20001, b: 0 },
    {
      id: "3",
      kind: "common",
      candidates: [
        { type: "linear", name: "同航", a: 1.0, b: 0 },
        { type: "linear", name: "反航", a: 0.8, b: 0 },
      ],
    },
    { id: "4", kind: "node", col: "a", type: "floor" },
    { id: "5", kind: "node", col: "b", type: "floor" },
  ];
  const paths = g.generateExecutionPaths(items);
  const sb = [
    ...g.starBonusSequence(
      2,
      g.resolveFormulas(["f_1", "f_2"]),
      { val: 0, label: "" },
      true,
    ),
  ];
  const arg = { starBonuses: sb, paths, base: 5, fp: 50, tp: 0 };
  // 結果は改修効果の列挙順に積まれるので、本番と同じ並べ替えを通してから比べる。
  const sorted = (rows) => {
    g.AppState.results = rows;
    g.AppState.sort = [{ col: "dispX", asc: true }];
    g.sortResults();
    return JSON.stringify(g.AppState.results);
  };
  const whole = g.computeSearchResults({ ...arg, iStart: 0, iEnd: 40 }).results;
  const split = [
    [0, 9],
    [10, 22],
    [23, 23],
    [24, 40],
  ].flatMap(
    ([a, b]) => g.computeSearchResults({ ...arg, iStart: a, iEnd: b }).results,
  );
  check(
    whole.length === split.length,
    `件数一致 (${whole.length} vs ${split.length})`,
  );
  check(
    sorted(whole) === sorted(split),
    "区間を分けても値・並びともに完全一致(並列化が結果を変えない)",
  );
  check(whole.length > 0, "そもそも反例が出ている: " + whole.length + "件");
}

console.log(fail === 0 ? "ALL PASS" : `${fail} FAILURES`);
process.exit(fail ? 1 : 0);
