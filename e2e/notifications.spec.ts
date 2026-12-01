import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { API_URL, signInWithGold } from "./server-looks";

// 알림 목록, 종 버튼 점, 「설정」 의 약관과 사업자 정보, 가입 시트 약관 링크.
// 기대값은 로드맵 T8 DoD(plan_T8 D11, D12, D13, D28)와 plan_T8 설계 결정의 알림 문구, 「화면 문구」 표다.
// 작업은 앱과 같은 주소로 API 에서 접수하고, 가짜 공급사 모드로 성공과 실패를 정한다.
// 약관 주소와 사업자 값은 개발 빌드 시험 값(apps/mobile/src/adapters/legal-info.ts)이다.
test.use({ viewport: { width: 390, height: 844 } });

const TERMS_URL = "https://example.com/nuno/terms";
const PRIVACY_URL = "https://example.com/nuno/privacy";
const LOOK_READY = "완성 룩을 만들었어요. 눌러서 보기";
const GOLD_REFUND = "완성 룩을 만들지 못해 4골드를 환불했어요";
const TRIAL_REFUND = "완성 룩을 만들지 못해 무료 1장을 복구했어요";
const EMPTY = "새 알림이 오면 여기에 보여요";

const toast = (page: Page) => page.getByRole("alert");
const bell = (page: Page) => page.getByRole("button", { name: "알림", exact: true });
const bellDot = (page: Page) => page.getByTestId("bell-unread");
const rows = (page: Page) => page.getByLabel("알림 목록").getByRole("button");
const photo = (page: Page) => page.getByAltText("완성 룩 사진");
/** 결과 사진 주소에서 서명 값을 뺀 경로. 같은 결과 파일이면 같다 */
const photoPath = (src: string | null) => new URL(src ?? "", "http://x").pathname;
const heading = (page: Page, name: string) =>
  page.getByRole("heading", { name, exact: true, level: 1 });

async function api(page: Page, token: string, path: string, body?: object) {
  const response = await page.request.fetch(`${API_URL}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { Authorization: `Bearer ${token}` },
    data: body,
  });
  expect(response.ok(), `${path} ${response.status()}`).toBe(true);
  const text = await response.text();
  return text ? (JSON.parse(text) as unknown) : null;
}

/** 견본 옷 한 벌로 접수하고 작업이 그 상태로 끝날 때까지 기다린다 */
async function finishJob(
  page: Page,
  token: string,
  payWith: "trial" | "gold",
  status: "succeeded" | "failed",
): Promise<string> {
  await api(page, token, "/v1/dev/provider", {
    mode: status === "succeeded" ? "succeed" : "refuse",
  });
  const { currentVersion } = (await api(page, token, "/v1/consents/generation-transfer")) as {
    currentVersion: number;
  };
  const { jobId } = (await api(page, token, "/v1/generation-jobs", {
    requestId: `e2e-${crypto.randomUUID()}`,
    manifest: {
      twin: { preset: "harin", version: 1 },
      items: [
        {
          id: "s:w18",
          name: "아이보리 케이프 벨티드 코트",
          category: "outer",
          closet: null,
          imageHash: "",
        },
      ],
      promptVersion: 1,
    },
    consentVersion: currentVersion,
    payWith,
  })) as { jobId: string };
  await expect
    .poll(
      async () =>
        ((await api(page, token, `/v1/generation-jobs/${jobId}`)) as { status: string }).status,
      { timeout: 20_000 },
    )
    .toBe(status);
  return jobId;
}

async function openNotifications(page: Page) {
  await page.getByRole("tab", { name: "홈" }).click();
  await bell(page).click();
  await expect(heading(page, "알림")).toBeVisible();
}

/** 결과 화면에서 뒤로 가 「저장하지 않고 나갈까요?」 의 「나가기」 를 누른다 */
async function leaveResult(page: Page) {
  await page.getByRole("button", { name: "뒤로" }).click();
  await page
    .getByRole("dialog", { name: "저장하지 않고 나갈까요?" })
    .getByRole("button", { name: "나가기" })
    .click();
}

test("D11, D12, D28: 알림 목록에 완성 룩과 4골드 환불 알림이 최근 순으로 오고, 누르면 결과와 「내 골드」 가 열린다", async ({
  page,
}) => {
  const token = await signInWithGold(page, 20);
  const failed = await finishJob(page, token, "gold", "failed");
  const done = await finishJob(page, token, "gold", "succeeded");
  expect(failed).not.toBe(done);

  // 홈을 다시 열면 읽지 않은 알림이 있어 종 버튼에 점이 붙는다.
  await page.reload();
  await expect(bellDot(page)).toBeVisible();
  await openNotifications(page);
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).nth(0)).toContainText(LOOK_READY);
  await expect(rows(page).nth(1)).toContainText(GOLD_REFUND);
  await expect(rows(page).nth(0)).toContainText("방금");
  await expect(page.getByTestId("unread-dot")).toHaveCount(2);

  // 첫 알림: 완성 룩 결과. 「나가기」 로 떠난 뒤에도 알림 목록에서 같은 결과를 다시 연다(D28).
  await rows(page).nth(0).click();
  await expect(heading(page, "완성 룩")).toBeVisible();
  await expect(photo(page)).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(`/generate/${done}`);
  const firstPhoto = photoPath(await photo(page).getAttribute("src"));
  expect(firstPhoto).toContain(`/${done}-`);
  await leaveResult(page);
  await expect(heading(page, "알림")).toBeVisible();
  await expect(page.getByTestId("unread-dot")).toHaveCount(1);
  await expect(rows(page).nth(0)).not.toHaveAccessibleName(/읽지 않은 알림/);

  await rows(page).nth(0).click();
  await expect(photo(page)).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(`/generate/${done}`);
  expect(photoPath(await photo(page).getAttribute("src"))).toBe(firstPhoto);
  await leaveResult(page);
  await expect(heading(page, "알림")).toBeVisible();

  // 둘째 알림: 「내 골드」
  await rows(page).nth(1).click();
  const wallet = page.getByTestId("gold-screen");
  await expect(wallet.getByRole("heading", { name: "내 골드" })).toBeVisible();
  await expect(wallet.getByLabel("사용 내역").getByText("완성 룩 환불")).toBeVisible();
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(heading(page, "알림")).toBeVisible();
  await expect(page.getByTestId("unread-dot")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "모두 읽음" })).toBeDisabled();

  // 모두 읽었으면 종 버튼의 점이 없다.
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(bell(page)).toBeVisible();
  await expect(bellDot(page)).toHaveCount(0);
});

test("D12: 가입 전과 알림이 없는 계정의 알림 목록은 「새 알림이 오면 여기에 보여요」 이고, 가입 전에는 서버를 부르지 않는다", async ({
  page,
}) => {
  const listCalls: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/v1/notifications")) listCalls.push(request.url());
  });
  await page.goto("/");
  await expect(page.getByRole("tab", { name: "홈" })).toBeVisible();
  await expect(bellDot(page)).toHaveCount(0);
  await openNotifications(page);
  await expect(page.getByText(EMPTY)).toBeVisible();
  await expect(page.getByRole("button", { name: "모두 읽음" })).toHaveCount(0);
  expect(listCalls).toEqual([]);

  await signInWithGold(page, 4);
  await openNotifications(page);
  await expect(page.getByText(EMPTY)).toBeVisible();
  expect(listCalls.length).toBeGreaterThan(0);
});

test("무료 장 실패 알림은 실패 화면을 열고, 사진이 삭제된 완성 룩은 알림 띠만 띄운다. 「모두 읽음」 과 로그아웃 뒤 읽음 표시", async ({
  page,
}) => {
  const token = await signInWithGold(page, 4);
  await finishJob(page, token, "trial", "failed");
  const discarded = await finishJob(page, token, "gold", "succeeded");
  // 사진이 지워진 완성 룩은 30일 정리가 만드는 상태와 같게 관리자 SQL 로 적는다.
  execFileSync(
    "docker",
    [
      "compose", "exec", "-T", "postgres", "psql", "-U", "postgres", "-d", "nuno_e2e", "-c",
      `UPDATE generation_results SET storage_state = 'deleted', deleted_at = now() WHERE job_id = '${discarded}'`,
    ],
    { encoding: "utf8" },
  );

  await page.reload();
  await openNotifications(page);
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).nth(0)).toContainText(LOOK_READY);
  await expect(rows(page).nth(1)).toContainText(TRIAL_REFUND);

  await rows(page).nth(0).click();
  await expect(toast(page)).toHaveText("사진이 삭제된 완성 룩이에요");
  await expect(heading(page, "알림")).toBeVisible();

  await rows(page).nth(1).click();
  await expect(
    page.getByRole("heading", { name: "만들지 못했어요. 무료 1장을 복구했어요", level: 2 }),
  ).toBeVisible();
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(heading(page, "알림")).toBeVisible();
  await expect(page.getByTestId("unread-dot")).toHaveCount(0);

  // 로그아웃하면 기기의 읽음 표시가 지워져, 같은 계정으로 다시 들어오면 다시 읽지 않은 알림이다.
  await page.getByRole("button", { name: "뒤로" }).click();
  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "설정" }).click();
  await page.getByRole("button", { name: "로그아웃" }).click();
  await page
    .getByRole("dialog", { name: "로그아웃할까요?" })
    .getByRole("button", { name: "로그아웃" })
    .click();
  await expect(toast(page)).toContainText("로그아웃했어요");
  const subject = await page.evaluate(() => localStorage.getItem("nuno.dev-subject") ?? "");
  const login = await page.request.post(`${API_URL}/v1/dev/login`, { data: { subject } });
  expect(login.ok()).toBe(true);
  const { token: again } = (await login.json()) as { token: string };
  await page.evaluate((value) => localStorage.setItem("nuno.session-token", value), again);
  await page.goto("/");
  await expect(bellDot(page)).toBeVisible();
  await openNotifications(page);
  await expect(page.getByTestId("unread-dot")).toHaveCount(2);

  await page.getByRole("button", { name: "모두 읽음" }).click();
  await expect(page.getByTestId("unread-dot")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "모두 읽음" })).toBeDisabled();
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(bell(page)).toBeVisible();
  await expect(bellDot(page)).toHaveCount(0);
});

/** 바깥 주소 열기를 잡는다. 시험은 example.com 에 나가지 않는다 */
async function expectOpens(page: Page, click: () => Promise<void>, url: string) {
  const opened = page.context().waitForEvent("page");
  await click();
  const popup = await opened;
  await popup.waitForURL(url);
  await popup.close();
}

test("D13: 「설정」 에 「약관과 사업자 정보」 묶음과 「개인정보 처리방침」 줄이 있고, 가입 시트의 약관 글자는 링크다", async ({
  page,
}) => {
  await page
    .context()
    .route("https://example.com/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: "<title>시험 문서</title>" }),
    );
  await page.goto("/");
  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "설정" }).click();
  await expect(heading(page, "설정")).toBeVisible();

  // 가입 전: 「약관과 사업자 정보」 만 보인다.
  await expect(page.getByText("약관과 사업자 정보", { exact: true })).toBeVisible();
  await expect(page.getByText("개인정보와 안전", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "이용약관" })).toBeVisible();
  await expect(page.getByRole("button", { name: "운영자 연락처" })).toContainText(
    "help@example.com",
  );
  await page.getByRole("button", { name: "사업자 정보" }).click();
  const business = page.getByRole("dialog", { name: "사업자 정보" });
  for (const label of [
    "상호",
    "대표자",
    "주소",
    "연락처",
    "사업자등록번호",
    "통신판매업 신고번호",
  ]) {
    await expect(business.getByText(label, { exact: true })).toBeVisible();
  }
  await expect(business.getByText("NUNO 시험 상호")).toBeVisible();
  await business.getByRole("button", { name: "닫기" }).click();
  await expectOpens(page, () => page.getByRole("button", { name: "이용약관" }).click(), TERMS_URL);

  // 가입 시트의 「이용약관」, 「개인정보 처리방침」 글자는 같은 주소를 여는 링크다.
  await page.getByRole("button", { name: "뒤로" }).click();
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "코디" }).click();
  await page.getByRole("button", { name: "이대로 입히기" }).click();
  const join = page.getByRole("dialog", { name: "완성 룩을 만들려면 가입이 필요해요" });
  await expect(join.getByRole("link", { name: "이용약관" })).toBeVisible();
  await expectOpens(
    page,
    () => join.getByRole("link", { name: "개인정보 처리방침" }).click(),
    PRIVACY_URL,
  );
  await join.getByRole("button", { name: "닫기" }).click();
  await expect(join).toHaveCount(0);

  // 가입 뒤: 「개인정보와 안전」 맨 아래에 「개인정보 처리방침」, 맨 아래 묶음은 그대로다.
  await signInWithGold(page, 4);
  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "설정" }).click();
  await expect(page.getByText("개인정보와 안전", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "개인정보 처리방침" })).toBeVisible();
  await expect(page.getByText("약관과 사업자 정보", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "사업자 정보" })).toBeVisible();
  await expectOpens(
    page,
    () => page.getByRole("button", { name: "개인정보 처리방침" }).click(),
    PRIVACY_URL,
  );
});
