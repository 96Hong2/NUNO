#!/usr/bin/env node
// `pnpm test:db`: 실제 Postgres 에 붙는 DB 시험을 돈다. docker-compose.yml 의 test-a, test-b 를 nuno-test 이름으로 띄운다.
// COMPOSE_PROJECT_NAME 이 있으면 `<그 이름>-test` 로 띄운다.
// 1. test-a: 빈 DB 에 역할 설정(apps/api/db/setup.sql), 판 옮기기를 처음부터 적용하고,
//    시험 장치 권한(apps/api/db/dev-grants.sql)을 준 뒤 DB 시험을 돈다.
// 2. test-b: 역할만 만든 다른 Postgres 에 test-a 의 pg_dump 를 넣는다. 판 옮기기를 돌리지 않고 같은 DB 시험을 돈다.
//    덤프에 권한이 함께 실려 dev-grants 를 따로 돌리지 않는다.
// 3. 출시 DB 꼴: test-a 의 새 DB nuno_release_check 에 역할과 판만 적용한다(dev-grants 없음).
//    nuno_api 로 시험 계정 로그인 둘과 시험용 함수 셋을 부르고 시험용 표 둘을 읽으면 권한 오류(42501)인지 본다.
// R2 어댑터 시험: 같은 프로젝트로 S3 호환 서버 Garage(test-s3)를 띄워 버킷 둘과 버킷별 키를 만들고 주소와 키를 넘긴다.
// worktree 둘에서 함께 돌릴 때는 COMPOSE_PROJECT_NAME 과 DB 포트 셋에 더해 NUNO_TEST_S3_PORT(기본 39001)도 서로 다르게 준다.
// NUNO_TEST_R2_DEV_ENV 와 NUNO_TEST_R2_RELEASE_ENV 에 실제 R2 설정 파일(NUNO_R2_* 꼴) 경로를 주면
// R2 어댑터 시험이 Garage 대신 그 버킷 둘에 붙는다. 둘 중 하나만 주면 멈춘다.
// 끝나면 시험 컨테이너를 지운다. 로컬 개발 DB(postgres 서비스)는 건드리지 않는다.
// `pnpm db:local`(--local): 로컬 개발 DB nuno 에 역할, 판, 시험 장치 권한을 적용한다.
// 두 경우 모두 하루 전체 예산 기본값을 넉넉히 넣는다. 판은 기본값을 넣지 않아 없으면 상한 0원이다.
// Docker 가 없으면 건너뛰지 않고 멈춘다. 비밀번호는 docker-compose.yml 과 여기의 로컬 전용 값이다.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { GARAGE_BUCKETS, setupGarage } from "./garage.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ADMIN = "postgres:nuno-local";
const API_PASSWORD = "nuno-api-local";
const local = process.argv.includes("--local");
// worktree 여럿이 함께 돌 때는 COMPOSE_PROJECT_NAME 을 서로 다르게 준다. 시험 컨테이너는 그 이름 뒤에 -test 를 붙인다.
const testProject = process.env.COMPOSE_PROJECT_NAME
  ? `${process.env.COMPOSE_PROJECT_NAME}-test`
  : "nuno-test";
const project = local ? ["compose"] : ["compose", "-p", testProject, "--profile", "test"];
const PORTS = {
  postgres: Number(process.env.NUNO_DB_PORT ?? 54329),
  "test-a": Number(process.env.NUNO_TEST_DB_PORT ?? 54330),
  "test-b": Number(process.env.NUNO_TEST_RESTORE_PORT ?? 54331),
  "test-s3": Number(process.env.NUNO_TEST_S3_PORT ?? 39001),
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

const docker = (args, options) => run("docker", [...project, ...args], options);
const psql = (service, sql, extra = []) =>
  docker(
    [
      "exec",
      "-T",
      service,
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-U",
      "postgres",
      "-d",
      "nuno",
      ...extra,
    ],
    {
      input: sql,
    },
  );
const url = (user, service, db = "nuno") => `postgres://${user}@localhost:${PORTS[service]}/${db}`;

/** 역할을 만들고 로컬 비밀번호를 넣는다. 개발 서버에서는 관리자가 setup.sql 만 돌리고 비밀번호는 따로 넣는다. */
function setupRoles(service) {
  psql(service, readFileSync(join(root, "apps/api/db/setup.sql"), "utf8"));
  psql(service, `ALTER ROLE nuno_api PASSWORD '${API_PASSWORD}';`);
}

/** 로컬 DB 의 하루 전체 예산 기본값(달러). 이미 있으면 그대로 둔다. 개발 서버와 운영 DB 에는 넣지 않는다. */
const LOCAL_DAILY_BUDGET_USD = 1000;
function localBudget(service) {
  psql(
    service,
    `INSERT INTO cost_budget_defaults (budget_kind, provider, budget_usd, updated_by)
     VALUES ('total', '', ${LOCAL_DAILY_BUDGET_USD}, 'scripts/test-db.mjs')
     ON CONFLICT (budget_kind, provider) DO NOTHING;`,
  );
}

function migrate(service, db = "nuno") {
  run("node", ["apps/api/src/composition/run-migrations.ts"], {
    env: { ...process.env, DATABASE_ADMIN_URL: url(ADMIN, service, db) },
    stdio: "inherit",
  });
}

/** 개발 DB 와 시험 DB 에만 시험 장치 권한을 준다. 출시 DB 꼴 확인 DB 에는 돌리지 않는다. */
function devGrants(service) {
  run("node", ["apps/api/src/composition/dev-grants.ts"], {
    env: { ...process.env, DATABASE_ADMIN_URL: url(ADMIN, service) },
    stdio: "inherit",
  });
}

const RELEASE_DB = "nuno_release_check";
/** 출시용 DB 에서 nuno_api 가 부르지 못해야 하는 시험 장치. */
const TEST_ONLY = [
  "SELECT * FROM nuno_dev_sign_in('release-check', '\\x00'::bytea, now(), now())",
  "SELECT * FROM nuno_sign_in('dev', 'release-check', '\\x00'::bytea, now(), now())",
  "SELECT nuno_grant_test_gold(gen_random_uuid(), 1, now())",
  "SELECT nuno_dev_set_provider_mode(gen_random_uuid(), 'succeed', 0, false)",
  "SELECT nuno_dev_add_fake_purchase(gen_random_uuid(), 'gold_10', 0, false, now())",
  "SELECT count(*) FROM dev_provider_modes",
  "SELECT count(*) FROM dev_fake_purchases",
  "SELECT nuno_dev_set_provider_choice(gen_random_uuid(), NULL)",
  "SELECT count(*) FROM dev_provider_choices",
];

/** 출시용 DB 에서 nuno_api 가 닉네임에 닿는 길. 세 함수는 부르고, 사용자 표는 직접 읽지도 쓰지도 못한다. */
const NICKNAME_ALLOWED = [
  "SELECT nuno_nickname_available(gen_random_uuid(), 'release-check')",
  "SELECT nuno_user_nickname(gen_random_uuid())",
];
const NICKNAME_DENIED = [
  "SELECT nickname FROM users LIMIT 1",
  "UPDATE users SET nickname = 'release-check' WHERE false",
];

/** 출시용 DB 에서 nuno_api 가 트윈 마켓에 닿는 길. 두 함수는 부르고, 두 표는 직접 읽지도 쓰지도 못한다. */
const MARKET_ALLOWED = [
  "SELECT count(*) FROM nuno_market_items(NULL)",
  "SELECT * FROM nuno_buy_market_items(gen_random_uuid(), 'release-check', ARRAY['hair:layered'], 20, now())",
];
const MARKET_DENIED = [
  "SELECT count(*) FROM market_items",
  "SELECT count(*) FROM market_ownerships",
  "INSERT INTO market_items (id, kind, code, price_gold, sort) VALUES ('hair:x', 'hair', 'x', 1, 99)",
  "INSERT INTO market_ownerships (user_id, item_id, transaction_id, created_at) VALUES (gen_random_uuid(), 'hair:layered', gen_random_uuid(), now())",
];

/** 출시용 DB 에서 nuno_api 가 공개 범위에 닿는 길. 함수는 부르고, 공개 범위 칸과 대표 룩 표는 직접 쓰거나 읽지 못한다. */
const VISIBILITY_ALLOWED = [
  "SELECT * FROM nuno_set_lookbook_visibility(gen_random_uuid(), gen_random_uuid(), 'public', '{}')",
  "SELECT * FROM nuno_set_look_public(gen_random_uuid(), gen_random_uuid(), true)",
  "SELECT * FROM nuno_publish_look(gen_random_uuid(), gen_random_uuid())",
  "SELECT * FROM nuno_move_look(gen_random_uuid(), gen_random_uuid(), gen_random_uuid())",
  "SELECT * FROM nuno_featured_looks(gen_random_uuid())",
  "SELECT nuno_set_featured_looks(gen_random_uuid(), '{}', 3)",
  "SELECT nuno_user_visibility(gen_random_uuid())",
  "SELECT nuno_init_user_visibility(gen_random_uuid(), 'public')",
  "SELECT * FROM nuno_visible_lookbook_looks(gen_random_uuid(), NULL)",
  "SELECT * FROM nuno_visible_featured_looks(gen_random_uuid(), NULL)",
];
const VISIBILITY_DENIED = [
  "UPDATE lookbooks SET visibility = 'public' WHERE false",
  "INSERT INTO lookbooks (user_id, title, created_at, visibility) SELECT gen_random_uuid(), 'x', now(), 'public' WHERE false",
  "UPDATE looks SET is_public = true WHERE false",
  "UPDATE looks SET lookbook_id = NULL WHERE false",
  "INSERT INTO looks (user_id, result_id, saved_at, is_public) SELECT gen_random_uuid(), gen_random_uuid(), now(), true WHERE false",
  "UPDATE users SET profile_visibility = 'public' WHERE false",
  "SELECT count(*) FROM featured_looks",
  "SELECT nuno_prune_featured_looks(gen_random_uuid())",
];

/** 출시용 DB 에서 nuno_api 가 프로필과 팔로우에 닿는 길. 함수는 부르고, 팔로우 표와 공개 프로필 칸, 열림 판정은 권한 오류다. */
const SOCIAL_ALLOWED = [
  "SELECT nuno_follow(gen_random_uuid(), gen_random_uuid(), now())",
  "SELECT nuno_unfollow(gen_random_uuid(), gen_random_uuid())",
  "SELECT * FROM nuno_social_profile(gen_random_uuid(), gen_random_uuid())",
  "SELECT * FROM nuno_follow_list(gen_random_uuid(), gen_random_uuid(), 'followers', '', 100)",
  "SELECT * FROM nuno_visible_worn_items(gen_random_uuid(), gen_random_uuid())",
  "SELECT nuno_set_public_profile(gen_random_uuid(), NULL, '{}', '{}')",
  "SELECT * FROM nuno_share_link_owner('release-check', gen_random_uuid(), now())",
  "SELECT nuno_block_user(gen_random_uuid(), gen_random_uuid(), now())",
];
const SOCIAL_DENIED = [
  "SELECT count(*) FROM follows",
  "INSERT INTO follows (follower_id, followee_id, created_at) SELECT gen_random_uuid(), gen_random_uuid(), now() WHERE false",
  "UPDATE users SET public_bio = 'release-check' WHERE false",
  "SELECT nuno_social_open(gen_random_uuid(), gen_random_uuid())",
  "SELECT nuno_social_row_visible(gen_random_uuid(), gen_random_uuid())",
];
/** 출시용 DB 에서 nuno_api 가 결과의 트윈 키와 작업의 입은 옷에 닿는 길. 함수는 부르고, 작업 입력 목록은 직접 읽지 못한다. */
const TWIN_PRESET_ALLOWED = [
  "SELECT nuno_result_twin_preset(gen_random_uuid(), gen_random_uuid())",
  "SELECT * FROM nuno_job_worn(gen_random_uuid(), gen_random_uuid())",
];
const TWIN_PRESET_DENIED = ["SELECT input_manifest FROM generation_jobs LIMIT 1"];

/** 출시용 DB 에서 nuno_api 가 피드와 게시물에 닿는 길. 함수는 부르고, 세 표와 열림 판정은 권한 오류다. */
const FEED_ALLOWED = [
  "SELECT * FROM nuno_create_post(gen_random_uuid(), gen_random_uuid(), 't', '', '{}', false, 'public', 'release-check', NULL, current_date, now())",
  "SELECT * FROM nuno_current_challenge(gen_random_uuid(), current_date)",
  "SELECT * FROM nuno_challenge_posts(gen_random_uuid(), gen_random_uuid(), 3)",
  "SELECT * FROM nuno_feed(gen_random_uuid(), 'recommended', NULL, NULL, 20)",
  "SELECT * FROM nuno_feed_stories(gen_random_uuid(), 30)",
  "SELECT * FROM nuno_post_detail(gen_random_uuid(), gen_random_uuid())",
  "SELECT * FROM nuno_user_posts(gen_random_uuid(), gen_random_uuid(), 30)",
  "SELECT * FROM nuno_user_posts(gen_random_uuid(), gen_random_uuid(), NULL, NULL, 30)",
  "SELECT nuno_delete_post(gen_random_uuid(), gen_random_uuid())",
  "SELECT nuno_hide_post(gen_random_uuid(), gen_random_uuid(), now())",
  "SELECT * FROM nuno_post_comments(gen_random_uuid(), gen_random_uuid(), NULL, NULL, 100)",
  "SELECT * FROM nuno_add_comment(gen_random_uuid(), gen_random_uuid(), 'x', now())",
  "SELECT nuno_delete_comment(gen_random_uuid(), gen_random_uuid())",
  "SELECT nuno_hide_comment(gen_random_uuid(), gen_random_uuid(), now())",
  "SELECT * FROM nuno_report_post(gen_random_uuid(), gen_random_uuid(), 'other', NULL, now())",
  "SELECT * FROM nuno_report_comment(gen_random_uuid(), gen_random_uuid(), 'other', NULL, now())",
  "SELECT nuno_my_result_post(gen_random_uuid(), gen_random_uuid())",
];
const FEED_DENIED = [
  "SELECT count(*) FROM posts",
  "INSERT INTO posts (user_id, result_id, title, visibility, client_request_id, created_at) SELECT gen_random_uuid(), gen_random_uuid(), 't', 'public', 'x', now() WHERE false",
  "SELECT count(*) FROM post_comments",
  "INSERT INTO post_comments (post_id, user_id, body, created_at) SELECT gen_random_uuid(), gen_random_uuid(), 'x', now() WHERE false",
  "SELECT count(*) FROM hidden_posts",
  "INSERT INTO hidden_posts (user_id, post_id, created_at) SELECT gen_random_uuid(), gen_random_uuid(), now() WHERE false",
  "SELECT nuno_post_visible(gen_random_uuid(), gen_random_uuid())",
  "SELECT nuno_feed_on()",
  "SELECT count(*) FROM challenges",
  "INSERT INTO challenges (week_start, title, created_by) SELECT current_date, 't', 'x' WHERE false",
  "SELECT * FROM nuno_challenge_open_posts(gen_random_uuid(), gen_random_uuid())",
  "SELECT nuno_ops_add_challenge(current_date, 't')",
  "SELECT nuno_ops_remove_challenge(gen_random_uuid())",
  "SELECT nuno_ops_restore_challenge(gen_random_uuid())",
  "SELECT nuno_post_like_count(gen_random_uuid())",
  "SELECT nuno_blocks_hide_comments()",
  "SELECT nuno_comments_block_guard()",
];
/** 판 37 이 지운 9인자 「올리기」 함수. 없어야 한다(42883) */
const FEED_REMOVED = [
  "SELECT * FROM nuno_create_post(gen_random_uuid(), gen_random_uuid(), 't', '', '{}', false, 'public', 'release-check', now())",
];

/** 출시용 DB 에서 nuno_api 가 탐색에 닿는 길. 읽기 함수는 부르고, 사용자와 팔로우 표, 내부 판정 함수는 권한 오류다. */
const EXPLORE_ALLOWED = [
  "SELECT * FROM nuno_explore_creators(gen_random_uuid(), now(), 10)",
  "SELECT * FROM nuno_explore_posts(gen_random_uuid(), now(), 0, 20)",
  "SELECT * FROM nuno_explore_looks(gen_random_uuid(), 0, 10)",
  "SELECT * FROM nuno_find_posts(gen_random_uuid(), '', '{}', NULL, NULL, 20)",
  "SELECT * FROM nuno_find_users(gen_random_uuid(), '', NULL, NULL, 50)",
  "SELECT * FROM nuno_trending_tags(gen_random_uuid(), now(), '{오피스룩}', 2, 8)",
];
const EXPLORE_DENIED = [
  "SELECT count(*) FROM users",
  "SELECT count(*) FROM follows",
  "SELECT nuno_post_listable(gen_random_uuid(), gen_random_uuid())",
  "SELECT nuno_post_commenters(gen_random_uuid(), gen_random_uuid(), gen_random_uuid())",
];

/** 출시용 DB 에서 nuno_api 가 찜, 좋아요, 게시물 저장에 닿는 길. 함수는 부르고, 네 표와 스위치 판정, 트리거 함수는 권한 오류다. */
const WISH_LIKE_ALLOWED = [
  "SELECT nuno_wish_add(gen_random_uuid(), 'sample', 'w01', now())",
  "SELECT * FROM nuno_wish_batch(gen_random_uuid(), '{w01}', now())",
  "SELECT nuno_wish_remove(gen_random_uuid(), 'sample', 'w01')",
  "SELECT * FROM nuno_wishlist(gen_random_uuid())",
  "SELECT * FROM nuno_wish_state(gen_random_uuid(), 'sample', 'w01')",
  "SELECT nuno_like_post(gen_random_uuid(), gen_random_uuid(), now())",
  "SELECT nuno_unlike_post(gen_random_uuid(), gen_random_uuid())",
  "SELECT nuno_like_comment(gen_random_uuid(), gen_random_uuid(), now())",
  "SELECT nuno_unlike_comment(gen_random_uuid(), gen_random_uuid())",
  "SELECT * FROM nuno_post_like_states(gen_random_uuid(), ARRAY[gen_random_uuid()])",
  "SELECT * FROM nuno_comment_like_states(gen_random_uuid(), ARRAY[gen_random_uuid()])",
  "SELECT nuno_save_post(gen_random_uuid(), gen_random_uuid(), now())",
  "SELECT nuno_unsave_post(gen_random_uuid(), gen_random_uuid())",
  "SELECT * FROM nuno_post_save_states(gen_random_uuid(), ARRAY[gen_random_uuid()])",
  "SELECT * FROM nuno_saved_posts(gen_random_uuid(), NULL, NULL, 1)",
  "SELECT * FROM nuno_liked_posts(gen_random_uuid(), NULL, NULL, 1)",
];
const WISH_LIKE_DENIED = [
  "SELECT count(*) FROM wishlist_items",
  "INSERT INTO wishlist_items (user_id, item_kind, item_key, created_at) SELECT gen_random_uuid(), 'sample', 'w01', now() WHERE false",
  "SELECT count(*) FROM post_likes",
  "INSERT INTO post_likes (user_id, post_id, created_at) SELECT gen_random_uuid(), gen_random_uuid(), now() WHERE false",
  "SELECT count(*) FROM comment_likes",
  "INSERT INTO comment_likes (user_id, comment_id, created_at) SELECT gen_random_uuid(), gen_random_uuid(), now() WHERE false",
  "SELECT nuno_wish_kind_open('sample')",
  "SELECT count(*) FROM post_saves",
  "INSERT INTO post_saves (user_id, post_id, created_at) SELECT gen_random_uuid(), gen_random_uuid(), now() WHERE false",
  "SELECT nuno_blocks_drop_saves()",
];

/** 출시용 DB 에서 nuno_api 가 소셜 알림에 닿는 길. 읽기 함수는 부르고, 알림 표와 판정 함수는 권한 오류다. */
const SOCIAL_NOTIFICATION_ALLOWED = [
  "SELECT * FROM nuno_social_notifications(gen_random_uuid(), now() - interval '30 days', now(), 50)",
];
const SOCIAL_NOTIFICATION_DENIED = [
  "SELECT count(*) FROM social_notifications",
  "INSERT INTO social_notifications (recipient_id, actor_id, kind, created_at) SELECT gen_random_uuid(), gen_random_uuid(), 'follow', now() WHERE false",
  "SELECT nuno_social_notify_allowed(gen_random_uuid(), gen_random_uuid())",
];

/** nuno_api 로 SQL 한 줄을 돌려 종료 코드와 SQLSTATE 가 든 출력을 돌려준다. */
function asApi(service, db, sql) {
  const result = spawnSync(
    "docker",
    [
      ...project,
      "exec",
      "-T",
      service,
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-v",
      "VERBOSITY=verbose",
      "-X",
      "-q",
      "-t",
      "-A",
      "-U",
      "nuno_api",
      "-d",
      db,
      "-c",
      sql,
    ],
    { cwd: root, encoding: "utf8" },
  );
  return { status: result.status, output: `${result.stdout}${result.stderr}`.trim() };
}

/** 빈 DB 에 역할과 판만 적용한 출시 DB 꼴에서 시험 장치가 권한 오류인지 본다. */
function releaseCheck(service) {
  psql(service, `CREATE DATABASE ${RELEASE_DB};`);
  docker(
    [
      "exec",
      "-T",
      service,
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-U",
      "postgres",
      "-d",
      RELEASE_DB,
    ],
    { input: readFileSync(join(root, "apps/api/db/setup.sql"), "utf8") },
  );
  migrate(service, RELEASE_DB);
  // nuno_api 가 이 DB 에 붙어 다른 함수는 부를 수 있어야 권한 오류가 시험 장치 탓이라고 말할 수 있다.
  const control = asApi(service, RELEASE_DB, "SELECT count(*) FROM feature_switches");
  if (control.status !== 0)
    throw new Error(`nuno_api 로 기능 스위치를 읽지 못했다: ${control.output}`);
  console.log(`출시 DB 꼴 ${RELEASE_DB}: nuno_api 로 기능 스위치 ${control.output}줄을 읽음`);
  // 출시 범위 스위치는 꺼진 채 시작해야 1차 출시 화면만 보인다.
  const scope = asApi(
    service,
    RELEASE_DB,
    "SELECT enabled FROM feature_switches WHERE key = 'release_scope_2'",
  );
  if (scope.status !== 0 || scope.output.trim() !== "f")
    throw new Error(`출시 DB 꼴에서 release_scope_2 가 꺼짐이 아니다: ${scope.output}`);
  console.log(`  출시 범위 스위치 release_scope_2: 꺼짐`);
  const leaks = [];
  for (const sql of TEST_ONLY) {
    const { status, output } = asApi(service, RELEASE_DB, sql);
    const denied = status !== 0 && output.includes("42501");
    console.log(`  ${denied ? "권한 오류" : "새어 나감"}: ${sql}\n    ${output.split("\n")[0]}`);
    if (!denied) leaks.push(sql);
  }
  if (leaks.length > 0)
    throw new Error(`출시 DB 꼴에서 nuno_api 가 시험 장치를 썼다: ${leaks.join(", ")}`);

  // 저장 함수는 없는 사용자에 P0002 를 낸다. 권한 오류(42501)가 아니면 부를 수 있는 것이다.
  const save = asApi(service, RELEASE_DB, "SELECT nuno_set_nickname(gen_random_uuid(), 'release-check')");
  const nicknameErrors = [];
  if (!save.output.includes("P0002")) nicknameErrors.push(`nuno_set_nickname: ${save.output}`);
  for (const sql of NICKNAME_ALLOWED) {
    const { status, output } = asApi(service, RELEASE_DB, sql);
    if (status !== 0) nicknameErrors.push(`${sql}: ${output}`);
  }
  for (const sql of NICKNAME_DENIED) {
    const { status, output } = asApi(service, RELEASE_DB, sql);
    if (status === 0 || !output.includes("42501")) nicknameErrors.push(`${sql}: ${output}`);
  }
  console.log(`  닉네임 함수 셋은 부르고 사용자 표는 권한 오류: ${nicknameErrors.length === 0 ? "확인" : "어긋남"}`);
  if (nicknameErrors.length > 0)
    throw new Error(`출시 DB 꼴의 닉네임 권한이 어긋났다: ${nicknameErrors.join(" / ")}`);

  const marketErrors = [];
  for (const sql of MARKET_ALLOWED) {
    const { status, output } = asApi(service, RELEASE_DB, sql);
    if (status !== 0) marketErrors.push(`${sql}: ${output}`);
  }
  for (const sql of MARKET_DENIED) {
    const { status, output } = asApi(service, RELEASE_DB, sql);
    if (status === 0 || !output.includes("42501")) marketErrors.push(`${sql}: ${output}`);
  }
  const marketSwitch = asApi(
    service,
    RELEASE_DB,
    "SELECT enabled FROM feature_switches WHERE key = 'twin_market'",
  );
  if (marketSwitch.output !== "f") marketErrors.push(`twin_market 스위치: ${marketSwitch.output}`);
  console.log(
    `  트윈 마켓 함수 둘은 부르고 표 둘은 권한 오류, 스위치 꺼짐: ${marketErrors.length === 0 ? "확인" : "어긋남"}`,
  );
  if (marketErrors.length > 0)
    throw new Error(`출시 DB 꼴의 트윈 마켓 권한이 어긋났다: ${marketErrors.join(" / ")}`);

  const visibilityErrors = [];
  for (const sql of VISIBILITY_ALLOWED) {
    const { status, output } = asApi(service, RELEASE_DB, sql);
    // 없는 사용자에 P0002 를 내는 함수도 권한 오류(42501)가 아니면 부를 수 있는 것이다.
    if (status !== 0 && (output.includes("42501") || !output.includes("P0002")))
      visibilityErrors.push(`${sql}: ${output}`);
  }
  for (const sql of VISIBILITY_DENIED) {
    const { status, output } = asApi(service, RELEASE_DB, sql);
    if (status === 0 || !output.includes("42501")) visibilityErrors.push(`${sql}: ${output}`);
  }
  console.log(`  공개 범위 함수는 부르고 공개 범위 칸과 대표 룩 표는 권한 오류: ${visibilityErrors.length === 0 ? "확인" : "어긋남"}`);
  if (visibilityErrors.length > 0)
    throw new Error(`출시 DB 꼴의 공개 범위 권한이 어긋났다: ${visibilityErrors.join(" / ")}`);

  const socialErrors = [];
  for (const sql of SOCIAL_ALLOWED) {
    const { status, output } = asApi(service, RELEASE_DB, sql);
    // 없는 사용자에 P0002 를 내는 함수도 권한 오류(42501)가 아니면 부를 수 있는 것이다.
    if (status !== 0 && (output.includes("42501") || !output.includes("P0002")))
      socialErrors.push(`${sql}: ${output}`);
  }
  for (const sql of SOCIAL_DENIED) {
    const { status, output } = asApi(service, RELEASE_DB, sql);
    if (status === 0 || !output.includes("42501")) socialErrors.push(`${sql}: ${output}`);
  }
  const socialSwitch = asApi(
    service,
    RELEASE_DB,
    "SELECT enabled FROM feature_switches WHERE key = 'profile_follow'",
  );
  if (socialSwitch.output !== "f") socialErrors.push(`profile_follow 스위치: ${socialSwitch.output}`);
  console.log(
    `  프로필과 팔로우 함수는 부르고 팔로우 표와 공개 프로필 칸은 권한 오류, 스위치 꺼짐: ${socialErrors.length === 0 ? "확인" : "어긋남"}`,
  );
  if (socialErrors.length > 0)
    throw new Error(`출시 DB 꼴의 프로필과 팔로우 권한이 어긋났다: ${socialErrors.join(" / ")}`);
  const twinPresetErrors = [];
  for (const sql of TWIN_PRESET_ALLOWED) {
    const { status, output } = asApi(service, RELEASE_DB, sql);
    if (status !== 0) twinPresetErrors.push(`${sql}: ${output}`);
  }
  for (const sql of TWIN_PRESET_DENIED) {
    const { status, output } = asApi(service, RELEASE_DB, sql);
    if (status === 0 || !output.includes("42501")) twinPresetErrors.push(`${sql}: ${output}`);
  }
  console.log(`  트윈 키 함수는 부르고 작업 입력 목록은 권한 오류: ${twinPresetErrors.length === 0 ? "확인" : "어긋남"}`);
  if (twinPresetErrors.length > 0)
    throw new Error(`출시 DB 꼴의 트윈 키 권한이 어긋났다: ${twinPresetErrors.join(" / ")}`);

  const feedErrors = [];
  for (const sql of FEED_ALLOWED) {
    const { status, output } = asApi(service, RELEASE_DB, sql);
    if (status !== 0) feedErrors.push(`${sql}: ${output}`);
  }
  for (const sql of FEED_DENIED) {
    const { status, output } = asApi(service, RELEASE_DB, sql);
    if (status === 0 || !output.includes("42501")) feedErrors.push(`${sql}: ${output}`);
  }
  for (const sql of FEED_REMOVED) {
    const { status, output } = asApi(service, RELEASE_DB, sql);
    if (status === 0 || !output.includes("42883")) feedErrors.push(`${sql}: ${output}`);
  }
  const feedSwitch = asApi(service, RELEASE_DB, "SELECT enabled FROM feature_switches WHERE key = 'feed_posts'");
  if (feedSwitch.output !== "f") feedErrors.push(`feed_posts 스위치: ${feedSwitch.output}`);
  // 판은 챌린지 행을 넣지 않는다. 출시 DB 에 챌린지를 넣는 것은 운영 명령이다.
  const challengeRows = docker(
    ["exec", "-T", service, "psql", "-v", "ON_ERROR_STOP=1", "-q", "-t", "-A", "-U", "postgres", "-d", RELEASE_DB],
    { input: "SELECT count(*) FROM challenges;" },
  ).trim();
  if (challengeRows !== "0") feedErrors.push(`판만 적용한 DB 의 챌린지 행: ${challengeRows}`);
  console.log(
    `  피드, 게시물, 챌린지 함수는 부르고 게시물, 댓글, 숨김, 챌린지 표와 열림 판정, 운영 함수는 권한 오류, 9인자 올리기 없음, 스위치 꺼짐: ${feedErrors.length === 0 ? "확인" : "어긋남"}`,
  );
  if (feedErrors.length > 0)
    throw new Error(`출시 DB 꼴의 피드와 게시물 권한이 어긋났다: ${feedErrors.join(" / ")}`);

  const exploreErrors = [];
  for (const sql of EXPLORE_ALLOWED) {
    const { status, output } = asApi(service, RELEASE_DB, sql);
    if (status !== 0) exploreErrors.push(`${sql}: ${output}`);
  }
  for (const sql of EXPLORE_DENIED) {
    const { status, output } = asApi(service, RELEASE_DB, sql);
    if (status === 0 || !output.includes("42501")) exploreErrors.push(`${sql}: ${output}`);
  }
  console.log(
    `  탐색 읽기 함수는 부르고 사용자, 팔로우 표와 내부 판정 함수는 권한 오류: ${exploreErrors.length === 0 ? "확인" : "어긋남"}`,
  );
  if (exploreErrors.length > 0) throw new Error(`출시 DB 꼴의 탐색 권한이 어긋났다: ${exploreErrors.join(" / ")}`);
  const wishLikeErrors = [];
  for (const sql of WISH_LIKE_ALLOWED) {
    const { status, output } = asApi(service, RELEASE_DB, sql);
    if (status !== 0) wishLikeErrors.push(`${sql}: ${output}`);
  }
  for (const sql of WISH_LIKE_DENIED) {
    const { status, output } = asApi(service, RELEASE_DB, sql);
    if (status === 0 || !output.includes("42501")) wishLikeErrors.push(`${sql}: ${output}`);
  }
  const wishSwitch = asApi(service, RELEASE_DB, "SELECT enabled FROM feature_switches WHERE key = 'wishlist'");
  if (wishSwitch.output !== "f") wishLikeErrors.push(`wishlist 스위치: ${wishSwitch.output}`);
  console.log(
    `  찜, 좋아요, 게시물 저장 함수는 부르고 찜, 좋아요, 저장 표와 스위치 판정은 권한 오류, 스위치 꺼짐: ${wishLikeErrors.length === 0 ? "확인" : "어긋남"}`,
  );
  if (wishLikeErrors.length > 0)
    throw new Error(`출시 DB 꼴의 찜과 좋아요 권한이 어긋났다: ${wishLikeErrors.join(" / ")}`);
  const socialNotificationErrors = [];
  for (const sql of SOCIAL_NOTIFICATION_ALLOWED) {
    const { status, output } = asApi(service, RELEASE_DB, sql);
    if (status !== 0) socialNotificationErrors.push(`${sql}: ${output}`);
  }
  for (const sql of SOCIAL_NOTIFICATION_DENIED) {
    const { status, output } = asApi(service, RELEASE_DB, sql);
    if (status === 0 || !output.includes("42501")) socialNotificationErrors.push(`${sql}: ${output}`);
  }
  console.log(
    `  소셜 알림 읽기 함수는 부르고 알림 표와 판정 함수는 권한 오류: ${socialNotificationErrors.length === 0 ? "확인" : "어긋남"}`,
  );
  if (socialNotificationErrors.length > 0)
    throw new Error(`출시 DB 꼴의 소셜 알림 권한이 어긋났다: ${socialNotificationErrors.join(" / ")}`);
}

/** NUNO_R2_* 꼴 설정 파일을 읽는다. 값은 출력하지 않는다. */
function readR2Env(file) {
  const values = Object.fromEntries(
    readFileSync(file, "utf8")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#") && line.includes("="))
      .map((line) => [
        line.slice(0, line.indexOf("=")).trim(),
        line
          .slice(line.indexOf("=") + 1)
          .trim()
          .replace(/^"(.*)"$/, "$1"),
      ]),
  );
  const names = ["NUNO_R2_ENDPOINT", "NUNO_R2_BUCKET", "NUNO_R2_ACCESS_KEY_ID", "NUNO_R2_SECRET_ACCESS_KEY"];
  const missing = names.filter((name) => !values[name]);
  if (missing.length > 0) throw new Error(`${file} 에 ${missing.join(", ")} 이 없다`);
  return {
    endpoint: values.NUNO_R2_ENDPOINT,
    bucket: values.NUNO_R2_BUCKET,
    accessKeyId: values.NUNO_R2_ACCESS_KEY_ID,
    secretAccessKey: values.NUNO_R2_SECRET_ACCESS_KEY,
  };
}

/** R2 어댑터 시험이 붙을 버킷 둘. 실제 R2 설정 파일이 없으면 Garage 다. */
function s3Targets() {
  const devFile = process.env.NUNO_TEST_R2_DEV_ENV;
  const releaseFile = process.env.NUNO_TEST_R2_RELEASE_ENV;
  if (!devFile && !releaseFile) {
    const endpoint = `http://127.0.0.1:${PORTS["test-s3"]}`;
    return {
      dev: { endpoint, ...GARAGE_BUCKETS.dev },
      release: { endpoint, ...GARAGE_BUCKETS.release },
    };
  }
  if (!devFile || !releaseFile) {
    throw new Error("NUNO_TEST_R2_DEV_ENV 와 NUNO_TEST_R2_RELEASE_ENV 는 함께 준다");
  }
  const dev = readR2Env(devFile);
  const release = readR2Env(releaseFile);
  if (dev.endpoint !== release.endpoint) throw new Error("두 R2 설정의 NUNO_R2_ENDPOINT 가 다르다");
  console.log(`R2 어댑터 시험: 실제 R2 버킷 ${dev.bucket}, ${release.bucket}`);
  return { dev, release };
}

const maxVersion = (service) =>
  psql(service, "SELECT max(version) FROM schema_migrations;", ["-t", "-A"]).trim();

function dbTests(service, s3) {
  run("pnpm", ["exec", "vitest", "run", "-c", "vitest.db.config.ts"], {
    stdio: "inherit",
    env: {
      ...process.env,
      TEST_DATABASE_API_URL: url(`nuno_api:${API_PASSWORD}`, service),
      // 시험이 행 수를 세고, 스위치와 공급사 줄을 넣었다 되돌릴 때 쓰는 관리자 주소.
      TEST_DATABASE_ADMIN_URL: url(ADMIN, service),
      // R2 어댑터 시험이 붙는 버킷 둘(기본 Garage). 시험마다 새 사용자 ID 접두어를 써서 두 회차가 서로 흔들지 않는다.
      TEST_S3_ENDPOINT: s3.dev.endpoint,
      TEST_S3_BUCKET: s3.dev.bucket,
      TEST_S3_ACCESS_KEY_ID: s3.dev.accessKeyId,
      TEST_S3_SECRET_ACCESS_KEY: s3.dev.secretAccessKey,
      TEST_S3_OTHER_BUCKET: s3.release.bucket,
      TEST_S3_OTHER_ACCESS_KEY_ID: s3.release.accessKeyId,
      TEST_S3_OTHER_SECRET_ACCESS_KEY: s3.release.secretAccessKey,
    },
  });
}

if (spawnSync("docker", ["info"], { stdio: "ignore" }).status !== 0) {
  console.error("Docker 가 꺼져 있다. Docker 를 켠 뒤 다시 돌린다(DB 시험은 건너뛰지 않는다).");
  process.exit(1);
}

if (local) {
  docker(["up", "-d", "--wait", "postgres"]);
  setupRoles("postgres");
  migrate("postgres");
  devGrants("postgres");
  localBudget("postgres");
  console.log(`로컬 개발 DB: ${url("nuno_api:<로컬 비밀번호>", "postgres")}`);
  process.exit(0);
}

let failed = false;
const s3 = s3Targets();
try {
  docker(["down", "-v"]);
  docker(["up", "-d", "--wait", "test-a", "test-b", "test-s3"]);
  setupGarage((args) => docker(["exec", "-T", "test-s3", "/garage", ...args]));
  setupRoles("test-a");
  migrate("test-a");
  devGrants("test-a");
  localBudget("test-a");
  console.log("DB 시험 1/2: 판을 옮긴 test-a");
  dbTests("test-a", s3);

  const dump = docker(["exec", "-T", "test-a", "pg_dump", "-U", "postgres", "-d", "nuno"], {
    maxBuffer: 64 * 1024 * 1024,
  });
  setupRoles("test-b");
  psql("test-b", dump);
  const [from, to] = [maxVersion("test-a"), maxVersion("test-b")];
  if (from !== to) throw new Error(`복원한 판 번호가 다르다: test-a ${from}, test-b ${to}`);
  console.log(`DB 시험 2/2: 역할만 만든 test-b 에 test-a 덤프를 넣음(판 ${to}), 판 옮기기 없이`);
  dbTests("test-b", s3);

  console.log("출시 DB 꼴 확인: 역할과 판만 적용한 새 DB, dev-grants 없이");
  releaseCheck("test-a");
} catch (error) {
  failed = true;
  console.error(error instanceof Error ? error.message : error);
} finally {
  spawnSync("docker", [...project, "down", "-v"], { cwd: root, stdio: "ignore" });
}
process.exit(failed ? 1 : 0);
