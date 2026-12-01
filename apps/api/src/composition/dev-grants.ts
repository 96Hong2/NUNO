import { readFile } from "node:fs/promises";
import { openPostgres } from "../adapters/postgres.ts";

// 개발 DB 와 시험 DB 에 시험 장치 권한을 다시 준다(db/dev-grants.sql). 판 옮기기 뒤에 돌린다.
// DATABASE_ADMIN_URL 은 nuno_owner 의 구성원인 관리자 접속 주소다. 출시용 DB 에는 돌리지 않는다.
const url = process.env.DATABASE_ADMIN_URL;
if (!url) throw new Error("DATABASE_ADMIN_URL 이 없다. 관리자 접속 주소를 환경 변수로 넣는다");
if (process.env.NUNO_RELEASE === "1") {
  throw new Error("NUNO_RELEASE=1 이다. 출시용 DB 에는 시험 장치 권한을 주지 않는다");
}
const sql = await readFile(new URL("../../db/dev-grants.sql", import.meta.url), "utf8");
const db = openPostgres(url);
try {
  // 함수와 표의 주인(nuno_owner)으로 준다. 관리 계정이 슈퍼유저가 아니어도 된다.
  await db.transaction(async (tx) => {
    await tx.query("SET LOCAL ROLE nuno_owner");
    await tx.query(sql);
  });
  console.log("시험 장치 권한을 nuno_api 에 주었다(db/dev-grants.sql)");
} finally {
  await db.close();
}
