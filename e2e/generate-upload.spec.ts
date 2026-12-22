import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";

// 「이대로 입히기」 접수 전 옷 그림 올리기. 기대값은 plan_T7 「4차 묶음 계획」 의 확인 항목 U1~U6 이다.
// 기본 제공 옷도 내 옷과 같이 올린다(plan_T6 「기본 제공 옷 입력」). 그래서 U1, U2 는 무대 옷 수만큼, U3 은 한 장을 올린다.
// API 와 worker 는 playwright.config.ts 가 scripts/e2e-api.mjs 로 nuno_e2e DB 에 띄운다. 공급사는 가짜다.

const API_URL = `http://localhost:${process.env.NUNO_E2E_API_PORT ?? 8877}`;
const KNIT = "스트라이프 니트";
const COAT = "그레이 더블 울 하프코트";
/** 서버 `UPLOADS_PER_DAY` 와 같은 값 */
const UPLOADS_PER_DAY = 200;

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

const subjectOf = (page: Page) =>
  page.evaluate(() => localStorage.getItem("nuno.dev-subject") ?? "");
const tokenOf = (page: Page) =>
  page.evaluate(() => localStorage.getItem("nuno.session-token") ?? "");

async function userIdOf(page: Page): Promise<string> {
  const subject = await subjectOf(page);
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

const stageButton = (page: Page) => page.getByRole("button", { name: "이대로 입히기" });
const makeSheet = (page: Page) => page.getByRole("dialog", { name: "완성 룩 만들기" });

interface ManifestItem {
  id: string;
  imageHash: string;
  uploadId?: string;
  slot?: string;
  layer?: number;
}

interface UploadLog {
  /** `POST /v1/uploads` 수 */
  issued: number;
  /** 성공한 `PUT /v1/uploads/<ID>` 의 주소 ID 와 응답 */
  confirmed: { pathId: string; uploadId: string; sha256: string }[];
  /** `POST /v1/generation-jobs` 본문의 옷 목록 */
  jobs: ManifestItem[][];
  /** 접수 본문 `stagePreview` 의 올리기 ID. 웹 개발 빌드는 접수마다 무대 그림을 한 장(추천 코디면 두 장) 올린다 */
  previews: string[];
}

/** 옷 그림 올리기만 센 발급 수(무대 그림 올리기를 뺀다) */
const garmentIssued = (log: UploadLog) => log.issued - log.previews.length;
/** 옷 그림 올리기만 남긴 확정 목록 */
const garmentConfirmed = (log: UploadLog) =>
  log.confirmed.filter((upload) => !log.previews.includes(upload.uploadId));

/** 이 페이지의 올리기와 접수 요청을 적는다 */
function watchUploads(page: Page): UploadLog {
  const log: UploadLog = { issued: 0, confirmed: [], jobs: [], previews: [] };
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() !== "POST") return;
    if (path === "/v1/uploads") log.issued += 1;
    if (path === "/v1/generation-jobs") {
      const body = request.postDataJSON() as {
        manifest: {
          items: ManifestItem[];
          stagePreview?: { uploadId: string; layoutUploadId?: string };
        };
      };
      log.jobs.push(body.manifest.items);
      const preview = body.manifest.stagePreview;
      if (preview) log.previews.push(preview.uploadId);
      if (preview?.layoutUploadId) log.previews.push(preview.layoutUploadId);
    }
  });
  page.on("response", async (response) => {
    const path = new URL(response.url()).pathname;
    if (response.request().method() !== "PUT" || !path.startsWith("/v1/uploads/") || !response.ok())
      return;
    const body = (await response.json()) as { uploadId: string; sha256: string };
    log.confirmed.push({ pathId: path.split("/").at(-1) ?? "", ...body });
  });
  return log;
}

/** 옷장에 견본 사진으로 내 옷 한 벌을 넣고 그 옷으로 코디 무대를 연다 */
async function wearMyKnit(page: Page) {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "옷장" }).click();
  await page.getByRole("button", { name: "옷 추가", exact: true }).first().click();
  const chooser = page.waitForEvent("filechooser");
  await page
    .getByRole("dialog", { name: "옷을 어떻게 추가할까요?" })
    .getByRole("button", { name: "앨범에서 고르기" })
    .click();
  await (await chooser).setFiles("e2e/fixtures/garments/knit-stripe.jpg");
  await expect(page.getByRole("heading", { name: "배경을 지웠어요" })).toBeVisible();
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByRole("textbox", { name: "이름" }).fill(KNIT);
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByRole("button", { name: "내 옷에 추가", exact: true }).click();
  await page.getByRole("button", { name: "이 옷으로 코디하기" }).click();
  await expect(page.getByRole("button", { name: `무대의 ${KNIT}` })).toBeVisible();
}

/** 코디 무대를 비우고 기본 제공 코트 한 벌만 입힌다 */
async function wearSampleCoat(page: Page) {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await expect(page.getByRole("button", { name: "옷 목록 크게 올리기" })).toBeVisible();
  await page.getByRole("button", { name: "옷 비우기" }).click();
  await expect(page.getByRole("alert")).toContainText("옷을 모두 비웠어요");
  await expect(page.getByTestId("stage-piece")).toHaveCount(0);
  await page
    .getByRole("list", { name: "옷 목록" })
    .getByRole("button", { name: COAT, exact: true })
    .click();
  await expect(page.getByRole("button", { name: `무대의 ${COAT}` })).toBeVisible();
}

/** 가입 시트에서 시험 계정으로 들어가 동의까지 마치고 「완성 룩 만들기」 시트를 연다 */
async function signUpAndAgree(page: Page, beforeAgree?: () => Promise<void>) {
  await stageButton(page).click();
  await page
    .getByRole("dialog", { name: "완성 룩을 만들려면 가입이 필요해요" })
    .getByRole("button", { name: "시험 계정으로 계속하기" })
    .click();
  await expect(
    page.getByRole("heading", { name: "완성 룩을 만들기 전에 확인해 주세요" }),
  ).toBeVisible();
  await dev(page, "provider", { mode: "succeed" });
  await beforeAgree?.();
  await page.getByRole("button", { name: "모두 동의하기" }).click();
  await page.getByRole("button", { name: "동의하고 만들기" }).click();
  await expect(makeSheet(page)).toBeVisible();
}

const jobsOf = (userId: string) =>
  sql(`SELECT count(*) FROM generation_jobs WHERE user_id = '${userId}'`);

/** 무대 옷 목록에서 내 옷(`g:`)만 */
const myItems = (items: ManifestItem[]) => items.filter((item) => item.id.startsWith("g:"));

/** 접수 옷 줄의 올리기 ID 와 해시가 이 페이지에서 확정한 올리기와 하나씩 맞는지 본다 */
function expectUploadedEach(items: ManifestItem[], log: UploadLog) {
  for (const item of items) {
    const upload = garmentConfirmed(log).find((one) => one.uploadId === item.uploadId);
    expect(upload, item.id).toBeDefined();
    expect(upload?.pathId).toBe(upload?.uploadId);
    expect(item.imageHash).toBe(upload?.sha256);
    expect(item.imageHash).toMatch(/^[0-9a-f]{64}$/);
  }
}

test("U1, U2: 내 옷을 입혀 접수하면 그 옷 그림을 올려 올리기 ID 와 해시를 적고, 「나가기」 뒤 다시 접수하면 새로 올린다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const log = watchUploads(page);
  await wearMyKnit(page);
  await signUpAndAgree(page);
  await makeSheet(page).getByRole("button", { name: "무료로 만들기" }).click();
  await expect(page.getByText("AI로 만든 이미지", { exact: true })).toBeVisible({
    timeout: 20_000,
  });

  expect(log.jobs).toHaveLength(1);
  const firstItems = log.jobs[0] ?? [];
  const [first] = myItems(firstItems);
  expect(first).toBeDefined();
  expect(myItems(firstItems)).toHaveLength(1);
  expect(log.previews).toHaveLength(1);
  // 무대의 옷마다(내 옷 한 벌과 기본 제공 옷) 한 장씩 올린다
  expect(garmentIssued(log)).toBe(firstItems.length);
  await expect.poll(() => garmentConfirmed(log).length).toBe(firstItems.length);
  expectUploadedEach(firstItems, log);
  const userId = await userIdOf(page);
  expect(
    sql(
      `SELECT status || ' ' || sha256 FROM uploads WHERE id = '${first?.uploadId}' AND user_id = '${userId}'`,
    ),
  ).toBe(`confirmed ${first?.imageHash}`);

  await page.getByRole("button", { name: "뒤로" }).click();
  await page
    .getByRole("dialog", { name: "저장하지 않고 나갈까요?" })
    .getByRole("button", { name: "나가기" })
    .click();
  await stageButton(page).click();
  await makeSheet(page).getByRole("button", { name: "무료로 만들기" }).click();
  await expect(page.getByText("AI로 만든 이미지", { exact: true })).toBeVisible({
    timeout: 20_000,
  });

  expect(log.jobs).toHaveLength(2);
  const secondItems = log.jobs[1] ?? [];
  const [second] = myItems(secondItems);
  expect(log.previews).toHaveLength(2);
  expect(secondItems).toHaveLength(firstItems.length);
  expect(garmentIssued(log)).toBe(firstItems.length * 2);
  await expect.poll(() => garmentConfirmed(log).length).toBe(firstItems.length * 2);
  expectUploadedEach(secondItems, log);
  expect(second?.uploadId).not.toBe(first?.uploadId);
  expect(second?.imageHash).toBe(first?.imageHash);
  expect(
    sql(
      `SELECT count(*) FROM uploads WHERE user_id = '${userId}' AND status = 'confirmed'
       AND id NOT IN ('${log.previews.join("', '")}')`,
    ),
  ).toBe(String(firstItems.length * 2));
});

test("U3: 기본 제공 옷만 입힌 코디도 그 옷 그림을 PNG 로 올려 입력 목록에 적고, worker 가 그 그림으로 결과를 만든다", async ({
  page,
}) => {
  const log = watchUploads(page);
  await wearSampleCoat(page);
  await signUpAndAgree(page);
  await makeSheet(page).getByRole("button", { name: "무료로 만들기" }).click();
  await expect(page.getByText("AI로 만든 이미지", { exact: true })).toBeVisible({
    timeout: 20_000,
  });

  expect(log.jobs).toHaveLength(1);
  const items = log.jobs[0] ?? [];
  expect(myItems(items)).toHaveLength(0);
  expect(items.map((item) => item.id)).toEqual(["s:w21"]);
  expect(garmentIssued(log)).toBe(1);
  await expect.poll(() => garmentConfirmed(log).length).toBe(1);
  expectUploadedEach(items, log);
  const [coat] = items;
  const userId = await userIdOf(page);
  // 설치 파일 WebP 를 서버가 받는 PNG 로 구워 올렸다
  expect(
    sql(
      `SELECT status || ' ' || content_type || ' ' || sha256 FROM uploads
       WHERE id = '${coat?.uploadId}' AND user_id = '${userId}'`,
    ),
  ).toBe(`confirmed image/png ${coat?.imageHash}`);
  // worker 는 옷 그림을 읽지 못하거나 해시가 다르면 input_invalid 로 끝낸다. 완료는 옷 그림 한 장을 공급사에 넘긴 것이다.
  expect(
    sql(
      `SELECT status || ' ' || jsonb_array_length(input_manifest->'items') FROM generation_jobs
       WHERE user_id = '${userId}'`,
    ),
  ).toBe("succeeded 1");
});

test("U4: 그날 올리기가 하루 상한에 걸린 계정은 접수 없이 하루 상한 알림이 뜬다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const log = watchUploads(page);
  await wearMyKnit(page);
  let userId = "";
  await signUpAndAgree(page, async () => {
    userId = await userIdOf(page);
    sql(`INSERT INTO uploads (user_id, purpose, issued_at)
         SELECT '${userId}', 'job_input', now() FROM generate_series(1, ${UPLOADS_PER_DAY})`);
  });
  await makeSheet(page).getByRole("button", { name: "무료로 만들기" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "오늘은 옷 사진을 더 보낼 수 없어요. 내일 다시 시도해 주세요",
  );
  expect(log.issued).toBe(1);
  expect(log.confirmed).toHaveLength(0);
  expect(log.jobs).toHaveLength(0);
  expect(jobsOf(userId)).toBe("0");
});

test("U5: 옷 그림이 형식 검사에서 거절되면 접수 없이 「이 옷 사진으로는 완성 룩을 만들 수 없어요」 알림이 뜬다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const log = watchUploads(page);
  await wearMyKnit(page);
  await signUpAndAgree(page);
  const origin = new URL(page.url()).origin;
  // 웹 옷 그림은 늘 PNG 라 서버의 415 를 시험이 대신 돌려준다. 앱이 오류 코드를 읽도록 CORS 머리글을 붙인다.
  await page.route(/\/v1\/uploads\/[^/]+$/, (route) =>
    route.request().method() === "PUT"
      ? route.fulfill({
          status: 415,
          contentType: "application/json",
          headers: { "access-control-allow-origin": origin },
          body: JSON.stringify({ error: "unsupported_format" }),
        })
      : route.continue(),
  );
  await makeSheet(page).getByRole("button", { name: "무료로 만들기" }).click();
  await expect(page.getByRole("alert")).toContainText("이 옷 사진으로는 완성 룩을 만들 수 없어요");
  expect(log.jobs).toHaveLength(0);
  expect(jobsOf(await userIdOf(page))).toBe("0");
});

test("U6: 옷 그림 올리기가 서버에 닿지 못하면 접수 없이 「완성 룩 요청을 보내지 못했어요」 알림이 뜬다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const log = watchUploads(page);
  await wearMyKnit(page);
  await signUpAndAgree(page);
  let aborted = 0;
  await page.route(/\/v1\/uploads\/[^/]+$/, (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    aborted += 1;
    return route.abort("failed");
  });
  await makeSheet(page).getByRole("button", { name: "무료로 만들기" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "완성 룩 요청을 보내지 못했어요. 잠시 후 다시 시도해 주세요",
  );
  expect(log.issued).toBe(1);
  expect(aborted).toBe(1);
  expect(log.jobs).toHaveLength(0);
  expect(jobsOf(await userIdOf(page))).toBe("0");
});

test("옷 조정한 코디로 접수해도 「이대로 입히기」 요청 옷 줄에는 겹침 순위 말고 조정 값이 없다(plan_UX3 Y11, plan_TP1)", async ({
  page,
}) => {
  const log = watchUploads(page);
  await wearSampleCoat(page);
  // 「옷 조정」 에서 크기와 겹침 순서를 바꾸고 「완료」
  await page.getByRole("button", { name: "조정하기", exact: true }).click();
  await expect(page.getByRole("heading", { name: "옷 조정" })).toBeVisible();
  await page.getByRole("slider", { name: "크기" }).focus();
  for (let i = 0; i < 20; i += 1) await page.keyboard.press("ArrowRight");
  await page.getByRole("button", { name: "좌우 반전" }).click();
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await expect(page).toHaveURL(/\/fitting\/coordi/);

  await signUpAndAgree(page);
  await makeSheet(page).getByRole("button", { name: "무료로 만들기" }).click();
  await expect.poll(() => log.jobs.length).toBe(1);
  // 옷 줄은 옷 ID, 이름, 분류, 옷장 칸, 그림 해시(와 올리기 ID), 무대 자리와 겹침 순위, 착용 방식만 싣는다.
  // 겹침 순위와 착용 방식은 서버가 지시문을 만드는 데 쓴다. 옮기기, 크기, 각도, 좌우 반전 값은 싣지 않는다.
  const allowed = [
    "category",
    "closet",
    "id",
    "imageHash",
    "layer",
    "name",
    "slot",
    "uploadId",
    "wear",
  ];
  for (const item of log.jobs[0] ?? []) {
    expect(Object.keys(item).every((key) => allowed.includes(key))).toBe(true);
  }
  expect(JSON.stringify(log.jobs[0])).not.toMatch(/offset|scale|rotation|flipped/);
  // 무대에 그린 옷은 하프코트 하나라 자리는 아우터, 겹침 순위는 맨 안쪽 0 이다.
  expect(log.jobs[0]?.map(({ slot, layer }) => ({ slot, layer }))).toEqual([
    { slot: "outer", layer: 0 },
  ]);
});
