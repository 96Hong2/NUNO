import { expect, type Page } from "@playwright/test";

/**
 * 시험마다 다른 닉네임. 서버 닉네임은 계정끼리 겹칠 수 없어, 같은 e2e DB 를 쓰는 시험들이 서로의 닉네임을 피한다.
 * 앞에 「은홍2」 를 둬 프로필 이름 확인은 그 글자로 한다. 20자를 넘지 않는다.
 */
export function uniqueNickname(prefix = "은홍2"): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

/**
 * 새 기기 첫 화면 「간편 가입」 에서 「카카오로 시작하기」 를 누르고 닉네임을 확인해 생년월일 화면까지 온다.
 * 「카카오로 시작하기」 는 서버 시험 계정으로 로그인한다. 저장한 닉네임을 돌려준다.
 */
export async function passSignup(page: Page, nickname = uniqueNickname()): Promise<string> {
  await page.getByRole("button", { name: "카카오로 시작하기" }).click();
  await page.getByLabel("닉네임").fill(nickname);
  await page.getByRole("button", { name: "중복 확인" }).click();
  await expect(page.getByText("사용할 수 있는 닉네임이에요", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByRole("heading", { name: "생년월일을 알려 주세요" })).toBeVisible();
  return nickname;
}
