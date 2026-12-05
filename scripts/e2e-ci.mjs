#!/usr/bin/env node
// CI 필수 검사가 돌리는 e2e 묶음. e2e/ci-specs.txt 에 적은 파일만 Playwright 로 돈다.
// 목록에 없는 파일이나 없는 파일 이름이 있으면 바로 실패해, 지운 시험이 목록에 남지 않게 한다.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const specs = readFileSync(join(root, "e2e/ci-specs.txt"), "utf8")
  .split("\n")
  .map((line) => line.trim())
  .filter((line) => line !== "" && !line.startsWith("#"));
const missing = specs.filter((spec) => !existsSync(join(root, "e2e", spec)));
if (missing.length > 0) {
  console.error(`e2e/ci-specs.txt 에 없는 시험 파일이 있다: ${missing.join(", ")}`);
  process.exit(1);
}
const result = spawnSync(
  "pnpm",
  ["exec", "playwright", "test", ...specs.map((spec) => `e2e/${spec}`), ...process.argv.slice(2)],
  { cwd: root, stdio: "inherit" },
);
process.exit(result.status ?? 1);
