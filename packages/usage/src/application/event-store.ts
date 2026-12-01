import type { Migration, SqlExecutor } from "@nuno/device-db";
import { onceKey, UPLOAD_BATCH, type UsageEvent, type UsageEventName } from "../domain";

/**
 * 사용 이벤트 표를 만드는 옮기기 단계. 이벤트는 늘 먼저 기기에 적고, 가입한 뒤에 서버로 올린다.
 * 올린 줄은 `uploaded_at` 을 채워 남긴다. 한 번만 적는 이벤트(앱 열기, 첫 코디 저장)의 키를 지키기 위해서다.
 */
export const createDeviceEventTable: Omit<Migration, "version"> = {
  name: "create-device-events",
  async up(tx) {
    await tx.exec(`CREATE TABLE device_events (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      props TEXT NOT NULL,
      occurred_at TEXT NOT NULL,
      once_key TEXT UNIQUE,
      uploaded_at TEXT
    )`);
    await tx.exec("CREATE INDEX device_events_pending ON device_events (uploaded_at, occurred_at)");
  },
};

/** 서버로 올릴 이벤트 한 건. 서버 본문의 꼴과 같다 */
export interface PendingEvent {
  id: string;
  name: UsageEventName;
  props: Record<string, unknown>;
  occurredAt: string;
}

/**
 * 이벤트를 기기에 적는다. 한 번만 적는 이벤트가 이미 있으면 적지 않는다.
 * `ref` 는 한 번만 적는 키에 붙이는 값(「이대로 입히기」 요청의 생성 요청 ID)이고 서버로 보내지 않는다.
 * 적었으면 true 다.
 */
export async function recordDeviceEvent(
  db: SqlExecutor,
  input: { id: string; event: UsageEvent; occurredAt: string; ref?: string },
): Promise<boolean> {
  const result = await db.run(
    "INSERT OR IGNORE INTO device_events (id, name, props, occurred_at, once_key) VALUES (?, ?, ?, ?, ?)",
    [
      input.id,
      input.event.name,
      JSON.stringify(input.event.props),
      input.occurredAt,
      onceKey(input.event, input.ref),
    ],
  );
  return result.changes > 0;
}

/** 그 이름의 이벤트가 처음 일어난 시각. 없으면 null 이다 */
export async function firstEventAt(db: SqlExecutor, name: UsageEventName): Promise<string | null> {
  const row = await db.get<{ at: string | null }>(
    "SELECT min(occurred_at) AS at FROM device_events WHERE name = ?",
    [name],
  );
  return row?.at ?? null;
}

/** 아직 올리지 않은 이벤트를 일어난 순서로 limit 건까지 */
export async function listPendingEvents(
  db: SqlExecutor,
  limit: number = UPLOAD_BATCH,
): Promise<PendingEvent[]> {
  const rows = await db.all<{
    id: string;
    name: UsageEventName;
    props: string;
    occurred_at: string;
  }>(
    "SELECT id, name, props, occurred_at FROM device_events WHERE uploaded_at IS NULL ORDER BY occurred_at, id LIMIT ?",
    [limit],
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    props: JSON.parse(row.props) as Record<string, unknown>,
    occurredAt: row.occurred_at,
  }));
}

export async function markEventsUploaded(
  db: SqlExecutor,
  ids: readonly string[],
  now: string,
): Promise<void> {
  for (const id of ids) {
    await db.run("UPDATE device_events SET uploaded_at = ? WHERE id = ? AND uploaded_at IS NULL", [
      now,
      id,
    ]);
  }
}

/**
 * 서버로 이벤트 묶음을 보내는 포트.
 * `accepted`: 서버가 받았거나 이미 받은 이벤트다. `dropped`: 서버가 본문을 받지 않아 다시 보내도 소용없다.
 * `retryLater`: 닿지 못했거나 하루 상한에 닿았거나 로그인이 풀렸다. 줄을 그대로 두고 다음에 다시 보낸다.
 */
export type EventUploadResult = "accepted" | "dropped" | "retryLater";
export type EventSender = (events: readonly PendingEvent[]) => Promise<EventUploadResult>;

/**
 * 올리지 않은 이벤트를 묶음마다 보낸다. 받았거나 버릴 묶음은 올린 것으로 적고 다음 묶음을 본다.
 * 다음에 다시 보내야 하면 멈춘다. 올린 것으로 적은 이벤트 수를 돌려준다.
 */
export async function uploadPendingEvents(
  db: SqlExecutor,
  send: EventSender,
  now: () => string,
): Promise<number> {
  let done = 0;
  for (;;) {
    const batch = await listPendingEvents(db);
    if (batch.length === 0) return done;
    const result = await send(batch);
    if (result === "retryLater") return done;
    await markEventsUploaded(
      db,
      batch.map((event) => event.id),
      now(),
    );
    done += batch.length;
    if (batch.length < UPLOAD_BATCH) return done;
  }
}
