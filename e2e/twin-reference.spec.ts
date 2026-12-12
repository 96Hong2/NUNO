import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { compareWithStage } from "./twin-front-compare";

// 꾸민 트윈 정면 사진 올리기와 「이대로 입히기」 의 트윈 판 번호. 기대값은 로드맵 T10 DoD D3~D6, D13, D14,
// D19(올라간 사진), D20 과 plan_T10 「화면 문구」 표에서 가져온다.
// API 와 worker 는 playwright.config.ts 가 scripts/e2e-api.mjs 로 띄운다. 그 스크립트가 프리셋 기본 사진을 넣고
// 스위치 twin_reference_upload 를 켠다. 온보딩 준비 단계는 트윈 고르기를 건너뛰어 하린이 선다.
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/T10";
const API_URL = `http://localhost:${process.env.NUNO_E2E_API_PORT ?? 8877}`;
// e2e API 의 결과 폴더(scripts/e2e-api.mjs). 저장소 키가 이 폴더 아래 경로다.
const RESULTS = "apps/api/.local-results/e2e";
const TWIN = "harin";
const COAT = "그레이 더블 울 하프코트";
const JACKET = "블랙 시어링 무스탕 자켓";
const PADDING = "아이보리 퍼 칼라 벨티드 롱패딩";
const CROP = "스카이블루 퍼 크롭 자켓";
// 정면 사진과 같은 값의 무대 그림의 채널 평균 절대 차이 상한(255 의 4%)
const MAX_MEAN_DIFF = 0.04;

const NOTICE = {
  uploadFailed: "트윈 사진을 올리지 못했어요. 잠시 후 다시 시도해 주세요",
  blocked: "지금 트윈 모습으로는 완성 룩을 만들 수 없어요. 「트윈 꾸미기」에서 모습을 바꿔 주세요",
  dailyLimit: "오늘은 트윈 사진을 더 올릴 수 없어요. 내일 다시 시도해 주세요",
  requestFailed: "완성 룩 요청을 보내지 못했어요. 잠시 후 다시 시도해 주세요",
  unanswered: "완성 룩 요청이 접수됐는지 확인하고 있어요. 잠시 후 결과를 알려 드릴게요",
};

/** 시험 DB 를 관리자로 읽는다. 값 하나를 글자로 돌려준다. */
function sql(query: string): string {
  return execFileSync(
    "docker",
    [
      "compose",
      "exec",
      "-T",
      "postgres",
      "psql",
      "-U",
      "postgres",
      "-d",
      "nuno_e2e",
      "-t",
      "-A",
      "-c",
      query,
    ],
    { encoding: "utf8" },
  ).trim();
}

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const tokenOf = (page: Page) =>
  page.evaluate(() => localStorage.getItem("nuno.session-token") ?? "");

async function userIdOf(page: Page): Promise<string> {
  const subject = await page.evaluate(() => localStorage.getItem("nuno.dev-subject") ?? "");
  return sql(
    `SELECT user_id FROM auth_identities WHERE provider = 'dev' AND subject = '${subject}'`,
  );
}

async function dev(page: Page, path: string, body: object) {
  const response = await page.request.post(`${API_URL}/v1/dev/${path}`, {
    headers: { Authorization: `Bearer ${await tokenOf(page)}` },
    data: body,
  });
  expect(response.ok()).toBe(true);
}

async function goldOf(page: Page): Promise<unknown> {
  const response = await page.request.get(`${API_URL}/v1/gold`, {
    headers: { Authorization: `Bearer ${await tokenOf(page)}` },
  });
  expect(response.ok()).toBe(true);
  return response.json();
}

const stageButton = (page: Page) => page.getByRole("button", { name: "이대로 입히기" });
const makeSheet = (page: Page) => page.getByRole("dialog", { name: "완성 룩 만들기" });
const fittingCell = (page: Page, name: string) =>
  page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name, exact: true });

interface TwinLog {
  /** `/v1/twin-references` 로 간 모든 요청 수 */
  all: number;
  latest: number;
  puts: number;
  /** PUT 응답(상태와 본문) */
  putResponses: { status: number; body: { version?: number; sha256?: string } }[];
  /** `POST /v1/generation-jobs` 의 요청 ID 와 입력 목록 트윈 판 번호 */
  jobs: { requestId: string; version: number }[];
  /** `GET /v1/generation-jobs/by-request/<요청 ID>` 의 요청 ID */
  byRequest: string[];
}

/** 이 페이지의 트윈 사진 요청과 접수 요청을 적는다 */
function watchTwin(page: Page): TwinLog {
  const log: TwinLog = { all: 0, latest: 0, puts: 0, putResponses: [], jobs: [], byRequest: [] };
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    const method = request.method();
    if (path.startsWith("/v1/twin-references")) {
      if (method === "OPTIONS") return;
      log.all += 1;
      if (method === "GET" && path.endsWith("/latest")) log.latest += 1;
      if (method === "PUT") log.puts += 1;
    }
    if (method === "POST" && path === "/v1/generation-jobs") {
      const body = request.postDataJSON() as {
        requestId: string;
        manifest: { twin: { version: number } };
      };
      log.jobs.push({ requestId: body.requestId, version: body.manifest.twin.version });
    }
    if (method === "GET" && path.startsWith("/v1/generation-jobs/by-request/")) {
      log.byRequest.push(decodeURIComponent(path.split("/").at(-1) ?? ""));
    }
  });
  page.on("response", async (response) => {
    const path = new URL(response.url()).pathname;
    if (response.request().method() !== "PUT" || !path.startsWith("/v1/twin-references/")) return;
    const body = (await response
      .json()
      .catch(() => ({}))) as TwinLog["putResponses"][number]["body"];
    log.putResponses.push({ status: response.status(), body });
  });
  return log;
}

/** 지금까지 센 값을 0 으로 돌린다. 단계마다 그 단계에서 나간 요청만 센다 */
function resetLog(log: TwinLog) {
  log.all = 0;
  log.latest = 0;
  log.puts = 0;
  log.putResponses = [];
  log.jobs = [];
  log.byRequest = [];
}

/** 코디 무대를 비우고 기본 제공 아우터 한 벌만 입힌다. 옷 목록은 처음에 「아우터」 칸이 골라져 있다 */
async function wearOnly(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await expect(page.getByRole("button", { name: "옷 목록 크게 올리기" })).toBeVisible();
  await page.getByRole("button", { name: "옷 비우기" }).click();
  await expect(page.getByTestId("stage-piece")).toHaveCount(0);
  await page
    .getByRole("list", { name: "옷 목록" })
    .getByRole("button", { name, exact: true })
    .click();
  await expect(page.getByRole("button", { name: `무대의 ${name}` })).toBeVisible();
}

/**
 * 손잡이를 잡아 toRatio 자리의 값까지 끈다. 막대는 손잡이를 잡으면 값을 그대로 두고 손가락이 움직인 만큼만 민다.
 * 브라우저는 마우스 자리를 정수 화소로 잘라 넘기므로, 정수 자리로만 움직여 -100~100 막대의 한 칸(1~2px)을 정확히 맞춘다.
 */
async function dragSlider(page: Page, slider: Locator, toRatio: number) {
  const rect = await slider.boundingBox();
  if (!rect) throw new Error("막대가 화면에 그려지지 않았어요");
  const now = Number(await slider.getAttribute("aria-valuenow"));
  const min = Number(await slider.getAttribute("aria-valuemin"));
  const max = Number(await slider.getAttribute("aria-valuemax"));
  const thumb = 24;
  const usable = rect.width - thumb;
  const start = Math.round(rect.x + thumb / 2 + ((now - min) / (max - min)) * usable);
  const target = Math.round(min + toRatio * (max - min));
  const end = start + Math.round(((target - now) / (max - min)) * usable);
  const y = Math.round(rect.y + 42);
  await page.mouse.move(start, y);
  await page.mouse.down();
  await page.mouse.move(end, y, { steps: 8 });
  await page.mouse.up();
}

/** 「트윈 꾸미기」 「얼굴형」 탭에서 「얼굴 폭」 을 밀고 「저장」 한다. 저장한 막대 값을 돌려준다 */
async function saveFaceWidth(page: Page, toRatio: number, shot?: string): Promise<number> {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await fittingCell(page, "트윈").click();
  await expect(page.getByTestId("twin-cell-figure-ready")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "얼굴형", exact: true }).click();
  const slider = page.getByRole("slider", { name: "얼굴 폭" });
  await expect(slider).toBeVisible();
  const before = Number(await slider.getAttribute("aria-valuenow"));
  await dragSlider(page, slider, toRatio);
  const value = Number(await slider.getAttribute("aria-valuenow"));
  expect(value).not.toBe(before);
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("트윈을 저장했어요");
  if (shot) await page.screenshot({ path: `${EVIDENCE}/${shot}` });
  return value;
}

/** 가입 시트에서 시험 계정으로 들어가 동의까지 마치고 「완성 룩 만들기」 시트를 연다. 골드도 넣는다 */
async function signUpAndAgree(page: Page) {
  await stageButton(page).click();
  await page
    .getByRole("dialog", { name: "완성 룩을 만들려면 가입이 필요해요" })
    .getByRole("button", { name: "시험 계정으로 계속하기" })
    .click();
  await expect(
    page.getByRole("heading", { name: "완성 룩을 만들기 전에 확인해 주세요" }),
  ).toBeVisible();
  await dev(page, "provider", { mode: "succeed" });
  await dev(page, "gold", { amount: 40 });
  await page.getByRole("button", { name: "모두 동의하기" }).click();
  await page.getByRole("button", { name: "동의하고 만들기" }).click();
  await expect(makeSheet(page)).toBeVisible();
}

/** 「완성 룩 만들기」 시트에서 무료 장이 있으면 무료로, 없으면 골드로 만든다 */
async function make(page: Page) {
  await makeSheet(page)
    .getByRole("button", { name: /^(무료로 만들기|4골드 사용)$/ })
    .click();
}

async function openAndMake(page: Page) {
  await stageButton(page).click();
  await make(page);
}

/** 결과 화면이 열리고 「룩북에 저장」 이 뜰 때까지 기다린다. 룩북 크게 보기에도 「AI로 만든 이미지」 글자가 있어 쓰지 않는다 */
async function resultShown(page: Page) {
  await expect(page).toHaveURL(/\/generate\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  await expect(page.getByRole("button", { name: "룩북에 저장", exact: true })).toBeVisible({
    timeout: 30_000,
  });
}

/** 결과 화면에서 저장하지 않고 나간다. 무대 단추가 「이대로 입히기」 로 돌아온다 */
async function leaveResult(page: Page) {
  await page.getByRole("button", { name: "뒤로" }).click();
  await page
    .getByRole("dialog", { name: "저장하지 않고 나갈까요?" })
    .getByRole("button", { name: "나가기" })
    .click();
  // 「나가기」 기록이 기기 표에 적힌 뒤 무대 단추가 돌아온다. 그 전에 새로 열면 「완성된 룩 보기」 가 남는다.
  await expect(stageButton(page)).toBeVisible();
}

const versionOfRequest = (userId: string, requestId: string) =>
  sql(
    `SELECT input_manifest->'twin'->>'version' FROM generation_jobs
     WHERE user_id = '${userId}' AND idempotency_key = '${requestId}'`,
  );
const twinRows = (userId: string) =>
  sql(`SELECT count(*) FROM twin_reference_sets WHERE user_id = '${userId}'`);

function corsOrigin(page: Page): string {
  return new URL(page.url()).origin;
}

test("D3~D6, D13, D19: 가입 뒤 첫 「이대로 입히기」 와 꾸민 값을 바꾼 「저장」 때만 정면 사진을 올리고 그 판 번호로 접수한다", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const log = watchTwin(page);

  // D3: 가입 전 「저장」 은 트윈 사진 요청이 없다.
  const firstFace = await saveFaceWidth(page, 0.9, "D3-saved-before-signup.png");
  await wearOnly(page, COAT);
  expect(log.all).toBe(0);

  // D4: 가입 뒤 첫 「이대로 입히기」 에서 PUT 1건, 그 판 번호로 접수하고 룩에 같은 번호가 남는다.
  await signUpAndAgree(page);
  expect(log.all).toBe(0);
  const userId = await userIdOf(page);
  await make(page);
  await resultShown(page);
  expect(log.puts).toBe(1);
  await expect.poll(() => log.putResponses.length).toBe(1);
  const first = log.putResponses[0];
  expect(first?.status).toBe(201);
  const firstVersion = first?.body.version ?? 0;
  expect(firstVersion).toBeGreaterThanOrEqual(2);
  expect(first?.body.sha256).toMatch(/^[0-9a-f]{64}$/);
  expect(
    sql(
      `SELECT sha256 FROM twin_reference_sets WHERE user_id = '${userId}' AND version = ${firstVersion}`,
    ),
  ).toBe(first?.body.sha256);
  expect(log.jobs).toHaveLength(1);
  const firstRequest = log.jobs[0]?.requestId ?? "";
  expect(log.jobs[0]?.version).toBe(firstVersion);
  expect(versionOfRequest(userId, firstRequest)).toBe(String(firstVersion));
  await page.screenshot({ path: `${EVIDENCE}/D4-result-after-upload.png` });
  await page.getByRole("button", { name: "룩북에 저장", exact: true }).click();
  await expect(page.getByRole("button", { name: "룩북에 저장했어요" })).toBeVisible();
  const lookOf = `SELECT l.id FROM looks l JOIN generation_results r ON r.id = l.result_id
                  JOIN generation_jobs j ON j.id = r.job_id
                  WHERE j.user_id = '${userId}' AND j.idempotency_key = '${firstRequest}'`;
  await expect.poll(() => sql(lookOf)).not.toBe("");
  const lookId = sql(lookOf);
  expect(sql(`SELECT twin_version FROM looks WHERE id = '${lookId}'`)).toBe(String(firstVersion));

  // D5: 꾸민 값이 그대로면 다른 옷으로 접수해도 PUT 이 없고 같은 판 번호다.
  resetLog(log);
  await wearOnly(page, JACKET);
  await openAndMake(page);
  await resultShown(page);
  expect(log.latest).toBe(1);
  expect(log.puts).toBe(0);
  expect(log.jobs.map((job) => job.version)).toEqual([firstVersion]);
  await leaveResult(page);

  // D5: 접수 응답을 받지 못하면 같은 요청 ID 로 다시 묻고, 그때도 PUT 이 없고 같은 판 번호다.
  // 첫 접수는 서버에 보낸 뒤 응답을 끊는다. 요청 ID 조회는 두 번째 「이대로 입히기」 가 묻기까지 붙잡아 둔다
  // (작업 감시가 먼저 답을 받아 무대 단추가 바뀌지 않게).
  resetLog(log);
  await wearOnly(page, PADDING);
  let cut = 0;
  await page.route(/\/v1\/generation-jobs$/, async (route) => {
    if (route.request().method() !== "POST" || cut > 0) return route.continue();
    cut += 1;
    await route.fetch();
    return route.abort("failed");
  });
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let held = 0;
  await page.route(/\/v1\/generation-jobs\/by-request\//, async (route) => {
    held += 1;
    await gate;
    return route.continue();
  });
  await openAndMake(page);
  await expect(page.getByRole("alert")).toContainText(NOTICE.unanswered);
  await page.screenshot({ path: `${EVIDENCE}/D5-unanswered-notice.png` });
  // 작업 감시가 먼저 물었으면 그 조회도 붙잡혀 있다. 두 번째 「이대로 입히기」 의 조회가 더 붙잡힌 뒤에 푼다.
  // 알림 뒤에도 「완성 룩 만들기」 시트가 열려 있어, 시트의 만들기 단추를 다시 누른다.
  const heldBefore = held;
  await make(page);
  await expect.poll(() => held, { timeout: 15_000 }).toBe(heldBefore + 1);
  release();
  await resultShown(page);
  await page.unroute(/\/v1\/generation-jobs$/);
  await page.unroute(/\/v1\/generation-jobs\/by-request\//);
  expect(log.puts).toBe(0);
  expect(log.jobs).toHaveLength(1);
  const resent = log.jobs[0]?.requestId ?? "";
  expect(log.jobs[0]?.version).toBe(firstVersion);
  expect(new Set(log.byRequest)).toEqual(new Set([resent]));
  expect(versionOfRequest(userId, resent)).toBe(String(firstVersion));
  await leaveResult(page);

  // D13 기준: D6 의 「저장」 직전 홈 무대 그림 주소와 D4 룩 그림 파일 해시.
  await page.goto("/");
  const homeStage = page.getByRole("img", { name: "하린 기본 코디" }).locator("img");
  await expect(homeStage).toBeAttached();
  const homeBefore = await homeStage.getAttribute("src");
  expect(homeBefore).toBeTruthy();
  const lookKey = sql(
    `SELECT r.r2_key FROM looks l JOIN generation_results r ON r.id = l.result_id WHERE l.id = '${lookId}'`,
  );
  const lookFile = () => sha256(readFileSync(`${RESULTS}/${lookKey}`));
  const lookBefore = lookFile();

  // D6: 가입한 상태에서 「얼굴 폭」 을 바꿔 「저장」 하면 바로 PUT 1건, 새 행이 생기고, 접수는 번호 + 1 을 쓴다.
  resetLog(log);
  const rowsBefore = Number(twinRows(userId));
  const savedPut = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" &&
      new URL(response.url()).pathname === `/v1/twin-references/${TWIN}`,
  );
  const secondFace = await saveFaceWidth(page, 0.1, "D6-saved-after-signup.png");
  expect(secondFace).not.toBe(firstFace);
  const saved = await savedPut;
  expect(saved.status()).toBe(201);
  expect(log.puts).toBe(1);
  expect(log.jobs).toHaveLength(0);
  expect(Number(twinRows(userId))).toBe(rowsBefore + 1);
  const secondVersion = ((await saved.json()) as { version: number }).version;
  expect(secondVersion).toBe(firstVersion + 1);
  resetLog(log);
  await wearOnly(page, CROP);
  await openAndMake(page);
  await resultShown(page);
  expect(log.puts).toBe(0);
  expect(log.jobs.map((job) => job.version)).toEqual([firstVersion + 1]);
  await leaveResult(page);

  // D13: 홈 무대 그림 주소와 D4 룩 그림 파일은 그대로다.
  await page.goto("/");
  await expect(homeStage).toBeAttached();
  expect(await homeStage.getAttribute("src")).toBe(homeBefore);
  await page.screenshot({ path: `${EVIDENCE}/D13-home-stage-unchanged.png` });
  // 룩북은 「피팅룸」 의 「룩북」 칸에 있다. 「모든 룩」 에서 이 시험이 저장한 유일한 룩인 D4 룩을 연다.
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "룩북" }).click();
  await page.getByRole("button", { name: /^모든 룩 룩북 보기/ }).click();
  const book = page.getByTestId("lookbook-book");
  await expect(page.getByRole("heading", { name: "모든 룩", exact: true })).toBeVisible();
  await expect(book.getByText("1 / 1", { exact: true })).toBeVisible();
  const lookPhoto = book.getByRole("img", { name: "완성 룩 사진" }).locator("img");
  await expect(lookPhoto).toBeVisible();
  await expect
    .poll(() =>
      lookPhoto.evaluate((image) => (image as unknown as { naturalWidth: number }).naturalWidth),
    )
    .toBeGreaterThan(0);
  await page.screenshot({ path: `${EVIDENCE}/D13-lookbook-after-save.png` });
  expect(lookFile()).toBe(lookBefore);

  // D19: 올라간 두 사진이 같은 꾸민 값의 무대 그림과 맞는다.
  const measured: Record<string, { sameParams: number; defaultParams: number }> = {};
  for (const [version, faceWidth] of [
    [firstVersion, firstFace],
    [secondVersion, secondFace],
  ] as const) {
    const key = sql(
      `SELECT front_image_key FROM twin_reference_sets WHERE user_id = '${userId}' AND version = ${version}`,
    );
    const bytes = readFileSync(`${RESULTS}/${key}`);
    expect(sha256(bytes)).toBe(key.split("/").at(-1)?.split(".")[0]);
    const compared = await compareWithStage(page, TWIN, { faceWidth }, bytes);
    // 4% 상한은 꾸민 값이 빠진 사진도 통과한다. 처음 값 무대보다 같은 값 무대에 더 가까운지도 본다.
    const plain = await compareWithStage(page, TWIN, {}, bytes);
    writeFileSync(
      `${EVIDENCE}/D19-uploaded-v${version}-face${faceWidth}.jpg`,
      Buffer.from(compared.composite, "base64"),
    );
    measured[`v${version} 얼굴 폭 ${faceWidth}`] = {
      sameParams: Number((compared.meanDiff * 100).toFixed(2)),
      defaultParams: Number((plain.meanDiff * 100).toFixed(2)),
    };
    expect(compared.meanDiff).toBeLessThanOrEqual(MAX_MEAN_DIFF);
    expect(compared.meanDiff).toBeLessThan(plain.meanDiff);
  }
  writeFileSync(
    `${EVIDENCE}/D19-uploaded-compare.json`,
    `${JSON.stringify({ meanDiffPercent: measured, maxPercent: MAX_MEAN_DIFF * 100 }, null, 2)}\n`,
  );
});

test("D14: 트윈 사진 올리기가 500, 검사 거절, 하루 상한으로 끝나면 접수하지 않고 알림이 뜨며, 판 번호 거절은 한 번 다시 보낸 뒤 알린다", async ({
  page,
}) => {
  test.setTimeout(400_000);
  const log = watchTwin(page);
  await wearOnly(page, COAT);
  await signUpAndAgree(page);
  const userId = await userIdOf(page);
  const goldBefore = await goldOf(page);

  const cases = [
    {
      status: 500,
      error: "internal",
      notice: NOTICE.uploadFailed,
      ratio: 0.8,
      shot: "D14-put-500.png",
    },
    {
      status: 422,
      error: "twin_image_blocked",
      notice: NOTICE.blocked,
      ratio: 0.2,
      shot: "D14-put-blocked.png",
    },
    {
      status: 429,
      error: "twin_reference_daily_limit",
      notice: NOTICE.dailyLimit,
      ratio: 0.65,
      shot: "D14-put-daily-limit.png",
    },
  ];
  for (const item of cases) {
    const origin = corsOrigin(page);
    await page.route(/\/v1\/twin-references\/[^/]+(\?.*)?$/, (route) =>
      route.request().method() === "PUT"
        ? route.fulfill({
            status: item.status,
            contentType: "application/json",
            headers: { "access-control-allow-origin": origin },
            body: JSON.stringify({ error: item.error }),
          })
        : route.continue(),
    );
    await saveFaceWidth(page, item.ratio);
    await wearOnly(page, COAT);
    resetLog(log);
    await openAndMake(page);
    await expect(page.getByRole("alert")).toContainText(item.notice);
    await page.screenshot({ path: `${EVIDENCE}/${item.shot}` });
    expect(log.puts).toBe(1);
    expect(log.jobs).toHaveLength(0);
    expect(sql(`SELECT count(*) FROM generation_jobs WHERE user_id = '${userId}'`)).toBe("0");
    expect(await goldOf(page)).toEqual(goldBefore);
    await page.unroute(/\/v1\/twin-references\/[^/]+(\?.*)?$/);
  }
  expect(twinRows(userId)).toBe("0");

  // 접수가 422 invalid_twin 이면 새 요청 ID 로 한 번 더 보내고, 또 거절되면 알린다.
  const origin = corsOrigin(page);
  await page.route(/\/v1\/generation-jobs$/, (route) =>
    route.request().method() === "POST"
      ? route.fulfill({
          status: 422,
          contentType: "application/json",
          headers: { "access-control-allow-origin": origin },
          body: JSON.stringify({ error: "invalid_twin" }),
        })
      : route.continue(),
  );
  await wearOnly(page, COAT);
  resetLog(log);
  await openAndMake(page);
  await expect(page.getByRole("alert")).toContainText(NOTICE.requestFailed);
  await page.screenshot({ path: `${EVIDENCE}/D14-invalid-twin.png` });
  expect(log.jobs).toHaveLength(2);
  expect(log.jobs[0]?.requestId).not.toBe(log.jobs[1]?.requestId);
  expect(sql(`SELECT count(*) FROM generation_jobs WHERE user_id = '${userId}'`)).toBe("0");
  expect(await goldOf(page)).toEqual(goldBefore);
});

test("D20: 키만 바꾼 트윈은 트윈 사진 요청 없이 판 번호 1 로 접수한다", async ({ page }) => {
  test.setTimeout(300_000);
  const log = watchTwin(page);
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await fittingCell(page, "트윈").click();
  await expect(page.getByTestId("twin-cell-figure-ready")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "체형", exact: true }).click();
  await expect(page).toHaveURL("/twin/body?twin=harin");
  const taller = page.getByRole("button", { name: "키 늘리기" });
  for (let i = 0; i < 6; i += 1) await taller.click();
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("체형을 저장했어요");

  await wearOnly(page, COAT);
  await signUpAndAgree(page);
  const userId = await userIdOf(page);
  await make(page);
  await resultShown(page);
  await page.screenshot({ path: `${EVIDENCE}/D20-height-only-result.png` });
  expect(log.all).toBe(0);
  expect(log.jobs.map((job) => job.version)).toEqual([1]);
  expect(versionOfRequest(userId, log.jobs[0]?.requestId ?? "")).toBe("1");
  expect(twinRows(userId)).toBe("0");
});

test("UX3 S: 메이크업만 고른 트윈은 「이대로 입히기」 때 그 메이크업을 그린 정면 사진을 올리고 그 판 번호로 접수한다", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const log = watchTwin(page);
  await page.goto(`/twin/edit?twin=${TWIN}&tab=makeup`);
  await expect(page.getByTestId("twin-edit-figure-ready")).toBeVisible({ timeout: 30_000 });
  await page
    .getByRole("radiogroup", { name: "메이크업" })
    .getByRole("radio", { name: "퍼플 포인트" })
    .click();
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("트윈을 저장했어요");
  // 가입 전 저장은 올리지 않는다.
  expect(log.all).toBe(0);

  await wearOnly(page, COAT);
  await signUpAndAgree(page);
  const userId = await userIdOf(page);
  await make(page);
  await resultShown(page);
  expect(log.puts).toBe(1);
  const version = log.putResponses[0]?.body.version;
  expect(version).toBeGreaterThan(1);
  expect(log.jobs.map((job) => job.version)).toEqual([version]);
  await leaveResult(page);

  const key = sql(
    `SELECT front_image_key FROM twin_reference_sets WHERE user_id = '${userId}' AND version = ${version}`,
  );
  const bytes = readFileSync(`${RESULTS}/${key}`);
  const compared = await compareWithStage(page, TWIN, { makeup: "purple-point" }, bytes);
  const plain = await compareWithStage(page, TWIN, {}, bytes);
  writeFileSync(
    "docs/plans/evidence/UX3/S/twin-reference-makeup-uploaded.jpg",
    Buffer.from(compared.composite, "base64"),
  );
  expect(compared.meanDiff).toBeLessThanOrEqual(MAX_MEAN_DIFF);
  expect(compared.meanDiff).toBeLessThan(plain.meanDiff);
});
