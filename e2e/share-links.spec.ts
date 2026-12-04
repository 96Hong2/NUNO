import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { API_URL, keepResult, makeResult, saveLooks, signInWithGold } from "./server-looks";

// 기대값은 로드맵 T9 DoD D26 과 plan_UX2 X5 다. 공유 링크는 「공유하기」 한 번에 만들고 만료가 없다.
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/T9";
const ADMIN_URL = `postgres://postgres:nuno-local@localhost:${process.env.NUNO_DB_PORT ?? 54329}/nuno_e2e`;
const COAT = { key: "w21", name: "그레이 더블 울 하프코트", category: "outer" };

const shot = (page: Page, name: string) => page.screenshot({ path: `${EVIDENCE}/${name}.png` });
const ux2Shot = (page: Page, name: string) =>
  page.screenshot({ path: `docs/plans/evidence/UX2/${name}.png` });

function ops(...args: string[]): string {
  return execFileSync("pnpm", ["--filter", "api", "ops", ...args], {
    encoding: "utf8",
    env: { ...process.env, DATABASE_ADMIN_URL: ADMIN_URL },
  });
}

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

/** 콘솔 오류와 페이지 오류를 모은다. 시험 끝에 0개여야 한다 */
function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}

const shareButton = (page: Page) => page.getByRole("button", { name: "공유하기", exact: true });
const linkCount = (lookId: string) =>
  Number(sql(`SELECT count(*) FROM share_links WHERE look_id = '${lookId}'`));

/** 저장한 룩 하나를 룩북 크게 보기로 연다 */
async function openSavedLook(page: Page, lookId: string) {
  await page.goto(`/lookbook/all?look=${lookId}`);
  await expect(page.getByTestId("lookbook-book")).toBeVisible();
  await expect(page.getByRole("button", { name: "룩북에 추가", exact: true })).toBeVisible();
}

test("룩북 크게 보기의 「공유하기」 를 누르면 안내, 만들기 화면, 확인 시트 없이 링크 하나를 만들어 복사하고 「링크를 복사했어요」 를 띄우며, 링크는 만료 시각이 없다", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  const token = await signInWithGold(page, 4);
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: new URL(page.url()).origin,
  });
  const [lookId] = await saveLooks(page, token, [COAT]);
  await openSavedLook(page, lookId!);

  await expect(shareButton(page)).toBeEnabled();
  // 연타해도 누르는 동안 버튼이 막혀 링크는 하나다.
  await shareButton(page).click({ clickCount: 3 });
  await expect(page.getByRole("alert").filter({ hasText: "링크를 복사했어요" })).toBeVisible();
  await ux2Shot(page, "x5-lookbook-copied");
  for (const gone of [
    /링크를 만들기 전에\s*꼭 알아 두세요/,
    /링크를 만들까요\?/,
    /링크 만료일/,
    /만료돼요/,
  ]) {
    await expect(page.getByText(gone)).toHaveCount(0);
  }
  await expect(page.getByRole("heading", { name: "공유 링크 만들기" })).toHaveCount(0);
  await expect(page.getByTestId("lookbook-book")).toBeVisible();

  const copied = await page.evaluate<string>("navigator.clipboard.readText()");
  expect(copied).toMatch(new RegExp(`^${API_URL}/l/[A-Za-z0-9_-]+$`));
  const linkToken = copied.split("/l/")[1];
  expect(linkCount(lookId!)).toBe(1);
  expect(
    sql(
      `SELECT expires_at IS NULL FROM share_links WHERE token = '${linkToken}' AND look_id = '${lookId}'`,
    ),
  ).toBe("t");

  // 같은 룩을 다시 공유하면 새 링크를 만들지 않고 열린 링크를 다시 복사한다.
  await page.evaluate("navigator.clipboard.writeText('')");
  await shareButton(page).click();
  await expect.poll(() => page.evaluate<string>("navigator.clipboard.readText()")).toBe(copied);
  expect(linkCount(lookId!)).toBe(1);
  expect(errors).toEqual([]);
});

test("완성 룩 결과 화면: 「룩북에 저장」 이 끝나기 전에는 「공유하기」 를 누를 수 없고, 저장이 끝나면 눌러 그 룩의 링크를 복사한다", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  const token = await signInWithGold(page, 4);
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: new URL(page.url()).origin,
  });
  const jobId = await makeResult(page, token, COAT);
  // 저장 응답을 붙잡아 두고 그동안 버튼 상태를 본다.
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`${API_URL}/v1/generation-jobs/${jobId}/keep`, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(`/generate/${jobId}`);
  await expect(page.getByRole("img", { name: "완성 룩 사진" }).first()).toBeVisible();
  await expect(shareButton(page)).toBeEnabled();

  await page.getByRole("button", { name: "룩북에 저장", exact: true }).click();
  await expect(shareButton(page)).toBeDisabled();
  release();
  await expect(page.getByRole("button", { name: "룩북에 저장했어요" })).toBeVisible();
  await expect(shareButton(page)).toBeEnabled();

  await shareButton(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "링크를 복사했어요" })).toBeVisible();
  const lookId = sql(
    `SELECT l.id FROM looks l JOIN generation_results g ON g.id = l.result_id WHERE g.job_id = '${jobId}'`,
  );
  expect(linkCount(lookId)).toBe(1);
  expect(errors).toEqual([]);
});

test("완성 룩 결과 화면: 저장하지 않은 룩에서 「공유하기」 를 누르면 「모든 룩」 에 저장한 뒤 바로 링크를 만들어 복사한다", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  const token = await signInWithGold(page, 4);
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: new URL(page.url()).origin,
  });
  const jobId = await makeResult(page, token, COAT);
  await page.goto(`/generate/${jobId}`);
  await expect(page.getByRole("img", { name: "완성 룩 사진" }).first()).toBeVisible();

  await expect(shareButton(page)).toBeEnabled();
  await shareButton(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "링크를 복사했어요" })).toBeVisible();
  await expect(page.getByRole("button", { name: "룩북에 저장했어요" })).toBeVisible();
  await ux2Shot(page, "x5-result-copied");

  const lookId = sql(
    `SELECT l.id FROM looks l JOIN generation_results g ON g.id = l.result_id WHERE g.job_id = '${jobId}'`,
  );
  expect(lookId).toMatch(/^[0-9a-f-]{36}$/);
  expect(linkCount(lookId)).toBe(1);
  const copied = await page.evaluate<string>("navigator.clipboard.readText()");
  expect(sql(`SELECT look_id FROM share_links WHERE token = '${copied.split("/l/")[1]}'`)).toBe(
    lookId,
  );
  // 저장했으므로 뒤로 가도 「저장하지 않고 나갈까요?」 가 뜨지 않는다.
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page.getByRole("dialog", { name: "저장하지 않고 나갈까요?" })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("완성 룩 결과 화면: 「공유하기」 의 저장이 막히면 「룩북에 저장하지 못했어요」 가 뜨고 링크는 만들지 않는다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const token = await signInWithGold(page, 4);
  const jobId = await makeResult(page, token, COAT);
  const shareCalls: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url() === `${API_URL}/v1/share-links`) {
      shareCalls.push(request.url());
    }
  });
  await page.route(`${API_URL}/v1/generation-jobs/${jobId}/keep`, (route) =>
    route.fulfill({
      status: 500,
      contentType: "application/json",
      body: JSON.stringify({ error: "http_500" }),
    }),
  );
  await page.goto(`/generate/${jobId}`);
  await expect(page.getByRole("img", { name: "완성 룩 사진" }).first()).toBeVisible();

  await shareButton(page).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "룩북에 저장하지 못했어요" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "다시 저장", exact: true })).toBeVisible();
  await ux2Shot(page, "x5-save-failed");
  expect(shareCalls).toEqual([]);
  expect(
    sql(
      `SELECT count(*) FROM share_links s JOIN generation_results g ON g.id = s.result_id WHERE g.job_id = '${jobId}'`,
    ),
  ).toBe("0");
});

test("D26: 「공유 링크 만들기」 스위치를 끄면 룩북 크게 보기의 버튼을 누를 수 없고 「지금은 공유 링크를 만들 수 없어요」 가 보이며, 만들기 API 를 바로 불러도 503 switch_off 다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  const token = await signInWithGold(page, 4);
  const jobId = await makeResult(page, token, COAT);
  const lookId = await keepResult(page, token, jobId, COAT);
  try {
    expect(ops("switch", "create_share_link", "off", "--reason", "e2e D26")).toContain(
      "create_share_link",
    );
    await openSavedLook(page, lookId);
    await expect(shareButton(page)).toBeDisabled();
    await expect(page.getByText("지금은 공유 링크를 만들 수 없어요")).toBeVisible();
    await shot(page, "d26-share-switch-off");

    const response = await page.request.post(`${API_URL}/v1/share-links`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { lookId, clientRequestId: crypto.randomUUID() },
    });
    expect(response.status()).toBe(503);
    expect(await response.json()).toEqual({ error: "switch_off" });
    expect(linkCount(lookId)).toBe(0);
  } finally {
    ops("switch", "create_share_link", "on", "--reason", "e2e D26 되돌리기");
  }
  await page.reload();
  await expect(shareButton(page)).toBeEnabled();
  expect(errors).toEqual([]);
});

test("만들기 거절: 신고로 숨긴 결과가 있는 계정이 「공유하기」 를 누르면 「이 룩은 공유 링크를 만들 수 없어요」 를 띄우고, 세션이 끊긴 기기는 「로그아웃됐어요」 와 함께 마이로 간다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  const token = await signInWithGold(page, 8);
  const [lookId, hiddenLookId] = await saveLooks(page, token, [COAT, COAT]);
  await openSavedLook(page, lookId!);

  // 다른 결과 하나가 신고로 숨겨지면 서버는 403 report_blocked 를 준다. 다시 보내도 같은 거절이다.
  sql(
    `UPDATE generation_results SET hidden_at = now(), hidden_reason = 'report' WHERE id = (SELECT result_id FROM looks WHERE id = '${hiddenLookId}')`,
  );
  await shareButton(page).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "이 룩은 공유 링크를 만들 수 없어요" }),
  ).toBeVisible();
  await expect(page.getByTestId("lookbook-book")).toBeVisible();
  await shot(page, "d-share-rejected");
  expect(linkCount(lookId!)).toBe(0);

  // 세션을 서버에서 끊으면 401 이다. 기기 세션을 지우고 마이로 간다.
  sql(
    `UPDATE generation_results SET hidden_at = NULL, hidden_reason = NULL WHERE id = (SELECT result_id FROM looks WHERE id = '${hiddenLookId}')`,
  );
  sql(
    `UPDATE auth_sessions SET revoked_at = now() WHERE user_id = (SELECT user_id FROM looks WHERE id = '${lookId}')`,
  );
  await shareButton(page).click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "로그아웃됐어요. 다시 로그인한 뒤 공유 링크를 만들어 주세요" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/my$/);
  await shot(page, "d-share-signed-out");
  expect(linkCount(lookId!)).toBe(0);
  // 브라우저는 일부러 낸 만들기 거절 두 번(403, 401)을 자원 오류로 적는다. 그 밖의 콘솔 오류는 없어야 한다.
  const induced = /^Failed to load resource: the server responded with a status of (403|401) /;
  expect(errors.filter((message) => induced.test(message))).toHaveLength(2);
  expect(errors.filter((message) => !induced.test(message))).toEqual([]);
});
