import { expect, test, type Page } from "@playwright/test";
import { pinReleaseScope } from "./release-scope";
import { poster, send } from "./server-posts";

// 마이 「내 게시물」 줄과 화면(plan_UX58 O1~O5), 한 문장 게시물 상세(plan_UX59 B1, B2).
test.use({ viewport: { width: 390, height: 844 } });

const live = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true }).and(page.locator(":not([inert] *)"));
const cells = (page: Page) => page.getByTestId("post-cell").and(page.locator(":not([inert] *)"));
const shot = (page: Page, plan: string, name: string) =>
  page.screenshot({ path: `docs/plans/evidence/${plan}/${name}.png` });

test("O1~O3: 마이 「내 게시물」 에서 내가 올린 것을 최근 순으로 보고, 상세에서 삭제하면 목록과 수에서 빠진다", async ({
  page,
}) => {
  const other = await poster(page, "mpo");
  await other.post("남의 게시물이에요. 여기에는 없어야 해요");
  const me = await poster(page, "mpm");
  await me.post("먼저 올린 코디. 전체 공개예요");
  await send(page, me.token, "POST", "/v1/posts", {
    lookId: me.lookId,
    body: "나만 보는 코디. 나중에 올렸어요",
    tags: [],
    sponsored: false,
    visibility: "only_me",
    clientRequestId: crypto.randomUUID(),
  });

  await page.goto("/my");
  await expect(live(page, "내 게시물 2개")).toBeVisible();
  // 메뉴 줄만 찍는다. 위쪽에는 시험 닉네임이 있다.
  await page.screenshot({
    path: "docs/plans/evidence/UX58/O1-my-row.png",
    clip: { x: 0, y: 300, width: 390, height: 300 },
  });
  await live(page, "내 게시물 2개").click();
  await expect(page.getByRole("heading", { name: "내 게시물" })).toBeVisible();
  await expect(cells(page)).toHaveCount(2);
  await expect(cells(page).nth(0)).toHaveAccessibleName("나만 보는 코디 게시물 보기");
  await expect(cells(page).nth(1)).toHaveAccessibleName("먼저 올린 코디 게시물 보기");
  await shot(page, "UX58", "O1-my-posts");

  await cells(page).nth(0).click();
  await expect(page.getByRole("heading", { name: "나만 보는 코디" })).toBeVisible();
  await live(page, "더 보기").click();
  await live(page, "게시물 삭제").click();
  await live(page, "삭제").click();
  await expect(cells(page)).toHaveCount(1);
  await expect(cells(page).first()).toHaveAccessibleName("먼저 올린 코디 게시물 보기");
  await live(page, "뒤로").click();
  await expect(live(page, "내 게시물 1개")).toBeVisible();
});

test("O4: 올린 게시물이 없으면 없다고 하고, 읽지 못하면 까닭과 「다시 불러오기」 를 보인다", async ({ page }) => {
  const me = await poster(page, "mpe");
  await page.goto("/my");
  await live(page, "내 게시물 0개").click();
  await expect(page.getByText("아직 올린 게시물이 없어요")).toBeVisible();
  await shot(page, "UX58", "O4-empty");

  await me.post("다시 읽으면 보이는 코디");
  await page.route("**/v1/me/posts*", (route) => route.abort());
  await page.goto("/my-posts");
  await expect(page.getByText("목록을 불러오지 못했어요")).toBeVisible();
  await expect(page.getByText("아직 올린 게시물이 없어요")).toHaveCount(0);
  await shot(page, "UX58", "O4-failed");
  await page.unrouteAll({ behavior: "wait" });
  await live(page, "다시 불러오기").click();
  await expect(cells(page)).toHaveCount(1);
});

test("O5: 1차 출시 범위에서는 마이에 줄이 없고, 주소로 열면 닫힘 글만 보인다", async ({ page }) => {
  await poster(page, "mpf");
  await pinReleaseScope(page, "first");
  await page.goto("/my");
  await expect(live(page, /^내 룩북/)).toBeVisible();
  await expect(live(page, /^내 공유 링크/)).toBeVisible();
  await expect(live(page, /^내 게시물/)).toHaveCount(0);
  await page.goto("/my-posts");
  await expect(page.getByText("지금은 내 게시물을 볼 수 없어요")).toBeVisible();
  await expect(cells(page)).toHaveCount(0);
});

test("B1, B2: 한 문장 게시물은 상세에 한 번만 보이고, 두 문장이면 제목과 본문이 모두 보인다", async ({ page }) => {
  const me = await poster(page, "mpb");
  const one = await me.post("크림 니트로 출근했어요.");
  const two = await me.post("주말 산책 코디. 바람이 불어서 코트를 걸쳤어요");
  await page.goto(`/post/${one}`);
  await expect(page.getByRole("heading", { name: "크림 니트로 출근했어요" })).toBeVisible();
  await expect(page.getByText(/크림 니트로 출근했어요/)).toHaveCount(1);
  await shot(page, "UX59", "B1-one-sentence");
  await page.goto(`/post/${two}`);
  await expect(page.getByRole("heading", { name: "주말 산책 코디" })).toBeVisible();
  await expect(page.getByText("주말 산책 코디. 바람이 불어서 코트를 걸쳤어요").first()).toBeVisible();
  await shot(page, "UX59", "B2-two-sentences");
});
