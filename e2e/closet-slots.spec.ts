import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { API_URL, signInWithGold } from "./server-looks";

// 기대값은 로드맵 T8 DoD D31, T3 DoD D17 문장과 plan_T8 「화면 테스트 시나리오」 D31 이다.
// 옷 100벌은 웹 개발 빌드 전용 시험 함수 nunoAddBuiltInGarments 로 넣는다(앱의 옷 저장 함수를 쓴다).
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/T8";
const FIXTURES = "e2e/fixtures/garments";
const COAT = { key: "w21", name: "그레이 더블 울 하프코트", category: "outer" };

const toast = (page: Page) => page.getByRole("alert");
const shot = (page: Page, name: string) =>
  page.screenshot({ path: `${EVIDENCE}/${name}.jpg`, type: "jpeg", quality: 80 });
const segment = (page: Page, label: "내 옷" | "담은 옷") =>
  page.getByRole("button", { name: new RegExp(`^${label} \\d+$`) });

async function call<T>(
  page: Page,
  token: string,
  method: "GET" | "POST",
  path: string,
  body?: object,
) {
  const response = await page.request.fetch(`${API_URL}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
    data: body,
  });
  expect(response.ok(), `${method} ${path} ${response.status()}`).toBe(true);
  return (await response.json()) as T;
}

/** 무료 장으로 코트 한 벌을 입은 완성 룩을 만들어 「모든 룩」 에 저장한다. 시험용 골드는 쓰지 않는다 */
async function keepTrialLook(page: Page, token: string) {
  const { currentVersion } = await call<{ currentVersion: number }>(
    page,
    token,
    "GET",
    "/v1/consents/generation-transfer",
  );
  const { jobId } = await call<{ jobId: string }>(page, token, "POST", "/v1/generation-jobs", {
    requestId: `e2e-${crypto.randomUUID()}`,
    manifest: {
      twin: { preset: "harin", version: 1 },
      items: [
        {
          id: `s:${COAT.key}`,
          name: COAT.name,
          category: COAT.category,
          closet: null,
          imageHash: "",
        },
      ],
      promptVersion: 1,
    },
    consentVersion: currentVersion,
    payWith: "trial",
  });
  await expect
    .poll(
      async () =>
        (await call<{ status: string }>(page, token, "GET", `/v1/generation-jobs/${jobId}`)).status,
      { timeout: 20_000 },
    )
    .toBe("succeeded");
  await call(page, token, "POST", `/v1/generation-jobs/${jobId}/keep`, {
    wornItems: [{ id: `s:${COAT.key}`, name: COAT.name, category: COAT.category, closet: null }],
  });
}

/** e2e DB 에 관리자 SQL 을 돈다. 환불로 유상 잔액이 음수인 계정은 앱 흐름으로 만들 수 없어 이렇게 만든다 */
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

async function fillCloset(page: Page, count: number) {
  await page.waitForFunction(() => "nunoAddBuiltInGarments" in globalThis);
  await page.evaluate(async (n) => {
    const add = (globalThis as unknown as { nunoAddBuiltInGarments: (n: number) => Promise<void> })
      .nunoAddBuiltInGarments;
    await add(n);
  }, count);
}

async function openCloset(page: Page) {
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "옷장" }).click();
}

test("D31, T3 D17: 100칸이 찬 옷장은 옷을 받지 않고, 「4골드 사용」 으로 20칸을 추가하면 「내 골드」 에 「옷장 칸 추가」 가 남는다", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const token = await signInWithGold(page, 20);
  await keepTrialLook(page, token);
  await page.reload();
  await page.waitForFunction(() => "nunoAddBuiltInGarments" in globalThis);
  await page.evaluate(async () => {
    const add = (globalThis as unknown as { nunoAddBuiltInGarments: (n: number) => Promise<void> })
      .nunoAddBuiltInGarments;
    await add(100);
  });

  // 옷장 「옷 추가」 → 「사진 찍기」: 칸이 다 찼다는 시트가 뜨고 1 / 4 는 열리지 않는다.
  await openCloset(page);
  await expect(segment(page, "내 옷")).toHaveText(/내 옷 100/, { timeout: 30_000 });
  await page.getByRole("button", { name: "옷 추가", exact: true }).first().click();
  const addSheet = page.getByRole("dialog", { name: "옷을 어떻게 추가할까요?" });
  await expect(addSheet.getByText("내 옷장 100 / 100칸", { exact: true })).toBeVisible();
  await addSheet.getByRole("button", { name: "사진 찍기" }).click();
  const full = page.getByRole("dialog", { name: "옷장 100칸이 다 찼어요" });
  await expect(full.getByRole("button", { name: "옷장 칸 추가" })).toBeVisible();
  await expect(full.getByText("내 옷장 100 / 100칸", { exact: true })).toBeVisible();
  await expect(
    full.getByText("옷장 칸을 추가하면 옷을 더 추가할 수 있어요. 4골드로 20칸을 추가해요", {
      exact: true,
    }),
  ).toBeVisible();
  await shot(page, "d31-closet-full");
  await full.getByRole("button", { name: "닫기" }).click();
  await expect(full).toHaveCount(0);
  await expect(addSheet.getByText("내 옷장 100 / 100칸", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "옷을 펼쳐 놓고 찍어 주세요" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(addSheet).toHaveCount(0);
  await expect(segment(page, "내 옷")).toHaveText(/내 옷 100/);

  // 입은 옷 시트의 「옷장에 담기」 도 같은 시트를 열고 옷은 들어가지 않는다.
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "룩북" }).click();
  await page.getByRole("button", { name: /^모든 룩 룩북 보기/ }).click();
  await expect(page.getByRole("heading", { name: "모든 룩" })).toBeVisible();
  await page
    .getByTestId("lookbook-book")
    .getByRole("button", { name: "입은 옷 1벌 보기", exact: true })
    .click();
  const worn = page.getByRole("dialog", { name: "입은 옷 1개" });
  await worn.getByRole("checkbox", { name: `${COAT.name} 고르기` }).click();
  await worn.getByRole("button", { name: "옷장에 담기 1" }).click();
  await expect(full.getByText("내 옷장 100 / 100칸", { exact: true })).toBeVisible();
  await shot(page, "d31-keep-full");

  // 「옷장 칸 추가」 → 「옷장 칸 추가」 시트 → 「4골드 사용」
  await full.getByRole("button", { name: "옷장 칸 추가" }).click();
  const offer = page.getByRole("dialog", { name: "옷장 칸 추가" });
  await expect(offer.getByText("4골드", { exact: true })).toBeVisible();
  await expect(offer.getByText("20골드", { exact: true })).toBeVisible();
  await shot(page, "d31-offer");
  await offer.getByRole("button", { name: "4골드 사용" }).click();
  await expect(toast(page)).toHaveText("옷장 칸을 20칸 추가했어요. 내 옷장 100 / 120칸");
  await expect(offer).toHaveCount(0);
  await shot(page, "d31-added");
  // 칸을 추가해도 담던 옷은 저절로 들어가지 않는다.
  await expect(worn.getByRole("button", { name: "옷장에 담기 1" })).toBeVisible();

  // 「내 골드」: 잔액 16, 내역 「옷장 칸 추가」 -4골드
  await page.goto("/");
  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "내 골드 16골드" }).click();
  const ledger = page.getByLabel("사용 내역");
  await expect(page.getByTestId("gold-screen").getByText("16골드", { exact: true })).toBeVisible();
  await expect(ledger.getByText("옷장 칸 추가", { exact: true })).toBeVisible();
  await expect(ledger.getByText("-4골드", { exact: true })).toBeVisible();
  await shot(page, "d31-gold-ledger");

  // 「옷 추가」 로 한 벌을 넣으면 「내 옷장 101 / 120칸」
  await page.goto("/");
  await openCloset(page);
  await page.getByRole("button", { name: "옷 추가", exact: true }).first().click();
  await expect(addSheet.getByText("내 옷장 100 / 120칸", { exact: true })).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await addSheet.getByRole("button", { name: "앨범에서 고르기" }).click();
  await (await chooser).setFiles(`${FIXTURES}/knit-stripe.jpg`);
  await expect(page.getByRole("heading", { name: "배경을 지웠어요" })).toBeVisible();
  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByRole("heading", { name: "어떤 옷인가요?" })).toBeVisible();
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByRole("button", { name: "내 옷에 추가" }).click();
  await expect(page.getByRole("heading", { name: "내 옷에 추가했어요" })).toBeVisible();
  await expect(
    page.getByText("사진으로 계산한 크기로 입혀요. 내 옷장 101 / 120칸", { exact: true }),
  ).toBeVisible();
  await shot(page, "d31-after-add");
});

test("4 / 4 에서 옷장이 차면 고치던 옷을 둔 채 시트가 뜨고, 가입 전이면 「골드를 쓰려면 가입해요」 를 거쳐 부족한 골드 표가 보인다", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await page.goto("/");
  await page.waitForFunction(() => "nunoAddBuiltInGarments" in globalThis);
  const fill = (count: number) =>
    page.evaluate(async (n) => {
      const add = (
        globalThis as unknown as { nunoAddBuiltInGarments: (n: number) => Promise<void> }
      ).nunoAddBuiltInGarments;
      await add(n);
    }, count);
  await fill(99);

  // 99벌이면 아직 한 칸이 남아 옷 추가가 열린다.
  await openCloset(page);
  await expect(segment(page, "내 옷")).toHaveText(/내 옷 99/, { timeout: 30_000 });
  await page.getByRole("button", { name: "옷 추가", exact: true }).first().click();
  const addSheet = page.getByRole("dialog", { name: "옷을 어떻게 추가할까요?" });
  await expect(addSheet.getByText("내 옷장 99 / 100칸", { exact: true })).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await addSheet.getByRole("button", { name: "앨범에서 고르기" }).click();
  await (await chooser).setFiles(`${FIXTURES}/knit-stripe.jpg`);
  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByRole("heading", { name: "어떤 옷인가요?" })).toBeVisible();
  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByRole("heading", { name: "트윈에 맞춰 보세요" })).toBeVisible();

  // 그사이 옷장이 100벌이 되면 「내 옷에 추가」 는 옷을 넣지 않고 시트를 연다.
  await fill(1);
  await page.getByRole("button", { name: "내 옷에 추가" }).click();
  const full = page.getByRole("dialog", { name: "옷장 100칸이 다 찼어요" });
  await expect(full.getByText("내 옷장 100 / 100칸", { exact: true })).toBeVisible();
  await shot(page, "d31-fit-full");
  await full.getByRole("button", { name: "옷장 칸 추가" }).click();

  const join = page.getByRole("dialog", { name: "골드를 쓰려면 가입해요" });
  await expect(
    join.getByText("가입은 무료예요. 닫아도 옷장은 이 휴대폰에 그대로 남아요"),
  ).toBeVisible();
  await shot(page, "d31-join");
  await join.getByRole("button", { name: "시험 계정으로 계속하기" }).click();

  // 새 계정은 골드가 없다. 버튼 대신 필요한 골드, 내 골드, 부족한 골드 표만 보인다.
  const offer = page.getByRole("dialog", { name: "옷장 칸 추가" });
  await expect(offer.getByText("필요한 골드", { exact: true })).toBeVisible();
  await expect(offer.getByText("0골드", { exact: true })).toBeVisible();
  await expect(offer.getByText("부족한 골드", { exact: true })).toBeVisible();
  await expect(offer.getByRole("button", { name: "4골드 사용" })).toHaveCount(0);
  await shot(page, "d31-offer-short");
  await offer.getByRole("button", { name: "닫기" }).click();

  // 고치던 옷은 4 / 4 에 그대로 있고 옷장에는 들어가지 않았다.
  await expect(page.getByRole("heading", { name: "트윈에 맞춰 보세요" })).toBeVisible();
  await expect(page.getByRole("button", { name: "내 옷에 추가" })).toBeVisible();
});

test("유상 잔액이 음수라 서버가 거절하면 「옷장 칸 추가」 시트를 다시 열지 않고 「옷장 칸을 추가하지 못했어요」 를 띄운다", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const token = await signInWithGold(page, 20);
  const { user } = await call<{ user: { id: string } }>(page, token, "GET", "/v1/me");
  // 환불로 유상 골드가 1 빠진 상태: 무상 20, 유상 -1, 「내 골드」 19
  sql(`WITH t AS (
         INSERT INTO gold_transactions (user_id, kind, idempotency_key, memo, created_at)
         VALUES ('${user.id}', 'adjustment', 'e2e-adjust:${user.id}', '시험 조정', now()) RETURNING id)
       INSERT INTO gold_entries (transaction_id, account_id, amount, created_at)
       SELECT t.id, a.id, CASE WHEN a.user_id IS NULL THEN 1 ELSE -1 END, now()
       FROM t, gold_accounts a
       WHERE (a.user_id = '${user.id}' AND a.kind = 'paid_gold')
          OR (a.user_id IS NULL AND a.kind = 'refund_clearing')`);
  await page.reload();
  await fillCloset(page, 100);

  await openCloset(page);
  await expect(segment(page, "내 옷")).toHaveText(/내 옷 100/, { timeout: 30_000 });
  await page.getByRole("button", { name: "옷 추가", exact: true }).first().click();
  const addSheet = page.getByRole("dialog", { name: "옷을 어떻게 추가할까요?" });
  await addSheet.getByRole("button", { name: "사진 찍기" }).click();
  await page
    .getByRole("dialog", { name: "옷장 100칸이 다 찼어요" })
    .getByRole("button", { name: "옷장 칸 추가" })
    .click();
  const offer = page.getByRole("dialog", { name: "옷장 칸 추가" });
  await expect(offer.getByText("19골드", { exact: true })).toBeVisible();
  await offer.getByRole("button", { name: "4골드 사용" }).click();
  await expect(toast(page)).toHaveText("옷장 칸을 추가하지 못했어요. 잠시 후 다시 시도해 주세요");
  await expect(offer).toHaveCount(0);
  // 알림이 옷 추가 시트 뒤에 가려지지 않게 그 시트도 닫힌다.
  await expect(page.getByRole("dialog", { name: "옷을 어떻게 추가할까요?" })).toHaveCount(0);
  await expect(toast(page)).toBeVisible();
  await shot(page, "d31-buy-refused");
});
