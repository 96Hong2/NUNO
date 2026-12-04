import { expect, test, type Page } from "@playwright/test";

// 룩북 책장 머리 줄과 카드. 기대값은 plan_UX3 Y12, Y13 과 개선 시안 v3 「03 룩북」 after_1_shelf 에서 가져온다.
// 책장 카드의 이름 바꾸기 진입점은 없앴다. 이름은 룩북 크게 보기에서 바꾼다.
// 새 시험 계정으로 로그인하고 서버에 빈 룩북 「겨울 여행」 하나를 만든 뒤 시작한다.

const API_URL = `http://localhost:${process.env.NUNO_E2E_API_PORT ?? 8877}`;
const TOKEN_KEY = "nuno.session-token";
const SUBJECT_KEY = "nuno.dev-subject";
const EVIDENCE = "docs/plans/evidence/UX3/C1";

const toast = (page: Page) => page.getByRole("alert");
const book = (page: Page, title: string) =>
  page.getByRole("button", { name: new RegExp(`^${title} 룩북 보기`) });
const shot = (page: Page, name: string) => page.screenshot({ path: `${EVIDENCE}/${name}.png` });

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
  await expect(page.getByRole("heading", { name: "룩북", exact: true, level: 2 })).toBeVisible();
}

// 증거 그림을 개선 시안과 같은 휴대폰 폭으로 남긴다.
test.use({ viewport: { width: 402, height: 874 } });

test("Y12, Y13: 책장 머리 줄은 「룩북」 과 돋보기, 카드는 표지와 이름과 룩 수이고 「새 룩북」 으로 만든 룩북이 바로 생긴다", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signInWithBook(page, "겨울 여행");
  await openShelf(page);

  // 「내 룩북 n권」, 「누르면 룩을 크게 봐요」, 「기본 룩북」, 카드의 이름 바꾸기 버튼이 없다.
  await expect(page.getByText(/내 룩북 \d+권/)).toHaveCount(0);
  await expect(page.getByText("누르면 룩을 크게 봐요")).toHaveCount(0);
  await expect(page.getByText("기본 룩북", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /이름 바꾸기/ })).toHaveCount(0);
  await expect(book(page, "모든 룩")).toContainText("룩 0개");
  await expect(book(page, "겨울 여행")).toContainText("겨울 여행");
  await expect(book(page, "겨울 여행")).toContainText("룩 0개");
  await expect(book(page, "겨울 여행")).toContainText("아직 룩이 없어요");

  // 두 카드는 같은 줄에 나란히 놓인다.
  const all = await book(page, "모든 룩").boundingBox();
  const winter = await book(page, "겨울 여행").boundingBox();
  expect(all && winter && Math.abs(all.y - winter.y)).toBeLessThan(1);
  expect(all && winter && winter.x - (all.x + all.width)).toBeGreaterThan(8);
  const newCard = page.getByRole("button", { name: "새 룩북", exact: true });
  await expect(newCard).toHaveText("새 룩북");
  await expect(page.getByText("이름을 정해 만들어요")).toHaveCount(0);
  await shot(page, "Y13-1-shelf");

  // 「새 룩북」 카드는 이름 시트를 열고, 만든 룩북은 책장에 바로 생긴다.
  await newCard.click();
  const sheet = page.getByRole("dialog", { name: "새 룩북 만들기" });
  await expect(sheet).toBeVisible();
  await shot(page, "Y12-1-new-sheet");
  await sheet.getByLabel("룩북 이름").fill("주말 데이트");
  await sheet.getByRole("button", { name: "만들기" }).click();
  await expect(toast(page)).toContainText("「주말 데이트」 룩북을 만들었어요");
  await expect(sheet).toHaveCount(0);
  await expect(book(page, "주말 데이트")).toContainText("룩 0개");
  await shot(page, "Y12-2-created-on-shelf");

  // 돋보기는 「검색」 화면을 연다.
  await page.getByRole("button", { name: "검색", exact: true }).click();
  await expect(page).toHaveURL(/\/search/);
});
