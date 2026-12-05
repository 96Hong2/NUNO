import { expect, test, type Locator } from "@playwright/test";
import { takeNickname } from "./social-accounts";
import { uniqueNickname } from "./signup";

// 기대값은 docs/plans/plan_UX3.md 의 Y26~Y28 과 시안 v3 frame.css(좌우 16, 제목 22/700, 버튼 50, 모서리 12)에서 가져온다.
test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 402, height: 874 } });

const EVIDENCE = "docs/plans/evidence/UX3/E";

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (!found) throw new Error("화면에 그려지지 않았다");
  return found;
}

test("Y26, Y27: 새 기기는 간편 가입, 닉네임 중복 확인을 거쳐 생년월일로 가고, 닉네임은 마이 프로필 이름이 된다", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  // 다른 서버 계정이 먼저 가져간 닉네임과 이 시험이 쓸 새 닉네임.
  const takenName = await takeNickname(page);
  const nickname = uniqueNickname();

  await page.goto("/");
  const kakao = page.getByRole("button", { name: "카카오로 시작하기" });
  const google = page.getByRole("button", { name: "Google로 시작하기" });
  await expect(kakao).toBeVisible();
  await expect(google).toBeVisible();
  await expect(kakao).toHaveCSS("background-color", "rgb(254, 229, 0)");
  await expect(google).toHaveCSS("background-color", "rgb(255, 255, 255)");
  // 가입 버튼 묶음은 높이 52, 간격 12, 좌우 16 이고 아래에 약관 동의 글 한 줄이 있다.
  const kakaoBox = await box(kakao);
  const googleBox = await box(google);
  for (const found of [kakaoBox, googleBox]) {
    expect(Math.round(found.height)).toBe(52);
    expect(Math.round(found.x)).toBe(16);
  }
  expect(Math.round(googleBox.y - (kakaoBox.y + kakaoBox.height))).toBe(12);
  await expect(
    page.getByText("시작하면 이용약관과 개인정보 처리방침에 동의하게 돼요"),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "내 옷을 트윈에게 입혀 보세요" })).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/e2e-y26-signup.png` });

  // Google 로 들어갔다가 「‹」 로 돌아오면 다시 간편 가입 화면이다.
  await google.click();
  await expect(page.getByRole("heading", { name: "앱에서 쓸 닉네임을 정해 주세요" })).toBeVisible();
  await page.getByRole("button", { name: "이전 단계" }).click();
  await expect(kakao).toBeVisible();

  await kakao.click();
  const field = page.getByLabel("닉네임");
  const check = page.getByRole("button", { name: "중복 확인" });
  const next = page.getByRole("button", { name: "다음" });
  await expect(page.getByText("1 / 6", { exact: true })).toBeVisible();
  await expect(next).toHaveAttribute("aria-disabled", "true");

  await field.fill(takenName);
  await check.click();
  const taken = page.getByText("이미 사용 중인 닉네임이에요", { exact: true });
  await expect(taken).toHaveCSS("color", "rgb(196, 49, 75)");
  await expect(next).toHaveAttribute("aria-disabled", "true");
  await page.screenshot({ path: `${EVIDENCE}/e2e-y27-taken.png` });

  // 이름 규칙(1~20자)을 넘으면 확인하지 않고 빨간 글자로 알린다.
  await field.fill("가".repeat(21));
  await check.click();
  await expect(page.getByText("닉네임은 1~20자로 입력해 주세요", { exact: true })).toBeVisible();

  await field.fill(nickname);
  await check.click();
  const available = page.getByText("사용할 수 있는 닉네임이에요", { exact: true });
  await expect(available).toHaveCSS("color", "rgb(30, 123, 79)");
  await expect(next).not.toHaveAttribute("aria-disabled", "true");
  await page.screenshot({ path: `${EVIDENCE}/e2e-y27-available.png` });

  // 칸을 고치면 다시 확인해야 「다음」 이 눌린다.
  await field.fill(`${nickname}3`);
  await expect(available).toHaveCount(0);
  await expect(next).toHaveAttribute("aria-disabled", "true");
  await field.fill(nickname);
  await check.click();
  await next.click();

  // Y28: 생년월일 화면은 2 / 6 이고 제목 22/700, 「다음」 은 높이 50, 좌우 16, 화면 아래 8 위에 있다.
  const title = page.getByRole("heading", { name: "생년월일을 알려 주세요" });
  await expect(title).toBeVisible();
  await expect(page.getByText("2 / 6", { exact: true })).toBeVisible();
  await expect(title).toHaveCSS("font-size", "22px");
  await expect(title).toHaveCSS("font-weight", "700");
  const button = await box(page.getByRole("button", { name: "다음" }));
  expect(Math.round(button.height)).toBe(50);
  expect(Math.round(button.x)).toBe(16);
  expect(Math.round(button.y + button.height)).toBe(874 - 8);
  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByText("3 / 6", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "건너뛰기" }).click();
  await page
    .getByRole("dialog", { name: "처음 둘러보기" })
    .getByRole("button", { name: "건너뛰기" })
    .click();

  await page.getByRole("tab", { name: "마이" }).click();
  await expect(page.getByText(nickname, { exact: true })).toBeVisible();
  // 다시 열어도 가입 화면은 뜨지 않는다.
  await page.reload();
  await expect(page.getByText(nickname, { exact: true })).toBeVisible();
  await expect(kakao).toHaveCount(0);
  expect(errors).toEqual([]);
});
