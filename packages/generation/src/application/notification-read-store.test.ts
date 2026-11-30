import { runMigrations } from "@nuno/device-db";
import { openNodeSqliteDatabase, type NodeSqliteDatabase } from "@nuno/device-db/testing";
import { fixedClock } from "@nuno/clock/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { notificationWindowStart } from "../domain";
import { addGenerationRequestLeft, createGenerationRequestTable } from "./request-store";
import {
  createNotificationReadTable,
  deleteAllNotificationReads,
  listReadNotificationIds,
  markNotificationsRead,
  pruneNotificationReads,
} from "./notification-read-store";

let db: NodeSqliteDatabase;
beforeEach(() => {
  db = openNodeSqliteDatabase();
});
afterEach(() => db.close());

const AT = "2029-02-10T06:00:00.000Z";

/** 생성 요청 표 두 단계 뒤에 읽은 알림 표를 붙인다. 앱 판 순서(7, 8, 10)와 같은 차례다 */
function migrate() {
  return runMigrations(
    db,
    [
      { version: 1, ...createGenerationRequestTable },
      { version: 2, ...addGenerationRequestLeft },
      { version: 3, ...createNotificationReadTable },
    ],
    { versionTable: "schema_migrations" },
  );
}

describe("읽은 알림 표", () => {
  it("앞 판의 생성 요청 줄을 둔 채 빈 읽은 알림 표를 더한다", async () => {
    await runMigrations(db, [{ version: 1, ...createGenerationRequestTable }], {
      versionTable: "schema_migrations",
    });
    await db.run(
      "INSERT INTO generation_requests (request_id, outfit_key, manifest, status, created_at) VALUES ('req-00001', 'k', '{}', 'sending', ?)",
      [AT],
    );
    const report = await migrate();
    expect(report.to).toBe(3);
    expect(await listReadNotificationIds(db)).toEqual(new Set());
    expect(
      await db.all<{ request_id: string }>("SELECT request_id FROM generation_requests"),
    ).toEqual([{ request_id: "req-00001" }]);
  });

  it("「모두 읽음」 을 두 번 눌러도 한 줄씩이고, 로그아웃하면 모두 지운다", async () => {
    await migrate();
    const listed = [
      { id: "job-1", finishedAt: "2029-02-10T05:00:00.000Z" },
      { id: "job-2", finishedAt: "2029-02-10T05:30:00.000Z" },
    ];
    await markNotificationsRead(db, listed, AT);
    await markNotificationsRead(db, listed, "2029-02-10T07:00:00.000Z");
    expect(
      await db.all<{ notification_id: string; finished_at: string; read_at: string }>(
        "SELECT notification_id, finished_at, read_at FROM notification_reads ORDER BY notification_id",
      ),
    ).toEqual([
      { notification_id: "job-1", finished_at: "2029-02-10T05:00:00.000Z", read_at: AT },
      { notification_id: "job-2", finished_at: "2029-02-10T05:30:00.000Z", read_at: AT },
    ]);

    await deleteAllNotificationReads(db);
    expect(await listReadNotificationIds(db)).toEqual(new Set());
  });

  it("정리는 끝난 시각이 30일 창 밖인 줄만 지우고, 상한에 밀려 목록에서 잠시 빠진 알림의 읽음 표시는 남긴다", async () => {
    await migrate();
    const now = fixedClock(AT).now();
    // 지금(2029-02-10T06:00Z)에서 30일 전인 2029-01-11T06:00Z 가 창의 시작이다.
    await markNotificationsRead(
      db,
      [
        { id: "job-old", finishedAt: "2029-01-11T05:59:59.999Z" },
        { id: "job-edge", finishedAt: "2029-01-11T06:00:00.000Z" },
        { id: "job-pushed-out", finishedAt: "2029-01-20T00:00:00.000Z" },
      ],
      AT,
    );
    await pruneNotificationReads(db, notificationWindowStart(now));
    expect(await listReadNotificationIds(db)).toEqual(new Set(["job-edge", "job-pushed-out"]));
  });
});
