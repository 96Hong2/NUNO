import { expect, test } from "@playwright/test";
import { poster } from "./server-posts";

// 올해가 아닌 게시물 날짜에 연도가 붙는지. 기대값은 docs/plans/plan_UX45.md 의 DoD K1, K2 문장이다.
test.use({ viewport: { width: 390, height: 844 } });

test("K1, K2: 올해 올린 게시물은 월과 일만, 앞선 해에 올린 게시물은 연도까지 보인다", async ({
  page,
}) => {
  const { post } = await poster(page, "올린이");
  const postId = await post("날짜 볼 글");
  await page.goto(`/post/${postId}`);
  const detail = page.getByTestId("post-detail");
  await expect(detail.getByText(/^\d{1,2}월 \d{1,2}일$/)).toBeVisible();

  await page.route(`**/v1/posts/${postId}`, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { createdAt?: string; post?: { createdAt: string } };
    if (body.post) body.post.createdAt = "2025-12-31T14:59:59.000Z";
    else body.createdAt = "2025-12-31T14:59:59.000Z";
    await route.fulfill({ response, json: body });
  });
  await page.reload();
  await expect(detail.getByText("2025년 12월 31일", { exact: true })).toBeVisible();
});
