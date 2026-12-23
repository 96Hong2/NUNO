import { expect, test } from "@playwright/test";
import { makeResult, signInWithGold } from "./server-looks";

// 완성 룩 화면을 여는 동안과 읽지 못했을 때. 기대값은 docs/plans/plan_UX50.md 의 DoD J1~J3 문장이다.
test.use({ viewport: { width: 390, height: 844 } });

const COAT = { key: "w21", name: "그레이 더블 울 하프코트", category: "outer" };
const EVIDENCE = "docs/plans/evidence/UX50";

test("J1, J2, J3: 서버에 닿지 않으면 까닭과 다시 불러오기, 뒤로가 있고, 다시 이어지면 완성 룩이 보인다", async ({
  page,
}) => {
  const token = await signInWithGold(page, 10);
  const jobId = await makeResult(page, token, COAT);
  const jobs = "**/v1/generation-jobs/*";
  await page.route(jobs, () => undefined);
  await page.goto(`/generate/${jobId}`);
  const back = page.getByRole("button", { name: "뒤로", exact: true });
  await expect(page.getByRole("progressbar", { name: "완성 룩을 불러오는 중" })).toBeVisible();
  await expect(back).toBeVisible();

  await page.unroute(jobs);
  await page.route(jobs, (route) => route.abort("internetdisconnected"));
  await page.goto(`/generate/${jobId}`);
  await expect(page.getByText("완성 룩을 불러오지 못했어요")).toBeVisible();
  await expect(back).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/job-unreached.png` });

  await page.unroute(jobs);
  await page.getByRole("button", { name: "다시 불러오기" }).click();
  await expect(page.getByRole("img", { name: "완성 룩 사진" }).first()).toBeVisible();
});
