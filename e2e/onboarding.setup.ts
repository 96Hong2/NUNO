import { expect, test as setup } from "@playwright/test";
import { ONBOARDED_STATE } from "./storage-state";
import { passSignup } from "./signup";

// 온보딩을 마친 기기 저장소(OPFS)를 한 번 만들어 둔다. 기존 시험은 이 상태로 열려 온보딩 화면을 거치지 않는다.
// 앱이 OPFS 파일을 쥔 채로는 읽지 못하므로, 앱을 닫고 빈 페이지에서 담는다.
// 간편 가입이 받은 세션 토큰과 시험 계정 subject 는 지우고 담는다. 다른 시험은 로그인하지 않은 기기에서 시작하고,
// 다시 가입하면 시험마다 새 서버 계정을 만들어 이 단계의 계정을 나눠 쓰지 않는다.
// 같은 까닭으로 사용 이벤트 올리기를 막아, 이 단계에서 적힌 이벤트는 올리지 않은 줄로 남긴다.
setup("온보딩을 마친 기기 저장소를 만든다", async ({ page, context }) => {
  await page.route("**/v1/events", (route) => route.abort("connectionrefused"));
  await page.goto("/");
  await passSignup(page);
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByRole("button", { name: "건너뛰기" }).click();
  await expect(page.getByRole("tab", { name: "홈" })).toBeVisible();
  const tour = page.getByRole("dialog", { name: "처음 둘러보기" });
  await tour.getByRole("button", { name: "건너뛰기" }).click();
  await expect(tour).toHaveCount(0);
  await page.evaluate(() => {
    localStorage.removeItem("nuno.session-token");
    localStorage.removeItem("nuno.social-dev-subject");
  });
  await page.goto("about:blank");
  await context.storageState({ path: ONBOARDED_STATE, opfs: true });
});
