import { openPostgres } from "../adapters/postgres.ts";
import type { SqlClient } from "../db/sql-client.ts";

// 운영 명령. 관리 계정 주소(DATABASE_ADMIN_URL)로 붙어 nuno_ops 역할로 바꾼 뒤 DB 함수만 부른다.
//   pnpm --filter api ops switch <키> on|off --reason <까닭>
//   pnpm --filter api ops challenge add <주 월요일 YYYY-MM-DD> <제목>
//   pnpm --filter api ops challenge remove <ID>
//   pnpm --filter api ops challenge restore <ID>
// 스위치를 바꾼 기록은 moderation_events 에, 챌린지를 넣고 내린 사람은 challenges 행에 접속한 관리 계정 이름으로 남는다.
const USAGE = [
  "쓰는 법:",
  "  pnpm --filter api ops switch <키> on|off --reason <까닭>",
  "  pnpm --filter api ops challenge add <주 월요일 YYYY-MM-DD> <제목>",
  "  pnpm --filter api ops challenge remove <ID>",
  "  pnpm --filter api ops challenge restore <ID>",
].join("\n");

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Command =
  | { kind: "switch"; key: string; enabled: boolean; reason: string }
  | { kind: "challenge_add"; weekStart: string; title: string }
  | { kind: "challenge_remove" | "challenge_restore"; id: string };

function parse(args: readonly string[]): Command | null {
  const [command, ...rest] = args;
  if (command === "switch") {
    const [key, state, flag, ...words] = rest;
    if (!key || (state !== "on" && state !== "off")) return null;
    if (flag !== "--reason" || words.length === 0) return null;
    const reason = words.join(" ").trim();
    return reason ? { kind: "switch", key, enabled: state === "on", reason } : null;
  }
  if (command === "challenge") {
    const [action, first, ...words] = rest;
    if (action === "add" && first && DATE.test(first)) {
      const title = words.join(" ").trim();
      return title ? { kind: "challenge_add", weekStart: first, title } : null;
    }
    if ((action === "remove" || action === "restore") && first && UUID.test(first) && words.length === 0) {
      return { kind: action === "remove" ? "challenge_remove" : "challenge_restore", id: first };
    }
  }
  return null;
}

const command = parse(process.argv.slice(2));
if (!command) {
  console.error(USAGE);
  process.exit(2);
}
const url = process.env.DATABASE_ADMIN_URL;
if (!url) {
  console.error("DATABASE_ADMIN_URL 이 없다. 관리 계정 접속 주소를 환경 변수로 넣는다");
  process.exit(2);
}

const asOps = <T>(db: SqlClient, run: (tx: SqlClient) => Promise<T>) =>
  db.transaction(async (tx) => {
    await tx.query("SET LOCAL ROLE nuno_ops");
    return run(tx);
  });

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

const db = openPostgres(url, 1);
try {
  if (command.kind === "switch") {
    try {
      const [row] = await asOps(db, (tx) =>
        tx.query<{ changed: boolean }>("SELECT nuno_ops_set_switch($1, $2, $3) AS changed", [
          command.key,
          command.enabled,
          command.reason,
        ]),
      );
      const state = command.enabled ? "켬" : "끔";
      console.log(
        `기능 스위치 ${command.key}: ${state}${row?.changed ? "" : "(이미 그 값이라 기록만 남김)"}`,
      );
    } catch (error) {
      console.error(`기능 스위치를 바꾸지 못했다: ${message(error)}`);
      process.exitCode = 1;
    }
  } else if (command.kind === "challenge_add") {
    try {
      const [row] = await asOps(db, (tx) =>
        tx.query<{ id: string }>("SELECT nuno_ops_add_challenge($1::date, $2) AS id", [
          command.weekStart,
          command.title,
        ]),
      );
      console.log(`챌린지를 넣었다: ${command.weekStart} 주 「${command.title}」, ID ${row?.id}`);
    } catch (error) {
      console.error(`챌린지를 넣지 못했다: ${message(error)}`);
      process.exitCode = 1;
    }
  } else {
    const remove = command.kind === "challenge_remove";
    try {
      const [row] = await asOps(db, (tx) =>
        tx.query<{ done: boolean }>(
          `SELECT ${remove ? "nuno_ops_remove_challenge" : "nuno_ops_restore_challenge"}($1) AS done`,
          [command.id],
        ),
      );
      if (row?.done) {
        console.log(`챌린지 ${command.id}: ${remove ? "내림" : "되살림"}`);
      } else {
        console.error(
          `챌린지 ${command.id}: ${remove ? "살아 있는 챌린지가 아니라 내리지 않았다" : "내린 챌린지가 아니라 되살리지 않았다"}`,
        );
        process.exitCode = 1;
      }
    } catch (error) {
      console.error(`챌린지를 ${remove ? "내리지" : "되살리지"} 못했다: ${message(error)}`);
      process.exitCode = 1;
    }
  }
} finally {
  await db.close();
}
