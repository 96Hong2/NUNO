import { expect, test, type Page } from "@playwright/test";
import { serverAccount, socialSubject, takeNickname } from "./social-accounts";
import { sql } from "./e2e-db";
import { API_URL } from "./server-looks";
import { uniqueNickname } from "./signup";

// 기대값은 docs/plans/plan_T14.md 의 D5, D6, D7 과 그 「화면 테스트 시나리오」 에서 가져온다.
test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 402, height: 874 } });

const EVIDENCE = "docs/plans/evidence/T14";
const TAKEN = "이미 사용 중인 닉네임이에요";
const AVAILABLE = "사용할 수 있는 닉네임이에요";

const toast = (page: Page) => page.getByRole("alert");

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().includes("Failed to load resource")) {
      errors.push(message.text());
    }
  });
  return errors;
}

async function checkNickname(page: Page, value: string) {
  await page.getByLabel("닉네임").fill(value);
  await page.getByRole("button", { name: "중복 확인" }).click();
}

/** 닉네임 「다음」 뒤 생년월일, 스타일 단계를 건너뛰고 처음 둘러보기를 닫아 홈까지 간다 */
async function finishOnboarding(page: Page) {
  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByRole("heading", { name: "생년월일을 알려 주세요" })).toBeVisible();
  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByText("3 / 6", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "건너뛰기" }).click();
  await page
    .getByRole("dialog", { name: "처음 둘러보기" })
    .getByRole("button", { name: "건너뛰기" })
    .click();
  await expect(page.getByRole("tab", { name: "홈" })).toBeVisible();
}

/** 간편 가입 버튼부터 닉네임 저장, 마이 프로필 이름 확인까지. 서버 사용자 ID 를 돌려준다 */
async function signUpWith(
  page: Page,
  provider: "kakao" | "google",
  takenName: string,
  nickname: string,
  shot: string,
): Promise<string> {
  const label = provider === "kakao" ? "카카오로 시작하기" : "Google로 시작하기";
  await page.goto("/");
  await page.getByRole("button", { name: label }).click();
  await expect(page.getByRole("heading", { name: "앱에서 쓸 닉네임을 정해 주세요" })).toBeVisible();

  // 버튼을 누르면 서버 계정이 생기고 세션 토큰을 받아 로그인 상태다.
  const subject = await socialSubject(page);
  expect(await page.evaluate(() => localStorage.getItem("nuno.session-token"))).not.toBeNull();
  const account = serverAccount(provider, subject);
  expect(account).not.toBeNull();

  // 다른 계정이 쓰는 닉네임은 대소문자와 앞뒤 공백이 달라도 쓸 수 없다.
  await checkNickname(page, `  ${takenName.toUpperCase()} `);
  await expect(page.getByText(TAKEN, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "다음" })).toHaveAttribute("aria-disabled", "true");
  await page.screenshot({ path: `${EVIDENCE}/${shot}-taken.png` });

  await checkNickname(page, nickname);
  await expect(page.getByText(AVAILABLE, { exact: true })).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/${shot}-available.png` });
  await finishOnboarding(page);

  await page.getByRole("tab", { name: "마이" }).click();
  await expect(page.getByText(nickname, { exact: true })).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/${shot}-my.png` });
  expect(serverAccount(provider, subject)).toEqual({ userId: account?.userId, nickname });
  return account?.userId ?? "";
}

test("D5: 「카카오로 시작하기」 로 서버 계정이 생기고, 닉네임 중복 확인과 저장이 서버 닉네임으로 된다", async ({
  page,
}) => {
  const errors = collectErrors(page);
  const takenName = await takeNickname(page, uniqueNickname("Taken"));
  await signUpWith(page, "kakao", takenName, uniqueNickname(), "d5");
  expect(errors).toEqual([]);
});

test("D6: 「Google로 시작하기」 도 같고, 「앱 초기화」 뒤 다시 가입하면 같은 서버 사용자로 서버 닉네임이 채워지며, 「프로필 편집」 은 다른 계정 닉네임을 저장하지 않는다", async ({
  page,
}) => {
  const errors = collectErrors(page);
  const takenName = await takeNickname(page, uniqueNickname("Taken"));
  const nickname = uniqueNickname();
  const userId = await signUpWith(page, "google", takenName, nickname, "d6");
  const subject = await socialSubject(page);

  // 설정 「앱 초기화」 는 로그인과 기기 저장소를 지우지만 간편 가입 시험 subject 는 남긴다.
  await page.goto("/settings");
  const row = page.getByRole("button", { name: "앱 초기화" });
  await row.scrollIntoViewIfNeeded();
  await row.click();
  await page.getByRole("button", { name: "초기화", exact: true }).click();
  const google = page.getByRole("button", { name: "Google로 시작하기" });
  await expect(google).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("nuno.session-token"))).toBeNull();
  expect(await socialSubject(page)).toBe(subject);

  await google.click();
  await expect(page.getByLabel("닉네임")).toHaveValue(nickname);
  await page.screenshot({ path: `${EVIDENCE}/d6-prefilled.png` });
  expect(serverAccount("google", subject)?.userId).toBe(userId);
  // 자기 닉네임은 쓸 수 있다고 답한다.
  await page.getByRole("button", { name: "중복 확인" }).click();
  await expect(page.getByText(AVAILABLE, { exact: true })).toBeVisible();
  await finishOnboarding(page);

  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "프로필 편집" }).click();
  const sheet = page.getByRole("dialog", { name: "프로필 편집" });
  await sheet.getByRole("textbox", { name: "이름" }).fill(takenName);
  await sheet.getByRole("button", { name: "저장" }).click();
  await expect(toast(page)).toHaveText(TAKEN);
  await expect(sheet).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/d6-profile-edit-taken.png` });
  expect(serverAccount("google", subject)?.nickname).toBe(nickname);

  // 앱을 다시 열어도 마이 프로필 이름은 그대로다.
  await page.goto("/");
  await page.getByRole("tab", { name: "마이" }).click();
  await expect(page.getByText(nickname, { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test("「프로필 편집」 은 소개가 40자를 넘으면 서버 닉네임을 바꾸지 않고, 서버 닉네임이 마이 이름과 다르면 소개만 고쳐도 맞춘다", async ({
  page,
}) => {
  const errors = collectErrors(page);
  const takenName = await takeNickname(page, uniqueNickname("Taken"));
  const nickname = uniqueNickname();
  await signUpWith(page, "kakao", takenName, nickname, "profile-edit-sync");
  const subject = await socialSubject(page);
  const userId = serverAccount("kakao", subject)?.userId ?? "";

  // 이름을 바꾸고 소개를 41자 적어 「저장」 하면 소개 알림만 뜨고 서버 닉네임은 그대로다.
  await page.getByRole("button", { name: "프로필 편집" }).click();
  const sheet = page.getByRole("dialog", { name: "프로필 편집" });
  await sheet.getByRole("textbox", { name: "이름" }).fill(uniqueNickname("새이름"));
  await sheet.getByRole("textbox", { name: "소개" }).fill("가".repeat(41));
  await sheet.getByRole("button", { name: "저장" }).click();
  await expect(toast(page)).toHaveText("소개는 40자까지 쓸 수 있어요");
  expect(serverAccount("kakao", subject)?.nickname).toBe(nickname);

  // 다른 계정으로 로그인한 것처럼 서버 닉네임을 비운 뒤, 이름은 두고 소개만 고쳐 「저장」 한다.
  sql(`UPDATE users SET nickname = NULL WHERE id = '${userId}'`);
  await sheet.getByRole("textbox", { name: "이름" }).fill(nickname);
  await sheet.getByRole("textbox", { name: "소개" }).fill("출근룩 기록해요");
  await sheet.getByRole("button", { name: "저장" }).click();
  await expect(toast(page)).toHaveText("프로필을 저장했어요");
  expect(serverAccount("kakao", subject)?.nickname).toBe(nickname);
  expect(errors).toEqual([]);
});

test("D7: 서버에 닿지 못하면 간편 가입 버튼을 눌러도 알림만 보이고 간편 가입 화면에 머문다", async ({
  page,
}) => {
  await page.route(`${API_URL}/**`, (route) => route.abort("connectionrefused"));
  await page.goto("/");
  const kakao = page.getByRole("button", { name: "카카오로 시작하기" });
  await kakao.click();
  await expect(toast(page)).toHaveText("서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요");
  await page.screenshot({ path: `${EVIDENCE}/d7-unreachable.png` });
  await expect(kakao).toBeVisible();
  await expect(page.getByRole("heading", { name: "앱에서 쓸 닉네임을 정해 주세요" })).toHaveCount(
    0,
  );
  expect(await page.evaluate(() => localStorage.getItem("nuno.session-token"))).toBeNull();
});
