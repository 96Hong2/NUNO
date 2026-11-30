import { runMigrations } from "@nuno/device-db";
import { openNodeSqliteDatabase, type NodeSqliteDatabase } from "@nuno/device-db/testing";
import { fixedClock } from "@nuno/clock/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appOpenedEvent, type UsageEvent } from "../domain";
import {
  createDeviceEventTable,
  listPendingEvents,
  recordDeviceEvent,
  uploadPendingEvents,
  type EventUploadResult,
  type PendingEvent,
} from "./event-store";

// 기대값은 개발 계획 「서버로 올리는 사용 이벤트 여덟과 올리는 규칙」 과 확인 항목 S7-12 다.
// 가입하면 기기의 이벤트가 한 번만 올라가고, 앱 열기는 하루에 한 번만 적는다.

let db: NodeSqliteDatabase;
let seq = 0;
beforeEach(async () => {
  seq = 0;
  db = openNodeSqliteDatabase();
  await runMigrations(db, [{ version: 1, ...createDeviceEventTable }], {
    versionTable: "schema_migrations",
  });
});
afterEach(() => db.close());

const clock = fixedClock("2031-03-01T00:00:00.000Z");
const nextId = () => `ev-${String((seq += 1)).padStart(4, "0")}`;

const record = (event: UsageEvent) =>
  recordDeviceEvent(db, { id: nextId(), event, occurredAt: clock.now().toISOString() });

/** 보낸 묶음을 기억하고 정해 둔 답을 주는 서버 짝 */
function server(answers: EventUploadResult[]) {
  const sent: PendingEvent[][] = [];
  const send = (events: readonly PendingEvent[]) => {
    sent.push([...events]);
    return Promise.resolve(answers.shift() ?? "accepted");
  };
  return { sent, send };
}

const nowIso = () => clock.now().toISOString();

describe("기기 사용 이벤트", () => {
  it("앱 열기는 한국 날짜마다 한 번만 적는다. 한국 자정을 넘기면 새로 적는다", async () => {
    const opened = fixedClock("2031-03-01T14:59:59.000Z"); // 한국 3월 1일 23:59:59
    expect(await record(appOpenedEvent(opened.now(), false))).toBe(true);
    opened.advance(-60 * 60 * 1000);
    expect(await record(appOpenedEvent(opened.now(), true))).toBe(false);
    opened.advance(60 * 60 * 1000 + 1000); // 한국 3월 2일 00:00:00
    expect(await record(appOpenedEvent(opened.now(), false))).toBe(true);
    expect((await listPendingEvents(db)).map((event) => event.props)).toEqual([
      { date: "2031-03-01", fromNotification: false },
      { date: "2031-03-02", fromNotification: false },
    ]);
  });

  it("첫 코디 저장은 기기에서 한 번만 적고, 코디 저장은 저장할 때마다 적는다", async () => {
    await record({ name: "first_outfit_saved", props: { seconds: 30 } });
    await record({ name: "first_outfit_saved", props: { seconds: 90 } });
    await record({ name: "outfit_saved", props: { mine: 1, wanted: 0 } });
    await record({ name: "outfit_saved", props: { mine: 1, wanted: 0 } });
    const names = (await listPendingEvents(db)).map((event) => event.name);
    expect(names.filter((name) => name === "first_outfit_saved")).toHaveLength(1);
    expect(names.filter((name) => name === "outfit_saved")).toHaveLength(2);
  });

  it("「이대로 입히기」 요청은 생성 요청 ID 마다 한 번만 적는다. 접수 응답과 요청 ID 조회가 같은 요청을 두 번 세지 않는다", async () => {
    const tryOn = (payWith: "trial" | "gold", ref: string) =>
      recordDeviceEvent(db, {
        id: nextId(),
        event: { name: "try_on_requested", props: { payWith } },
        occurredAt: clock.now().toISOString(),
        ref,
      });
    expect(await tryOn("gold", "req-a")).toBe(true);
    expect(await tryOn("gold", "req-a")).toBe(false);
    expect(await tryOn("trial", "req-b")).toBe(true);
    const pending = await listPendingEvents(db);
    expect(pending.map((event) => event.props)).toEqual([
      { payWith: "gold" },
      { payWith: "trial" },
    ]);
  });

  it("가입한 뒤 올리면 쌓인 이벤트가 한 번만 올라가고, 다시 올려도 보내지 않는다", async () => {
    await record({ name: "birth_date_entered", props: {} });
    await record({ name: "twin_chosen", props: { preset: "harin" } });
    await record({ name: "try_on_requested", props: { payWith: "trial" } });
    const { sent, send } = server([]);

    expect(await uploadPendingEvents(db, send, nowIso)).toBe(3);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.map((event) => event.name)).toEqual([
      "birth_date_entered",
      "twin_chosen",
      "try_on_requested",
    ]);

    expect(await uploadPendingEvents(db, send, nowIso)).toBe(0);
    expect(sent).toHaveLength(1);
  });

  it("닿지 못하면 줄을 남겨 다음에 같은 ID 로 다시 보낸다. 서버가 받지 않는 묶음은 버린다", async () => {
    await record({ name: "garment_add_abandoned", props: { step: 2 } });
    const { sent, send } = server(["retryLater", "accepted", "dropped"]);

    expect(await uploadPendingEvents(db, send, nowIso)).toBe(0);
    expect(await uploadPendingEvents(db, send, nowIso)).toBe(1);
    expect(sent.map((batch) => batch.map((event) => event.id))).toEqual([["ev-0001"], ["ev-0001"]]);

    await record({ name: "garment_add_abandoned", props: { step: 3 } });
    expect(await uploadPendingEvents(db, send, nowIso)).toBe(1);
    expect(await listPendingEvents(db)).toEqual([]);
  });

  it("쌓인 이벤트가 한 묶음 상한(100건)을 넘으면 100건씩 나눠 올린다", async () => {
    for (let i = 0; i < 150; i += 1) {
      await record({ name: "outfit_saved", props: { mine: 0, wanted: 1 } });
    }
    const { sent, send } = server([]);
    expect(await uploadPendingEvents(db, send, nowIso)).toBe(150);
    expect(sent.map((batch) => batch.length)).toEqual([100, 50]);
  });
});
