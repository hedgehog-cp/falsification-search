# 反証可能火力探索

<https://hedgehog-cp.github.io/falsification-search/>

仮定する補正関数 m(x) に対し、それに近似する別の補正関数 m₀(x) を定め、
m(x) ≠ m₀(x) となる x を探索する。

実機検証でその x を撃つと、観測されたダメージによって
**少なくとも一方の補正関数が否定される**。
背理法にもとづく能動的な反証テストを設計するためのツール。

火力の丸めや装甲乱数を経てもなお m(x) と m₀(x) が異なるダメージを与える x、
すなわち「反証可能な火力」を絞り込むのが目的。

## 位置づけ

[ダメージ検証用スプレ改](https://drive.google.com/drive/folders/1J_tBagjdXl81d0onHqKf--H5hf0TGHnw?usp=sharing)
の周辺ツールのひとつ。

補正関数 m(x) の候補は
[symbolic-regression](https://github.com/hedgehog-cp/symbolic-regression) や
[linear-interval-fit](https://github.com/hedgehog-cp/linear-interval-fit)
で推定したものを使う。

## 開発

ビルド不要の静的サイト。`docs/` をそのまま配信する
(GitHub Pages の公開ディレクトリ)。

```shell
python3 -m http.server --directory docs
```

| ファイル | 役割 |
|---|---|
| `docs/index.html` | 画面。Tailwind CSS を CDN から読む |
| `docs/search-core.js` | 探索の純粋なロジック |
| `docs/search-worker.js` | Web Worker。探索を並列化する |
| `docs/falsification-search.js` | 画面と探索の結線 |
| `docs/falsification-search.css` | 追加スタイル |

## 履歴

もとは
[script-for-damage-formula-verification](https://github.com/hedgehog-cp/script-for-damage-formula-verification)
の `docs/falsification-search/` として開発していたものを、
2026-08-17 に独立したリポジトリへ分離した。分離前のコミット履歴も引き継いでいる。
