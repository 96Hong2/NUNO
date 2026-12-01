import { expect, test, type Page } from "@playwright/test";

// 책장 서버 룩북 표지 아래 「이름 바꾸기」. 기대값은 로드맵 T11 DoD(plan_T11 D3)와 와이어프레임 v31 화면 문구에서 가져온다.
// 새 시험 계정으로 로그인하고 서버에 빈 룩북 「겨울 여행」 하나를 만든 뒤 시작한다.

const API_URL = `http://localhost:${process.env.NUNO_E2E_API_PORT ?? 8877}`;
const TOKEN_KEY = "nuno.session-token";
const SUBJECT_KEY = "nuno.dev-subject";
const EVIDENCE = "docs/plans/evidence/T11";

const toast = (page: Page) => page.getByRole("alert");
const book = (page: Page, title: string) =>
  page.getByRole("button", { name: new RegExp(`^${title} 룩북 보기`) });
const renameSheet = (page: Page) => page.getByRole("dialog", { name: "룩북 이름 바꾸기" });
const shot = (page: Page, name: string) =>
  page.screenshot({ path: `${EVIDENCE}/${name}.jpg`, type: "jpeg", quality: 80 });

/** 새 시험 계정으로 로그인한 상태로 열고, 서버 룩북 하나를 만든다 */
async function signInWithBook(page: Page, title: string) {
  await page.goto("/");
  await expect(page.getByRole("tab", { name: "홈" })).toBeVisible();
  const subject = `e2e-rename-${crypto.randomUUID()}`;
  const login = await page.request.post(`${API_URL}/v1/dev/login`, { data: { subject } });
  expect(login.ok()).toBe(true);
  const { token } = (await login.json()) as { token: string };
  const made = await page.request.post(`${API_URL}/v1/lookbooks`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { title },
  });
  expect(made.status()).toBe(201);
  await page.evaluate(
    ([subjectKey, tokenKey, value, sessionToken]) => {
      localStorage.setItem(subjectKey, value);
      localStorage.setItem(tokenKey, sessionToken);
    },
    [SUBJECT_KEY, TOKEN_KEY, subject, token] as const,
  );
  await page.reload();
  await expect(page.getByRole("tab", { name: "홈" })).toBeVisible();
}

async function openShelf(page: Page) {
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "룩북" }).click();
  await expect(page.getByText("내 룩북 1권")).toBeVisible();
}

// 증거 그림을 와이어프레임과 같은 휴대폰 폭으로 남긴다.
test.use({ viewport: { width: 390, height: 844 } });

test("D3: 서버 룩북 표지 아래 「이름 바꾸기」 로 이름을 바꾸면 알림, 책장, 룩북 화면 이름이 바로 바뀐다", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signInWithBook(page, "겨울 여행");
  await openShelf(page);

  // 「모든 룩」 표지 아래는 「기본 룩북」 이고 「이름 바꾸기」 가 없다. 버튼은 서버 룩북 한 권에만 있다.
  await expect(page.getByRole("button", { name: "모든 룩 이름 바꾸기" })).toHaveCount(0);
  await expect(page.getByText("기본 룩북", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /이름 바꾸기$/ })).toHaveCount(1);
  const renameButton = page.getByRole("button", { name: "겨울 여행 이름 바꾸기" });
  await expect(renameButton).toHaveText("이름 바꾸기");
  await renameButton.scrollIntoViewIfNeeded();
  await shot(page, "D3-1-shelf-rename-button");

  // 시트는 지금 이름이 채워진 채 열린다. 입력 칸은 12자에서 더 들어가지 않는다.
  await renameButton.click();
  const name = renameSheet(page).getByLabel("룩북 이름");
  await expect(name).toHaveValue("겨울 여행");
  await expect(renameSheet(page)).toContainText("12자까지 적을 수 있어요");
  await name.fill("아주아주긴룩북이름열세글자");
  await expect(name).toHaveValue("아주아주긴룩북이름열세글");
  await shot(page, "D3-2-rename-sheet-12-chars");

  // 비우고 「바꾸기」 를 누르면 시트가 남고 알림만 뜬다.
  await name.fill("  ");
  await renameSheet(page).getByRole("button", { name: "바꾸기" }).click();
  await expect(toast(page)).toContainText("룩북 이름을 입력해 주세요");
  await expect(renameSheet(page)).toBeVisible();

  await name.fill("출근룩");
  await renameSheet(page).getByRole("button", { name: "바꾸기" }).click();
  await expect(toast(page)).toContainText("룩북 이름을 「출근룩」으로 바꿨어요");
  await expect(renameSheet(page)).toHaveCount(0);
  await expect(book(page, "출근룩")).toBeVisible();
  await expect(book(page, "겨울 여행")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "출근룩 이름 바꾸기" })).toBeVisible();
  await shot(page, "D3-3-renamed-toast-shelf");

  // 그 룩북 화면 머리글도 새 이름이다.
  await book(page, "출근룩").click();
  await expect(page.getByRole("heading", { name: "출근룩", exact: true, level: 1 })).toBeVisible();
  await shot(page, "D3-4-lookbook-screen-title");

  // 앱을 처음부터 다시 열어도 서버에 바뀐 이름이 남아 있다. 받침 없는 이름은 「로」 다.
  await page.goto("/");
  await expect(page.getByRole("tab", { name: "홈" })).toBeVisible();
  await openShelf(page);
  await page.getByRole("button", { name: "출근룩 이름 바꾸기" }).click();
  await expect(name).toHaveValue("출근룩");
  await name.fill("데이트");
  await renameSheet(page).getByRole("button", { name: "바꾸기" }).click();
  await expect(toast(page)).toContainText("룩북 이름을 「데이트」로 바꿨어요");
  await expect(book(page, "데이트")).toBeVisible();
});
