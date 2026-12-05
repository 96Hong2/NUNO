import { execFileSync } from "node:child_process";

/** e2e API 의 DB(nuno_e2e)에 관리자 SQL 을 돌린다. 결과는 칸을 `|` 로 이은 줄들이다 */
export function sql(query: string): string {
  return execFileSync(
    "docker",
    [
      "compose",
      "exec",
      "-T",
      "postgres",
      "psql",
      "-U",
      "postgres",
      "-d",
      "nuno_e2e",
      "-t",
      "-A",
      "-c",
      query,
    ],
    { encoding: "utf8" },
  ).trim();
}
