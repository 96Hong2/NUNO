import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { API_URL } from "./server-looks";
import { passSignup } from "./signup";

// 기대값은 로드맵 T8 DoD D24, D33 문장과 plan_T8 「화면 테스트 시나리오」 D24, D33, 설계 결정의
// 「계정 삭제」 화면 줄, 「계정 삭제가 끝났어요」 시트, 「계정 삭제를 취소했어요」, 「삭제된 계정이에요」 다.
// 버튼과 확인 문구의 「지우기」 는 업무 화면 용어 「삭제」 로 바꿨다(GLOSSARY 「계정, 골드, 안전」).
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/T8";
const TOKEN_KEY = "nuno.session-token";
const SUBJECT_KEY = "nuno.dev-subject";
const RECORD_KEY = "nuno.deletion-request";
const DAY_MS = 24 * 60 * 60 * 1000;
const LEGAL_NOTE = "법으로 보관해야 하는 결제와 환불 기록만 5년 동안 따로 보관해요";

const toast = (page: Page) => page.getByRole("alert");
const heading = (page: Page, name: string) =>
  page.getByRole("heading", { name, exact: true, level: 1 });
const doneSheet = (page: Page) => page.getByRole("dialog", { name: "계정 삭제가 끝났어요" });
const confirmSheet = (page: Page) =>
  page.getByRole("dialog", { name: "이 휴대폰의 옷장과 「내 코디」 를 삭제할까요?" });
const shot = (page: Page, name: string) =>
  page.screenshot({ path: `${EVIDENCE}/${name}.jpg`, type: "jpeg", quality: 80 });
const stored = (page: Page, key: string) =>
  page.evaluate((name) => localStorage.getItem(name), key);

/** e2e DB 에 관리자 SQL 을 돈다. 유상 골드와 서버 기한은 앱 흐름으로 만들 수 없어 이렇게 만든다 */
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
    ].concat(["-c", query]),
    { encoding: "utf8" },
  ).trim();
}

/** 새 시험 계정으로 로그인한 상태로 연다. 앱 「시험 계정으로 계속하기」 와 같은 subject 를 기기에 적는다 */
async function signInNewAccount(page: Page): Promise<{ token: string; userId: string }> {
  await page.goto("/");
  await expect(page.getByRole("tab", { name: "홈" })).toBeVisible();
  const subject = `e2e-deletion-${crypto.randomUUID()}`;
  const login = await page.request.post(`${API_URL}/v1/dev/login`, { data: { subject } });
  expect(login.ok()).toBe(true);
  const signedIn = (await login.json()) as { token: string; userId: string };
  await page.evaluate(
    ([subjectKey, tokenKey, value, token]) => {
      localStorage.setItem(subjectKey, value);
      localStorage.setItem(tokenKey, token);
    },
    [SUBJECT_KEY, TOKEN_KEY, subject, signedIn.token] as const,
  );
  await page.reload();
  await expect(page.getByRole("tab", { name: "홈" })).toBeVisible();
  return signedIn;
}

async function openAccountDeletion(page: Page) {
  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "설정" }).click();
  await expect(heading(page, "설정")).toBeVisible();
  await page.getByRole("button", { name: "계정 삭제" }).click();
  await expect(heading(page, "계정 삭제")).toBeVisible();
  await expect(page.getByText("완성 룩과 룩북", { exact: true })).toBeVisible();
}

/** 「계정 삭제 신청」 → 확인 시트 → 로그아웃된 마이 */
async function requestDeletion(page: Page) {
  await page.getByRole("button", { name: "계정 삭제 신청" }).click();
  const confirm = page.getByRole("dialog", { name: "계정 삭제를 신청할까요?" });
  await confirm.getByRole("button", { name: "계정 삭제 신청" }).click();
  await expect(toast(page)).toContainText("계정 삭제를 신청했어요");
  await expect(page.getByRole("tab", { name: "마이" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: "프로필 편집" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^내 골드/ })).toHaveCount(0);
  expect(await stored(page, TOKEN_KEY)).toBeNull();
}

async function openFitting(page: Page, cell: "코디" | "옷장") {
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: cell }).click();
}

async function addGarments(page: Page, count: number) {
  await page.waitForFunction(() => "nunoAddBuiltInGarments" in globalThis);
  await page.evaluate(async (n) => {
    const add = (globalThis as unknown as { nunoAddBuiltInGarments: (n: number) => Promise<void> })
      .nunoAddBuiltInGarments;
    await add(n);
  }, count);
}

/** 옷장 「내 옷」 두 벌과 「내 코디」 한 벌을 기기에 둔다 */
async function fillDevice(page: Page) {
  await addGarments(page, 2);
  await page.reload();
  await openFitting(page, "옷장");
  await expect(page.getByRole("button", { name: /^내 옷 2$/ })).toBeVisible();
  await openFitting(page, "코디");
  await page.getByRole("button", { name: "내 코디" }).click();
  const mine = page.getByRole("dialog", { name: "내 코디" });
  await mine.getByRole("button", { name: "지금 코디 담기", exact: true }).click();
  await expect(toast(page)).toContainText("내 코디에 저장했어요 1/5");
  await mine.getByRole("button", { name: "닫기" }).last().click();
  await expect(mine).toHaveCount(0);
}

/** 기기 시각을 신청 7일 1분 뒤로 옮기고 앱을 다시 연다 */
async function reopenAfterDue(page: Page) {
  const record = JSON.parse((await stored(page, RECORD_KEY)) ?? "null") as {
    requestedAt: string;
    dueAt: string;
  } | null;
  expect(record).not.toBeNull();
  const requestedAt = Date.parse(record?.requestedAt ?? "");
  // 서버 기한은 신청 7일 뒤다. 기기에 적은 기한이 그 값인지 먼저 본다(서버와 기기 시각 차 1분 안).
  expect(Math.abs(Date.parse(record?.dueAt ?? "") - (requestedAt + 7 * DAY_MS))).toBeLessThan(
    60_000,
  );
  await page.clock.setSystemTime(new Date(requestedAt + 7 * DAY_MS + 60_000));
  await page.reload();
}

test("D33: 「계정 삭제」 화면에 서버에서 삭제되는 자료 줄과 「법으로 보관해야 하는 결제와 환불 기록만 5년 동안 따로 보관해요」 가 보인다", async ({
  page,
}) => {
  const { token, userId } = await signInNewAccount(page);
  // 유상 골드 50 을 원장에 넣는다(실제 구매가 들어가는 DB 함수).
  sql(
    `SELECT granted FROM nuno_iap_grant('${userId}', 'app_store', 'production', 'e2e-${crypto.randomUUID()}', 'gold_50', 50, now(), now())`,
  );
  const retention = await page.request.get(`${API_URL}/v1/consents/generation-transfer`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const { retentionDays } = (await retention.json()) as { retentionDays: number | null };
  expect(retentionDays).not.toBeNull();

  await openAccountDeletion(page);
  await expect(page.getByText(LEGAL_NOTE, { exact: false })).toBeVisible();
  await expect(page.getByText("완성 룩을 만들 때 올린 옷 사진", { exact: true })).toBeVisible();
  await expect(page.getByText("모두 삭제", { exact: true })).toHaveCount(2);
  const gold = page.getByRole("button", { name: /충전한 골드 50/ });
  await expect(gold).toContainText("환불 신청 가능");
  await expect(page.getByText("AI 업체에 보낸 기록", { exact: true })).toBeVisible();
  await expect(
    page.getByText(`보낸 날부터 ${retentionDays}일 뒤 업체가 삭제해요`, { exact: true }),
  ).toBeVisible();
  await shot(page, "d33-account-deletion");
});

test("D24: 삭제가 확정된 뒤 앱을 열어 「그대로 두기」 를 고르면 옷장과 「내 코디」 가 그대로 보이고, 다시 열어도 시트가 뜨지 않는다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signInNewAccount(page);
  await fillDevice(page);

  await openAccountDeletion(page);
  // 유상 잔액이 0 이면 「충전한 골드 N」 줄이 없다. 뒤에 남은 설정 「구매 내역 복원」 설명에도 같은 낱말이 있어 줄 머리로 찾는다.
  await expect(page.getByText(/^충전한 골드/)).toHaveCount(0);
  await requestDeletion(page);
  await shot(page, "d24-signed-out-my");

  await reopenAfterDue(page);
  await expect(doneSheet(page)).toBeVisible();
  await expect(
    doneSheet(page).getByText("이 휴대폰에 옷장과 「내 코디」 가 남아 있어요", { exact: true }),
  ).toBeVisible();
  await shot(page, "d24-deletion-done-sheet");
  await doneSheet(page).getByRole("button", { name: "그대로 두기" }).click();
  await expect(doneSheet(page)).toHaveCount(0);
  expect(await stored(page, RECORD_KEY)).toBeNull();
  expect(await stored(page, TOKEN_KEY)).toBeNull();

  await openFitting(page, "옷장");
  await expect(page.getByRole("button", { name: /^내 옷 2$/ })).toBeVisible();
  await shot(page, "d24-closet-kept");
  await openFitting(page, "코디");
  await page.getByRole("button", { name: "내 코디" }).click();
  const mine = page.getByRole("dialog", { name: "내 코디" });
  await expect(mine.getByRole("button", { name: /코디 입히기$/ })).toHaveCount(1);
  await shot(page, "d24-my-outfits-kept");
  await mine.getByRole("button", { name: "닫기" }).last().click();

  // 다시 열어도 시트가 뜨지 않는다. 시트를 고르는 판단은 기기 신청 기록 하나로 하고, 그 기록이 없다.
  await page.reload();
  await expect(page.getByRole("tab", { name: "홈" })).toBeVisible();
  await openFitting(page, "옷장");
  await expect(page.getByRole("button", { name: /^내 옷 2$/ })).toBeVisible();
  await expect(doneSheet(page)).toHaveCount(0);
});

test("삭제가 확정된 뒤 「이 휴대폰에서도 삭제」 를 고르면 확인 시트를 거쳐 기기 기록을 모두 삭제하고 온보딩 첫 화면으로 간다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signInNewAccount(page);
  await fillDevice(page);
  await openAccountDeletion(page);
  await requestDeletion(page);
  await reopenAfterDue(page);

  await doneSheet(page).getByRole("button", { name: "이 휴대폰에서도 삭제" }).click();
  await expect(confirmSheet(page)).toBeVisible();
  await shot(page, "d24-delete-confirm");
  // 「취소」 는 앞 시트로 돌아가고 기록은 그대로다.
  await confirmSheet(page).getByRole("button", { name: "취소" }).click();
  await expect(doneSheet(page)).toBeVisible();
  expect(await stored(page, RECORD_KEY)).not.toBeNull();

  await doneSheet(page).getByRole("button", { name: "이 휴대폰에서도 삭제" }).click();
  await confirmSheet(page).getByRole("button", { name: "삭제", exact: true }).click();
  // 기기 DB 를 비우면 닉네임도 지워져 새 설치처럼 간편 가입 화면부터 연다.
  await expect(page.getByRole("button", { name: "카카오로 시작하기" })).toBeVisible();
  expect(await stored(page, RECORD_KEY)).toBeNull();
  expect(await stored(page, SUBJECT_KEY)).toBeNull();
  expect(await stored(page, TOKEN_KEY)).toBeNull();
  // e2e 타입에는 DOM 이 없어 브라우저 OPFS 면을 필요한 만큼만 적는다.
  type OpfsRoot = { getDirectoryHandle(name: string): Promise<unknown> };
  const garmentFolder = await page.evaluate(async () => {
    const { storage } = (
      globalThis as unknown as { navigator: { storage: { getDirectory(): Promise<OpfsRoot> } } }
    ).navigator;
    const root = await storage.getDirectory();
    return root
      .getDirectoryHandle("garments")
      .then(() => "있음")
      .catch(() => "없음");
  });
  expect(garmentFolder).toBe("없음");

  // 온보딩을 다시 마치면 옷장은 빈 상태다.
  await passSignup(page);
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByRole("button", { name: "건너뛰기" }).click();
  await expect(page.getByRole("tab", { name: "홈" })).toBeVisible();
  const tour = page.getByRole("dialog", { name: "처음 둘러보기" });
  await tour.getByRole("button", { name: "건너뛰기" }).click();
  await openFitting(page, "옷장");
  await expect(page.getByRole("button", { name: /^내 옷 0$/ })).toBeVisible();
});

test("삭제 기한 안에 다시 로그인하면 「계정 삭제를 취소했어요」 가 뜨고, 기한이 지난 계정은 「삭제된 계정이에요」 가 뜬다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const { userId } = await signInNewAccount(page);
  await openAccountDeletion(page);
  await requestDeletion(page);
  expect(await stored(page, RECORD_KEY)).not.toBeNull();

  // 기한 안: 가입 시트의 「시험 계정으로 계속하기」 로 같은 subject 로 로그인한다.
  const join = page.getByRole("dialog", { name: "완성 룩을 만들려면 가입이 필요해요" });
  await openFitting(page, "코디");
  await page.getByRole("button", { name: "이대로 입히기" }).click();
  await join.getByRole("button", { name: "시험 계정으로 계속하기" }).click();
  await expect(toast(page)).toContainText("계정 삭제를 취소했어요");
  await shot(page, "d24-deletion-cancelled");
  expect(await stored(page, RECORD_KEY)).toBeNull();
  expect(sql(`SELECT status FROM users WHERE id = '${userId}'`)).toBe("active");

  // 다시 신청하고, 서버 기한을 지난 시각으로 옮긴 뒤 같은 subject 로 로그인한다.
  await page.goto("/");
  await openAccountDeletion(page);
  await requestDeletion(page);
  // 기한만 지난 시각으로 옮기면 1분마다 도는 worker 의 「계정 삭제 확정」 이 이 계정을 먼저 지울 수 있다.
  // 지워진 계정의 subject 로 로그인하면 새 계정이 생겨 알림이 뜨지 않으므로, 다음 확정 시도 시각을 뒤로 민다.
  sql(
    `UPDATE users SET deletion_due_at = now() - interval '1 minute', deletion_next_attempt_at = now() + interval '1 hour' WHERE id = '${userId}'`,
  );
  await openFitting(page, "코디");
  await page.getByRole("button", { name: "이대로 입히기" }).click();
  await join.getByRole("button", { name: "시험 계정으로 계속하기" }).click();
  await expect(toast(page)).toContainText("삭제된 계정이에요");
  await shot(page, "d24-account-deleted-login");
  expect(await stored(page, TOKEN_KEY)).toBeNull();
});

test("신청 응답을 잃으면 임시 기록이 남고, 다시 누를 때 로그아웃돼도 7일 뒤 「계정 삭제가 끝났어요」 가 뜬다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signInNewAccount(page);
  await openAccountDeletion(page);

  // 서버는 신청을 받지만 앱은 응답을 받지 못한다.
  await page.route("**/v1/account/deletion-request", async (route) => {
    await route.fetch();
    await route.abort("failed");
  });
  await page.getByRole("button", { name: "계정 삭제 신청" }).click();
  const confirm = page.getByRole("dialog", { name: "계정 삭제를 신청할까요?" });
  await confirm.getByRole("button", { name: "계정 삭제 신청" }).click();
  await expect(toast(page)).toContainText(
    "계정 삭제를 신청하지 못했어요. 잠시 후 다시 시도해 주세요",
  );
  const provisional = JSON.parse((await stored(page, RECORD_KEY)) ?? "null") as {
    confirmed: boolean;
  } | null;
  expect(provisional?.confirmed).toBe(false);
  await page.unroute("**/v1/account/deletion-request");

  // 앞 신청이 세션을 철회해 이번에는 401 이다. 기록을 남긴 채 로그아웃된 마이로 간다.
  await confirm.getByRole("button", { name: "계정 삭제 신청" }).click();
  await expect(toast(page)).toContainText(
    "로그아웃됐어요. 계정 삭제 신청이 이미 접수됐을 수 있어요",
  );
  await expect(page.getByRole("tab", { name: "마이" })).toHaveAttribute("aria-selected", "true");
  expect(await stored(page, TOKEN_KEY)).toBeNull();
  await shot(page, "d24-request-signed-out");

  await reopenAfterDue(page);
  await expect(doneSheet(page)).toBeVisible();
});

test("앱을 다시 설치하기 전 설치가 적은 신청 기록은 기한이 지나도 시트를 띄우지 않고 조용히 지운다", async ({
  page,
}) => {
  await signInNewAccount(page);
  await openAccountDeletion(page);
  await requestDeletion(page);
  // 키체인에 남은 앞 설치의 기록을 흉내 내어 설치 표지만 바꾼다.
  await page.evaluate((key) => {
    const record = JSON.parse(localStorage.getItem(key) ?? "{}") as { installMarker: number };
    record.installMarker += 1;
    localStorage.setItem(key, JSON.stringify(record));
  }, RECORD_KEY);

  await reopenAfterDue(page);
  await expect(page.getByRole("tab", { name: "홈" })).toBeVisible();
  await expect.poll(() => stored(page, RECORD_KEY)).toBeNull();
  await expect(doneSheet(page)).toHaveCount(0);
});
