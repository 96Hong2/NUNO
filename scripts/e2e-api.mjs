#!/usr/bin/env node
// e2e 와 로컬 개발에 쓰는 API 서버를 띄운다. docker-compose.yml 의 postgres 서비스(로컬 개발 DB)를 쓴다.
//   node scripts/e2e-api.mjs        nuno_e2e DB 를 지우고 새로 만든다. playwright.config.ts 가 부른다.
//   node scripts/e2e-api.mjs --dev  nuno_dev DB 를 없을 때만 만든다(`pnpm api:dev`). 웹은 pnpm web(8090).
//   node scripts/e2e-api.mjs --remote  개발 서버 DB(RDS)를 쓴다(`pnpm api:rds`). 주소와 비밀번호는 저장소 밖
//     환경 파일(NUNO_RDS_ENV, 기본 ~/.config/nuno/rds.env)의 DATABASE_ADMIN_URL, DATABASE_URL 에서 읽는다.
//     Docker DB 와 시험용 준비는 하지 않고 판 옮기기와 시험 장치 권한(db/dev-grants.sql)만 한다.
//     스위치와 공급사 줄은 그 DB 운영자가 정한다.
// 로컬 DB 는 역할 설정, 판 옮기기, 시험 장치 권한(db/dev-grants.sql),
// 시험용 준비(generate_look, charge_gold, 공유 스위치 둘, twin_reference_upload, 출시 범위 release_scope_2,
// twin_market, profile_follow, feed_posts 켜기, 가짜 공급사 줄, 이번 주부터 다섯 주의 견본 챌린지)를 한 뒤
// 개발 전용 주소를 켠 API 와 작업 worker 를 같은 환경으로 띄운다. 둘 중 하나가 죽으면 다른 것도 내린다.
// 띄우기 전에 결과 폴더에 프리셋 트윈 기본 사진 여섯(판 번호 1 작업의 입력)을 넣는다. 세 경우 모두 같다.
//   --only=api, --only=worker  그 프로세스 하나만 띄운다. 다른 터미널에서 같은 선택지로 나머지 하나를 띄우면
//     둘이 같은 DB, 결과 폴더, 서명 키를 쓰고, 한쪽을 내려도 다른 쪽은 남는다. 이때는 DB 를 지우지 않는다.
//   --s3  결과 사진을 로컬 폴더 대신 S3 호환 서버 Garage(docker-compose.yml 의 s3, 프로필 s3)에 둔다.
//     Garage 를 띄워 버킷과 키를 만들고(scripts/garage.mjs) NUNO_STORAGE=r2 와 R2 설정을 시드, API, worker 에 넘긴다.
//     앱이 받는 사진 주소는 Garage 의 서명 주소(http://localhost:<NUNO_S3_PORT, 기본 39000>)다.
// 로컬 DB 의 시험용 준비에는 하루 전체 예산 기본값도 든다. 판은 기본값을 넣지 않아 없으면 공급사를 부르지 않는다.
// 운영 DB 의 스위치는 운영자 몫이라 이 스크립트가 닿지 않는다.
// 로컬 DB 에는 실제 공급사마다 시험용 설정 줄(꺼 둠, 설정 「생성 공급사」 에서만 고름)도 넣는다.
// --dev 와 --remote 는 저장소 밖 공급사 키 파일(NUNO_PROVIDERS_ENV, 기본 ~/.config/nuno/providers.env)이 있으면 그 키를
// API 와 worker 에 넘긴다. 없으면 가짜 공급사만 쓴다. e2e 는 키 파일을 읽지 않고 공급사 키 환경 변수도 지운다.
// 비밀번호는 docker-compose.yml 과 scripts/test-db.mjs 의 로컬 전용 값이다.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { r2Env, setupGarage } from "./garage.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ADMIN = "postgres:nuno-local";
const API_PASSWORD = "nuno-api-local";
const DB_PORT = Number(process.env.NUNO_DB_PORT ?? 54329);
const dev = process.argv.includes("--dev");
const remote = process.argv.includes("--remote");
const s3 = process.argv.includes("--s3");
const S3_PORT = Number(process.env.NUNO_S3_PORT ?? 39000);
const onlyArg = process.argv.find((arg) => arg.startsWith("--only="));
const only = onlyArg?.slice("--only=".length);
if (only !== undefined && only !== "api" && only !== "worker") {
  console.error(`--only 는 api 나 worker 다. 받은 값: ${only}`);
  process.exit(1);
}
// 로컬 DB 의 하루 전체 예산 기본값(달러). scripts/test-db.mjs 와 같은 값이다.
const LOCAL_DAILY_BUDGET_USD = 1000;

// 결과 사진 서명 주소 키. 이 스크립트로 띄우는 로컬 서버에서만 쓰는 값이다.
const FILE_URL_SECRET = "nuno-local-file-url-secret";

/** 실제 공급사 키를 읽는 환경 변수. 목록은 apps/api/src/generation/provider-catalog.ts 와 같다. */
const PROVIDER_KEY_ENVS = ["ARK_API_KEY", "OPENAI_API_KEY", "FASHN_API_KEY", "GEMINI_API_KEY"];

const target = dev
  ? {
      db: "nuno_dev",
      port: 8787,
      origins: "http://localhost:8090",
      fresh: false,
      resultDir: join(root, "apps/api/.local-results/dev"),
    }
  : {
      db: "nuno_e2e",
      port: Number(process.env.NUNO_E2E_API_PORT ?? 8877),
      origins:
        process.env.NUNO_WEB_ORIGINS ?? `http://localhost:${process.env.NUNO_E2E_PORT ?? 8091}`,
      // 한 프로세스만 띄울 때는 다른 터미널의 프로세스가 같은 DB 를 쓰고 있어 지우지 않는다.
      fresh: only === undefined,
      resultDir: join(root, "apps/api/.local-results/e2e"),
    };

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, encoding: "utf8", ...options });
  if (result.status !== 0) {
    process.stderr.write(result.stdout ?? "");
    process.stderr.write(result.stderr ?? "");
    throw new Error(`멈춤: ${command} ${args.join(" ")}`);
  }
  return result.stdout;
}

const psql = (db, sql, extra = []) =>
  run(
    "docker",
    [
      "compose",
      "exec",
      "-T",
      "postgres",
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-U",
      "postgres",
      "-d",
      db,
      ...extra,
    ],
    { input: sql },
  );
const url = (user, db) => `postgres://${user}@localhost:${DB_PORT}/${db}`;

/** KEY=VALUE 줄만 읽는다. 값을 감싼 따옴표는 벗긴다. */
function readEnvFile(path) {
  const values = {};
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const match = /^([A-Z_][A-Z0-9_]*)=(.*)$/.exec(line.trim());
    if (match) values[match[1]] = match[2].replace(/^"(.*)"$/, "$1");
  }
  return values;
}

if (remote) {
  const envPath = process.env.NUNO_RDS_ENV ?? join(homedir(), ".config/nuno/rds.env");
  const values = readEnvFile(envPath);
  if (!values.DATABASE_ADMIN_URL || !values.DATABASE_URL) {
    console.error(`${envPath} 에 DATABASE_ADMIN_URL 과 DATABASE_URL 이 있어야 한다`);
    process.exit(1);
  }
  run("node", ["apps/api/src/composition/run-migrations.ts"], {
    env: { ...process.env, DATABASE_ADMIN_URL: values.DATABASE_ADMIN_URL },
    stdio: ["ignore", "inherit", "inherit"],
  });
  // 개발 서버는 출시용이 아니라 시험 계정, 시험 골드, 가짜 공급사를 계속 쓴다.
  run("node", ["apps/api/src/composition/dev-grants.ts"], {
    env: { ...process.env, DATABASE_ADMIN_URL: values.DATABASE_ADMIN_URL },
    stdio: ["ignore", "inherit", "inherit"],
  });
  startServers({
    label: "RDS 개발 DB",
    databaseUrl: values.DATABASE_URL,
    port: 8787,
    origins: "http://localhost:8090",
    resultDir: join(root, "apps/api/.local-results/rds"),
  });
} else {
  startLocal();
}

function startLocal() {
  if (spawnSync("docker", ["info"], { stdio: "ignore" }).status !== 0) {
    console.error("Docker 가 꺼져 있다. Docker 를 켠 뒤 다시 돌린다.");
    process.exit(1);
  }

  // 떠 있으면 그대로 두고, 없으면 띄워 건강 확인까지 기다린다.
  run("docker", ["compose", "up", "-d", "--wait", "postgres"]);

  const exists =
    psql("nuno", `SELECT 1 FROM pg_database WHERE datname = '${target.db}';`, [
      "-t",
      "-A",
    ]).trim() === "1";
  if (target.fresh && exists) psql("nuno", `DROP DATABASE ${target.db} WITH (FORCE);`);
  if (target.fresh || !exists) psql("nuno", `CREATE DATABASE ${target.db};`);

  psql(target.db, readFileSync(join(root, "apps/api/db/setup.sql"), "utf8"));
  psql(target.db, `ALTER ROLE nuno_api PASSWORD '${API_PASSWORD}';`);
  run("node", ["apps/api/src/composition/run-migrations.ts"], {
    env: { ...process.env, DATABASE_ADMIN_URL: url(ADMIN, target.db) },
    stdio: ["ignore", "inherit", "inherit"],
  });
  run("node", ["apps/api/src/composition/dev-grants.ts"], {
    env: { ...process.env, DATABASE_ADMIN_URL: url(ADMIN, target.db) },
    stdio: ["ignore", "inherit", "inherit"],
  });

  // 시험용 준비. 가짜 공급사는 이 DB 에서만 켠다.
  psql(
    target.db,
    `UPDATE feature_switches
     SET enabled = true, reason = '로컬 시험 DB', updated_by = 'scripts/e2e-api.mjs', updated_at = now()
   WHERE key IN ('generate_look', 'charge_gold', 'create_share_link', 'view_share_link',
                 'twin_reference_upload', 'lookbook_visibility', 'release_scope_2', 'twin_market',
                 'profile_follow', 'feed_posts', 'wishlist');
   INSERT INTO provider_configs
     (provider, model, model_version, mode, priority, country, max_concurrency, price_usd, enabled)
   VALUES ('fake', 'fake', '1', 'sync', 1, '대한민국', 4, 0.04, true)
   ON CONFLICT (provider, model, model_version, mode) DO NOTHING;
   INSERT INTO cost_budget_defaults (budget_kind, provider, budget_usd, updated_by)
   VALUES ('total', '', ${LOCAL_DAILY_BUDGET_USD}, 'scripts/e2e-api.mjs')
   ON CONFLICT (budget_kind, provider) DO NOTHING;`,
  );
  psql(target.db, run("node", ["apps/api/src/composition/test-provider-rows.ts"]));
  psql(target.db, run("node", ["apps/api/src/composition/seed-challenges.ts"]));

  startServers({
    label: `DB ${target.db}`,
    databaseUrl: url(`nuno_api:${API_PASSWORD}`, target.db),
    port: target.port,
    origins: target.origins,
    resultDir: target.resultDir,
  });
}

/** --s3 이면 개발용 Garage 를 띄우고 R2 설정을 돌려준다. 아니면 빈 값이다. */
function storageEnv() {
  if (!s3) return {};
  run("docker", ["compose", "--profile", "s3", "up", "-d", "--wait", "s3"]);
  setupGarage((args) =>
    run("docker", ["compose", "--profile", "s3", "exec", "-T", "s3", "/garage", ...args]),
  );
  return r2Env(`http://localhost:${S3_PORT}`);
}

/** --dev, --remote 는 키 파일의 빈 칸이 아닌 키를, e2e 는 키를 모두 빈 값으로 넘긴다. */
function providerKeyEnv() {
  if (!dev && !remote) return Object.fromEntries(PROVIDER_KEY_ENVS.map((name) => [name, ""]));
  const path = process.env.NUNO_PROVIDERS_ENV ?? join(homedir(), ".config/nuno/providers.env");
  if (!existsSync(path)) return {};
  const values = readEnvFile(path);
  const keys = Object.fromEntries(
    PROVIDER_KEY_ENVS.filter((name) => (values[name] ?? "").trim() !== "").map((name) => [
      name,
      values[name],
    ]),
  );
  console.log(`공급사 키 파일 ${path}: ${Object.keys(keys).join(", ") || "키 없음"}`);
  return keys;
}

function startServers({ label, databaseUrl, port, origins, resultDir }) {
  const serverEnv = {
    ...process.env,
    ...providerKeyEnv(),
    DATABASE_URL: databaseUrl,
    NUNO_DEV_ROUTES: "1",
    NUNO_WEB_ORIGINS: origins,
    PORT: String(port),
    // 아이폰 시험 빌드가 붙을 때는 Mac 주소(http://<이름>.local:8787)를 넣어 그림 주소가 기기에서 열리게 한다
    NUNO_PUBLIC_API_URL: process.env.NUNO_PUBLIC_API_URL ?? `http://localhost:${port}`,
    NUNO_RESULT_DIR: resultDir,
    NUNO_FILE_URL_SECRET: FILE_URL_SECRET,
    ...storageEnv(),
  };

  // 판 번호 1 작업은 이 사진이 없으면 공급사를 부르지 않고 input_invalid 로 끝난다. 같은 바이트를 다시 써도 된다.
  run("node", ["apps/api/src/composition/seed-preset-twins.ts"], {
    env: serverEnv,
    stdio: ["ignore", "inherit", "inherit"],
  });

  // 함께 띄우는 프로세스. API 와 worker 는 같은 DB, 결과 폴더, 서명 키를 쓴다.
  const processes = [
    ["api", ["apps/api/src/composition/main.ts"]],
    ["worker", ["apps/api/src/composition/worker.ts"]],
  ]
    .filter(([name]) => only === undefined || name === only)
    .map(([name, args]) => {
      const child = spawn(process.execPath, args, { cwd: root, env: serverEnv, stdio: "inherit" });
      child.on("exit", (code, signal) => {
        console.error(
          `${name} 가 끝났다(코드 ${code}, 신호 ${signal}). 이 스크립트가 띄운 것을 내린다`,
        );
        stopAll(code ?? 1);
      });
      return child;
    });

  function stopAll(code) {
    for (const child of processes) if (child.exitCode === null) child.kill("SIGTERM");
    process.exit(code);
  }
  process.on("SIGINT", () => stopAll(0));
  process.on("SIGTERM", () => stopAll(0));

  const started =
    only === undefined
      ? `API http://localhost:${port}, worker`
      : only === "api"
        ? `API http://localhost:${port} 만`
        : "worker 만";
  const storage = s3 ? `결과 버킷 ${serverEnv.NUNO_R2_BUCKET}(Garage ${serverEnv.NUNO_R2_ENDPOINT})` : `결과 폴더 ${resultDir}`;
  console.log(`${label}, ${started}, 웹 출처 ${origins}, ${storage}`);
}
