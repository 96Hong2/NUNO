import pg from "pg";
import type { SqlClient } from "../db/sql-client.ts";

/** `pg` 연결 풀로 `SqlClient` 를 만든다. 주소와 비밀번호는 환경 변수로만 받는다. */
export function openPostgres(connectionString: string, max = 5): SqlClient {
  const pool = new pg.Pool({ connectionString, max });
  // 쉬던 연결이 서버 쪽에서 끊기면(DB 재시작, 관리자 종료) 풀이 error 를 낸다. 받지 않으면 프로세스가 죽는다.
  // 풀은 그 연결을 버리고 다음 요청에 새로 연결하므로 기록만 남긴다.
  pool.on("error", (error) => {
    console.error(`DB 연결이 끊겨 풀에서 뺐다(${error.message})`);
  });
  const client = (run: pg.Pool | pg.PoolClient): SqlClient => ({
    async query<Row>(text: string, params: readonly unknown[] = []) {
      const result = await run.query(text, [...params]);
      return result.rows as Row[];
    },
    transaction: () => Promise.reject(new Error("트랜잭션 안에서 트랜잭션을 열지 않는다")),
    close: () => Promise.resolve(),
  });
  return {
    ...client(pool),
    async transaction<T>(work: (tx: SqlClient) => Promise<T>) {
      const connection = await pool.connect();
      try {
        await connection.query("BEGIN");
        const result = await work(client(connection));
        await connection.query("COMMIT");
        return result;
      } catch (error) {
        await connection.query("ROLLBACK");
        throw error;
      } finally {
        connection.release();
      }
    },
    close: () => pool.end(),
  };
}
