import { openPostgres } from "../adapters/postgres.ts";

// 운영 명령. 관리 계정 주소(DATABASE_ADMIN_URL)로 붙어 nuno_ops 역할로 바꾼 뒤 DB 함수만 부른다.
//   pnpm --filter api ops switch <키> on|off --reason <까닭>
// 바꾼 기록은 moderation_events 에 남고, 바꾼 사람 칸에는 접속한 관리 계정 이름이 적힌다.
const USAGE = "쓰는 법: pnpm --filter api ops switch <키> on|off --reason <까닭>";

interface SwitchCommand {
  key: string;
  enabled: boolean;
  reason: string;
}

function parse(args: readonly string[]): SwitchCommand | null {
  const [command, key, state, flag, ...rest] = args;
  if (command !== "switch" || !key || (state !== "on" && state !== "off")) return null;
  if (flag !== "--reason" || rest.length === 0) return null;
  const reason = rest.join(" ").trim();
  return reason ? { key, enabled: state === "on", reason } : null;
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

const db = openPostgres(url, 1);
try {
  const changed = await db.transaction(async (tx) => {
    await tx.query("SET LOCAL ROLE nuno_ops");
    const [row] = await tx.query<{ changed: boolean }>(
      "SELECT nuno_ops_set_switch($1, $2, $3) AS changed",
      [command.key, command.enabled, command.reason],
    );
    return row?.changed ?? false;
  });
  const state = command.enabled ? "켬" : "끔";
  console.log(
    `기능 스위치 ${command.key}: ${state}${changed ? "" : "(이미 그 값이라 기록만 남김)"}`,
  );
} catch (error) {
  console.error(
    `기능 스위치를 바꾸지 못했다: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
} finally {
  await db.close();
}
