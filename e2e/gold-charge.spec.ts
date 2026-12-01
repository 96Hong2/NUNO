import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { API_URL } from "./server-looks";

// 기대값은 로드맵 T8 DoD D1, D2, D3 문장과 plan_T8 「화면 테스트 시나리오」 D1~D3, 설계 결정 22, 34~37 이다.
// 결제 창은 웹 개발 빌드의 「시험 결제」 시트다. 가짜 구매는 확인 지연(기본 1.5초)이 지나야 구매 목록에 보인다.
test.use({ viewport: { width: 390, height: 844 } });

const SUBJECT_KEY = "nuno.dev-subject";
const TOKEN_KEY = "nuno.session-token";
const COAT = { key: "w21", name: "그레이 더블 울 하프코트", category: "outer" };

const toast = (page: Page) => page.getByRole("alert");
const chargeSheet = (page: Page) => page.getByRole("dialog", { name: "얼마나 충전할까요?" });
const testPayment = (page: Page) => page.getByRole("dialog", { name: "시험 결제" });

async function call<T>(
  page: Page,
  token: string,
  method: "GET" | "POST",
  path: string,
  body?: object,
): Promise<T> {
  const response = await page.request.fetch(`${API_URL}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
    data: body,
  });
  expect(response.ok(), `${method} ${path} ${response.status()}`).toBe(true);
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

/** 앱 첫 화면을 열고 골드 없는 새 시험 계정으로 로그인한 상태로 만든다. 세션 토큰을 돌려준다 */
async function signIn(page: Page): Promise<string> {
  await page.goto("/");
  await expect(page.getByRole("tab", { name: "홈" })).toBeVisible();
  const subject = `e2e-${crypto.randomUUID()}`;
  const login = await page.request.post(`${API_URL}/v1/dev/login`, { data: { subject } });
  expect(login.ok()).toBe(true);
  const { token } = (await login.json()) as { token: string };
  await page.evaluate(
    ([subjectKey, tokenKey, value, session]) => {
      localStorage.setItem(subjectKey, value);
      localStorage.setItem(tokenKey, session);
    },
    [SUBJECT_KEY, TOKEN_KEY, subject, token] as const,
  );
  return token;
}

const balanceOf = async (page: Page, token: string) =>
  (await call<{ balance: number }>(page, token, "GET", "/v1/gold")).balance;

/** e2e DB 에 관리자 SQL 을 돈다. 「골드 충전」 스위치는 운영자만 바꾸므로 이렇게 바꾼다 */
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

function setChargeSwitch(on: boolean): void {
  sql(
    `UPDATE feature_switches SET enabled = ${on}, reason = 'e2e', updated_by = 'e2e/gold-charge.spec.ts',
     updated_at = now() WHERE key = 'charge_gold'`,
  );
}

async function setTestPaymentDelay(page: Page, ms: number) {
  await page.waitForFunction(() => "nunoSetTestPaymentDelay" in globalThis);
  await page.evaluate(async (delay) => {
    const set = (
      globalThis as unknown as { nunoSetTestPaymentDelay: (ms: number) => Promise<void> }
    ).nunoSetTestPaymentDelay;
    await set(delay);
  }, ms);
}

async function openGold(page: Page, balance: number) {
  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: `내 골드 ${balance}골드` }).click();
  await expect(page.getByTestId("gold-screen")).toBeVisible();
}

async function openSettings(page: Page) {
  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "설정" }).click();
  await expect(page.getByRole("heading", { name: "설정", level: 1 })).toBeVisible();
}

test("D1: 가입 전 「골드 충전」 은 「결제하려면 가입해요」 를 거쳐 20골드, 50골드, 100골드 칸이 있는 충전 시트를 연다", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "골드 충전" }).click();

  const join = page.getByRole("dialog", { name: "결제하려면 가입해요" });
  await expect(join).toBeVisible();
  await join.getByRole("button", { name: "시험 계정으로 계속하기" }).click();

  const sheet = chargeSheet(page);
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByText("1골드는 100원이에요. 결제한 금액만큼 골드가 충전돼요", { exact: true }),
  ).toBeVisible();
  for (const label of ["20골드", "50골드", "100골드"]) {
    await expect(sheet.getByText(label, { exact: true })).toBeVisible();
  }
  await expect(
    sheet.getByText("쓰지 않은 골드는 결제 후 7일 안에 청약철회할 수 있어요", { exact: true }),
  ).toBeVisible();
  await expect(sheet.getByRole("link", { name: "환불 요청 방법" })).toBeVisible();
  // 가입했으므로 마이에는 「골드 충전」 줄 대신 「내 골드」 카드가 보인다.
  await sheet.getByRole("button", { name: "닫기" }).click();
  await expect(page.getByRole("button", { name: "내 골드 0골드" })).toBeVisible();
  await expect(page.getByRole("button", { name: "골드 충전" })).toHaveCount(0);
});

test("D2: 50골드 시험 결제는 「결제를 확인하고 있어요」 뒤에 충전되고, 취소하면 골드가 그대로다", async ({
  page,
}) => {
  const token = await signIn(page);
  await openGold(page, 0);

  await page.getByRole("button", { name: "충전하기" }).click();
  await chargeSheet(page).getByText("50골드", { exact: true }).click();
  await chargeSheet(page).getByRole("button", { name: "5,000원 결제하기" }).click();
  await expect(testPayment(page).getByText("5,000원", { exact: true })).toBeVisible();
  await testPayment(page).getByRole("button", { name: "결제하기" }).click();
  await expect(
    chargeSheet(page).getByText("결제를 확인하고 있어요", { exact: true }),
  ).toBeVisible();
  await expect(toast(page)).toHaveText("50골드를 충전했어요. 내 골드 50", { timeout: 15_000 });
  await expect(chargeSheet(page)).toHaveCount(0);
  const wallet = page.getByTestId("gold-screen");
  await expect(wallet.getByText("50골드", { exact: true })).toBeVisible();
  await expect(wallet.getByText("충전", { exact: true })).toBeVisible();
  await expect(wallet.getByText("+50골드", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "충전하기" }).click();
  await chargeSheet(page).getByText("50골드", { exact: true }).click();
  await chargeSheet(page).getByRole("button", { name: "5,000원 결제하기" }).click();
  await testPayment(page).getByRole("button", { name: "취소" }).click();
  await expect(toast(page)).toHaveText("결제가 취소됐어요. 골드는 그대로예요");
  await expect(chargeSheet(page)).toHaveCount(0);
  await expect(wallet.getByText("50골드", { exact: true })).toBeVisible();
  expect(await balanceOf(page, token)).toBe(50);
});

test("D2: 결제 확인이 10초 안에 되지 않으면 「골드 확인이 늦어지고 있어요」 와 「구매 내역 복원」 이 뜨고, 나중에 복원하면 빠진 골드가 들어온다", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const token = await signIn(page);
  await openGold(page, 0);
  await setTestPaymentDelay(page, 15_000);

  await page.getByRole("button", { name: "충전하기" }).click();
  await chargeSheet(page).getByText("20골드", { exact: true }).click();
  await chargeSheet(page).getByRole("button", { name: "2,000원 결제하기" }).click();
  await testPayment(page).getByRole("button", { name: "결제하기" }).click();
  const paidAt = Date.now();
  // worker 의 하루 구매 대조가 「구매 내역 복원」 보다 먼저 골드를 넣지 않게, 이 사용자를 방금 대조한 것으로 적는다.
  const subject = await page.evaluate((key) => localStorage.getItem(key) ?? "", SUBJECT_KEY);
  sql(
    `UPDATE purchase_attempts SET reconciled_at = now() WHERE user_id =
     (SELECT user_id FROM auth_identities WHERE subject = '${subject}')`,
  );
  await expect(
    chargeSheet(page).getByText("결제를 확인하고 있어요", { exact: true }),
  ).toBeVisible();
  await expect(toast(page)).toContainText("골드 확인이 늦어지고 있어요", { timeout: 20_000 });
  await expect(toast(page).getByRole("button", { name: "구매 내역 복원" })).toBeVisible();
  expect(await balanceOf(page, token)).toBe(0);

  // 가짜 구매가 목록에 보이는 15초 뒤 설정 「구매 내역 복원」 으로 빠진 골드를 받는다.
  await page.waitForTimeout(Math.max(0, paidAt + 16_000 - Date.now()));
  await page.getByRole("button", { name: "뒤로" }).click();
  await openSettings(page);
  await page.getByRole("button", { name: "구매 내역 복원" }).click();
  await expect(toast(page)).toHaveText("빠진 20골드를 추가했어요. 내 골드 20");
  expect(await balanceOf(page, token)).toBe(20);
});

test("D3: 「구매 내역 복원」 을 두 번 눌러도 빠진 골드가 없고 잔액이 그대로다. 「골드 충전」 스위치를 꺼도 복원은 같고 충전 버튼만 사라진다", async ({
  page,
}) => {
  // 스위치가 켜진 가입 전 마이에는 「골드 충전」 줄이 있다. 끈 뒤의 0개 단언과 같은 자리를 본다.
  await page.goto("/");
  await page.getByRole("tab", { name: "마이" }).click();
  await expect(page.getByRole("button", { name: "골드 충전" })).toBeVisible();

  const token = await signIn(page);
  await call(page, token, "POST", "/v1/dev/fake-purchases", {
    productId: "gold_50",
    confirmDelayMs: 0,
  });
  await call(page, token, "POST", "/v1/purchases/reconcile", {});
  expect(await balanceOf(page, token)).toBe(50);
  await page.reload();

  await openSettings(page);
  const restore = page.getByRole("button", { name: "구매 내역 복원" });
  for (let round = 0; round < 2; round += 1) {
    await restore.click();
    await expect(toast(page)).toHaveText("구매 내역을 확인했어요. 빠진 골드는 없어요");
    await expect(toast(page)).toHaveCount(0, { timeout: 5_000 });
  }
  expect(await balanceOf(page, token)).toBe(50);
  await page.getByRole("button", { name: "뒤로" }).click();
  await openGold(page, 50);
  await expect(page.getByRole("button", { name: "충전하기" })).toBeVisible();

  setChargeSwitch(false);
  try {
    await page.reload();
    await expect(
      page.getByTestId("gold-screen").getByText("50골드", { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "충전하기" })).toHaveCount(0);
    await page.getByRole("button", { name: "뒤로" }).click();

    await openSettings(page);
    await page.getByRole("button", { name: "구매 내역 복원" }).click();
    await expect(toast(page)).toHaveText("구매 내역을 확인했어요. 빠진 골드는 없어요");
    expect(await balanceOf(page, token)).toBe(50);

    // 가입 전 마이의 「골드 충전」 줄도 숨는다.
    await page.evaluate((key) => localStorage.removeItem(key), TOKEN_KEY);
    await page.goto("/");
    // 마이가 이번에 읽은 스위치 응답을 받은 뒤에 본다. 받기 전에는 줄이 없어 단언이 그냥 통과한다.
    const switches = page.waitForResponse((response) =>
      response.url().endsWith("/v1/feature-switches"),
    );
    await page.getByRole("tab", { name: "마이" }).click();
    const body = (await (await switches).json()) as {
      switches: { key: string; enabled: boolean }[];
    };
    expect(body.switches).toContainEqual({ key: "charge_gold", enabled: false });
    await expect(page.getByRole("button", { name: "프로필 편집" })).toBeVisible();
    await expect(page.getByRole("button", { name: "골드 충전" })).toHaveCount(0);
  } finally {
    setChargeSwitch(true);
  }
});

/** 무료 장 둘을 API 로 다 쓴다. 그 뒤 「완성 룩 만들기」 시트는 골드 부족 상태다 */
async function useUpTrials(page: Page, token: string) {
  const { currentVersion } = await call<{ currentVersion: number }>(
    page,
    token,
    "GET",
    "/v1/consents/generation-transfer",
  );
  await call(page, token, "POST", "/v1/consents", {
    kind: "generation_transfer",
    textVersion: currentVersion,
  });
  const item = { id: `s:${COAT.key}`, name: COAT.name, category: COAT.category, closet: null };
  for (let round = 0; round < 2; round += 1) {
    const { jobId } = await call<{ jobId: string }>(page, token, "POST", "/v1/generation-jobs", {
      requestId: `e2e-${crypto.randomUUID()}`,
      manifest: {
        twin: { preset: "harin", version: 1 },
        items: [{ ...item, imageHash: "" }],
        promptVersion: 1,
      },
      consentVersion: currentVersion,
      payWith: "trial",
    });
    await expect
      .poll(
        async () =>
          (await call<{ status: string }>(page, token, "GET", `/v1/generation-jobs/${jobId}`))
            .status,
        { timeout: 20_000 },
      )
      .toBe("succeeded");
    await call(page, token, "POST", `/v1/generation-jobs/${jobId}/keep`, { wornItems: [item] });
  }
}

test("「완성 룩 만들기」 골드 부족 상태의 「골드 충전」 은 충전 뒤 같은 시트로 돌아와 「4골드 사용」 을 보인다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  // 임시 진단: CI 에서만 앞 단계 하나가 2분 가까이 걸린다. 단계마다 걸린 시간을 로그로 남긴다.
  const started = Date.now();
  const logs: string[] = [];
  page.on("console", (message) => logs.push(`${message.type()}: ${message.text().slice(0, 300)}`));
  page.on("pageerror", (error) => logs.push(`pageerror: ${error.message.slice(0, 300)}`));
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) logs.push(`이동: ${frame.url()} ${Date.now() - started}ms`);
  });
  page.on("response", (response) => {
    if (response.status() >= 400) logs.push(`응답 ${response.status()}: ${response.url()}`);
  });
  page.on("requestfailed", (request) => logs.push(`요청 실패: ${request.url()}`));
  const mark = (step: string) => console.log(`진단: ${step} ${Date.now() - started}ms`);
  const token = await signIn(page);
  mark("로그인");
  await useUpTrials(page, token);
  mark("무료 장 소진");

  await page.goto("/");
  mark("첫 화면");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  mark("피팅룸 탭");
  await expect(page.getByRole("button", { name: "옷 목록 크게 올리기" })).toBeVisible();
  await page.getByRole("button", { name: "옷 비우기" }).click();
  mark("옷 비우기 누름");
  await expect(toast(page)).toContainText("옷을 모두 비웠어요");
  mark("비움 알림");
  await page
    .getByRole("list", { name: "옷 목록" })
    .getByRole("button", { name: COAT.name, exact: true })
    .click();
  mark("코트 누름");
  await page.getByRole("button", { name: "이대로 입히기" }).click();
  mark("이대로 입히기 누름");

  const make = page.getByRole("dialog", { name: "완성 룩 만들기" });
  // 임시 진단: CI 에서만 이 단언이 실패한다. 실패하면 그때 화면 글자와 계정 응답을 로그로 남긴다.
  try {
    await expect(make.getByText("부족한 골드", { exact: true })).toBeVisible();
  } catch (caught) {
    mark("시트 기다림 끝");
    const dialogs = await page.getByRole("dialog").allInnerTexts();
    console.log("진단: 열린 시트", JSON.stringify(dialogs));
    console.log("진단: 주소", page.url());
    console.log("진단: 기록", JSON.stringify(logs.slice(-40), null, 1));
    console.log(
      "진단: 화면 글자",
      (await page.locator("body").innerText({ timeout: 3_000 })).slice(0, 1500),
    );
    await expect(make.getByText("부족한 골드", { exact: true }))
      .toBeVisible({ timeout: 20_000 })
      .then(
        () => mark("20초 안에는 보임"),
        () => mark("20초에도 안 보임"),
      );
    console.log(
      "진단: 골드 응답",
      JSON.stringify(await call(page, token, "GET", "/v1/gold").catch(() => null)),
    );
    throw caught;
  }
  await make.getByRole("button", { name: "골드 충전" }).click();
  await expect(make).toHaveCount(0);
  await chargeSheet(page).getByRole("button", { name: "2,000원 결제하기" }).click();
  await testPayment(page).getByRole("button", { name: "결제하기" }).click();
  await expect(toast(page)).toHaveText("20골드를 충전했어요. 내 골드 20", { timeout: 15_000 });
  await expect(make.getByRole("button", { name: "4골드 사용" })).toBeVisible();
  await expect(make.getByText("20골드", { exact: true })).toBeVisible();
});

test("「옷장 칸 추가」 골드 부족 상태의 「4골드 충전하고 계속하기」 는 충전 뒤 칸 추가를 이어 간다", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const token = await signIn(page);
  await page.reload();
  await page.waitForFunction(() => "nunoAddBuiltInGarments" in globalThis);
  await page.evaluate(async () => {
    const add = (globalThis as unknown as { nunoAddBuiltInGarments: (n: number) => Promise<void> })
      .nunoAddBuiltInGarments;
    await add(100);
  });

  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "옷장" }).click();
  await expect(page.getByRole("button", { name: /^내 옷 \d+$/ })).toHaveText(/내 옷 100/, {
    timeout: 30_000,
  });
  await page.getByRole("button", { name: "옷 추가", exact: true }).first().click();
  await page
    .getByRole("dialog", { name: "옷을 어떻게 추가할까요?" })
    .getByRole("button", { name: "사진 찍기" })
    .click();
  await page
    .getByRole("dialog", { name: "옷장 100칸이 다 찼어요" })
    .getByRole("button", { name: "옷장 칸 추가" })
    .click();

  const offer = page.getByRole("dialog", { name: "옷장 칸 추가" });
  await expect(offer.getByText("부족한 골드", { exact: true })).toBeVisible();
  await offer.getByRole("button", { name: "4골드 충전하고 계속하기" }).click();
  await expect(chargeSheet(page).getByRole("radio", { name: "20골드 2,000원" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await chargeSheet(page).getByRole("button", { name: "2,000원 결제하기" }).click();
  await testPayment(page).getByRole("button", { name: "결제하기" }).click();
  await expect(toast(page)).toHaveText("옷장 칸을 20칸 추가했어요. 내 옷장 100 / 120칸", {
    timeout: 15_000,
  });
  expect(await balanceOf(page, token)).toBe(16);
});

test("앱을 켤 때 7일 안에 결제를 시도했으면 구매 대조로 빠진 골드를 받는다", async ({ page }) => {
  const token = await signIn(page);
  await call(page, token, "POST", "/v1/dev/fake-purchases", {
    productId: "gold_20",
    confirmDelayMs: 0,
  });
  await page.evaluate(
    (at) => localStorage.setItem("nuno.purchase-attempt-at", at),
    new Date().toISOString(),
  );
  await page.reload();
  await expect.poll(() => balanceOf(page, token), { timeout: 10_000 }).toBe(20);
  await page.getByRole("tab", { name: "마이" }).click();
  await expect(page.getByRole("button", { name: "내 골드 20골드" })).toBeVisible();
});

test("결제 시도를 기록하는 동안 「닫기」 를 눌러도 충전 시트가 닫히지 않고 「시험 결제」 로 이어 간다", async ({
  page,
}) => {
  const token = await signIn(page);
  await openGold(page, 0);
  // 결제 시도 응답을 1.5초 늦춰 그사이 「닫기」 와 다른 칸을 누른다.
  await page.route("**/v1/purchases/attempts", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    await route.continue();
  });

  await page.getByRole("button", { name: "충전하기" }).click();
  const sheet = chargeSheet(page);
  await sheet.getByRole("button", { name: "2,000원 결제하기" }).click();
  await sheet.getByRole("button", { name: "닫기" }).click({ force: true });
  await expect(sheet.getByRole("radio", { name: "20골드 2,000원" })).toBeVisible();
  await sheet.getByRole("radio", { name: "50골드 5,000원" }).click({ force: true });
  await expect(testPayment(page)).toBeVisible();
  await expect(testPayment(page).getByText("2,000원", { exact: true })).toBeVisible();
  await testPayment(page).getByRole("button", { name: "취소" }).click();
  await expect(toast(page)).toHaveText("결제가 취소됐어요. 골드는 그대로예요");
  await expect(sheet).toHaveCount(0);
  expect(await balanceOf(page, token)).toBe(0);
});
