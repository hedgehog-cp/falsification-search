/**
 * tests/*.test.js を順に実行する。各テストは独立したプロセスで走らせる。
 * 本体がグローバルスコープに宣言を並べるつくりのため、1プロセスに同居させると
 * 先に読み込んだ状態が次のテストへ漏れる。
 */
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const files = fs
  .readdirSync(__dirname)
  .filter((f) => f.endsWith(".test.js"))
  .sort();

const failed = [];
for (const file of files) {
  let output;
  try {
    output = execFileSync(
      process.execPath,
      ["--expose-gc", path.join(__dirname, file)],
      {
        encoding: "utf8",
      },
    );
  } catch (error) {
    failed.push(file);
    output = (error.stdout || "") + (error.stderr || "");
    console.log(`${file.padEnd(28)} FAILED`);
    console.log(
      output
        .trimEnd()
        .split("\n")
        .map((line) => "    " + line)
        .join("\n"),
    );
    continue;
  }
  console.log(`${file.padEnd(28)} ${output.trimEnd().split("\n").pop()}`);
}

console.log(
  failed.length === 0
    ? `\n${files.length} ファイルすべて成功`
    : `\n${failed.length} / ${files.length} ファイルが失敗: ${failed.join(", ")}`,
);
process.exit(failed.length ? 1 : 0);
