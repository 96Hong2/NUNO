import { expect, test, type Page } from "@playwright/test";
import { API_URL, lookbookWith, saveLooks, signInWithGold } from "./server-looks";

// 대표 룩 목록만 읽지 못했을 때. 기대값은 docs/plans/plan_UX54.md 의 DoD 문장이다.
test.use({ viewport: { width: 390, height: 844 } });

const COAT = { key: "w21", name: "그레이 더블 울 하프코트", category: "outer" };
const KNIT = { key: "w05", name: "아이보리 니트", category: "top" };

async function send<T>(page: Page, token: string, method: "GET" | "PUT", path: string, data?: object) {
  const response = await page.request.fetch(`${API_URL}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
    ...(data ? { data } : {}),
  });
  expect(response.ok(), `${method} ${path} ${response.status()}`).toBe(true);
  return (await response.json()) as T;
}

const featuredIds = async (page: Page, token: string) =>
  (await send<{ looks: { resultId: string }[] }>(page, token, "GET", "/v1/featured-looks")).looks.map(
    (look) => look.resultId,
  );

/** 공개 룩북에 룩 둘이 있고 코트 하나가 대표 룩이다. 룩북 ID 와 코트, 니트의 결과 ID 를 준다 */
async function oneFeatured(page: Page) {
  const token = await signInWithGold(page, 8);
  const saved = await saveLooks(page, token, [COAT, KNIT]);
  const bookId = await lookbookWith(page, token, "겨울 출근", saved);
  await send(page, token, "PUT", `/v1/lookbooks/${bookId}/visibility`, { visibility: "public" });
  const { looks } = await send<{ looks: { lookId: string; resultId: string }[] }>(
    page,
    token,
    "GET",
    "/v1/looks?lookbook=all",
  );
  const resultOf = (lookId: string | undefined) =>
    looks.find((look) => look.lookId === lookId)?.resultId ?? "";
  const [coat, knit] = [resultOf(saved[0]), resultOf(saved[1])];
  await send(page, token, "PUT", "/v1/featured-looks", { resultIds: [coat] });
  expect(await featuredIds(page, token)).toEqual([coat]);
  return { token, bookId, coat, knit };
}

test("F1, F2: 대표 룩을 읽지 못한 채 「대표 룩에 추가」 를 눌러도 앞서 고른 대표 룩이 지워지지 않는다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { token, bookId, coat, knit } = await oneFeatured(page);
  let cut = true;
  await page.route("**/v1/featured-looks", async (route) => {
    if (cut && route.request().method() === "GET") await route.abort("internetdisconnected");
    else await route.continue();
  });
  await page.goto(`/lookbook/${bookId}`);
  await expect(page.getByRole("button", { name: "아이보리 니트, 입은 옷 보기", exact: true })).toBeVisible();
  const add = page.getByRole("button", { name: "대표 룩에 추가", exact: true });

  // 여전히 읽지 못하면 저장하지 않고 알린다
  await add.click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(await featuredIds(page, token)).toEqual([coat]);
  await expect(page.getByRole("alert")).toContainText("저장하지 못했어요");

  // 다시 이어지면 앞서 고른 것 뒤에 붙는다
  cut = false;
  await add.click();
  await expect(page.getByRole("button", { name: "대표 룩이에요", exact: true })).toBeVisible();
  expect(await featuredIds(page, token)).toEqual([coat, knit]);
});

test("F3: 대표 룩을 읽지 못한 「룩북」 칸은 대표 룩이 없다고 하지 않고, 「다시 시도」 를 누르면 보인다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await oneFeatured(page);
  await page.route("**/v1/featured-looks", (route) => route.abort("internetdisconnected"));
  await page.goto("/fitting/lookbook");
  await expect(page.getByText("대표 룩을 불러오지 못했어요", { exact: true })).toBeVisible();
  await expect(page.getByText("아직 대표 룩이 없어요", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^겨울 출근 룩북 보기/ })).toBeVisible();
  await page.unroute("**/v1/featured-looks");
  await page.getByRole("button", { name: "다시 시도", exact: true }).click();
  await expect(page.getByTestId("featured-stage").getByText("대표 룩 1 / 3")).toBeVisible();
});
