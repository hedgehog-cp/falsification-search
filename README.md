# falsification-search

推定した補正関数$m(x)$に対し、これに近似する補正関数$m_0(x)$を定め、$m(x) \neq m_0(x)$ となる$x$を探索する。
ダメージ式として、$m(x)$、$m_0(x)$を合成した部分式$A(x)$、$B(x)$を構築することで、反証可能な基本攻撃力$x$を探索できる。

<https://hedgehog-cp.github.io/falsification-search/>

## テスト

```
node tests/run.js
```

Node.js のみで動く。`tests/harness.js` が `index.html` の `<script>` から読み込む
ファイルと順序を引き、最小限の DOM スタブ上でそのまま評価する。

`tests/browser.test.js` だけは実ブラウザを使い、初期表示などの構成で探索を実行して
エラー無く結果が描画されることを、http 配信(Web Worker)と `file://`(逐次計算)の
両方で確かめる。Chromium は環境変数 `CHROME_PATH`、無ければ
`npx playwright install chromium` で取得したものを使う。
