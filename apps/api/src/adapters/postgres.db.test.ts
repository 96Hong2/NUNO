import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { openPostgres } from "./postgres.ts";

const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!adminUrl) {
  throw new Error("TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const admin = openPostgres(adminUrl);

afterAll(async () => {
  await admin.close();
});

describe("연결 풀", () => {
  // 풀에 error 처리기가 없으면, 쉬던 연결을 서버가 끊는 순간 처리되지 않은 오류로 프로세스가 죽는다.
  // vitest 는 그 오류를 잡아 이 파일을 실패로 친다.
  it("쉬던 연결을 서버가 끊어도 프로세스가 살아 있고 다음 조회는 새 연결로 된다", async () => {
    const tag = `nuno_pool_${randomUUID().replaceAll("-", "")}`;
    const url = new URL(adminUrl);
    url.searchParams.set("application_name", tag);
    const pool = openPostgres(url.toString(), 2);
    try {
      expect(await pool.query<{ one: number }>("SELECT 1 AS one")).toEqual([{ one: 1 }]);
      const [killed] = await admin.query<{ n: number }>(
        "SELECT count(pg_terminate_backend(pid))::int AS n FROM pg_stat_activity WHERE application_name = $1",
        [tag],
      );
      expect(killed?.n).toBe(1);
      // 끊긴 연결의 error 이벤트가 풀에 닿을 시간을 준다.
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(await pool.query<{ one: number }>("SELECT 1 AS one")).toEqual([{ one: 1 }]);
    } finally {
      await pool.close();
    }
  });
});
