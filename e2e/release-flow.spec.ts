import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { API_URL } from "./server-looks";

// 출시 전 웹 전체 흐름. 기대값은 로드맵 T9 DoD D18 의 웹 몫과 plan_T9 「화면 테스트 시나리오」 D18 이다.
// 빈 기기 저장소의 새 브라우저에서 생년월일부터 「공유 중지」 까지 한 번에 잇는다. 「이대로 입히기」 는 가짜 성공 한 번이다.
// 가짜 거절의 「만들지 못했어요」 는 generate.spec.ts D10, 골드 환급은 같은 파일 D11 이 본다.
test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/T9";
const KNIT = "스트라이프 니트";
const BIRTH_DATE = "2001-07-21";
const BROWSER_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

let step = 0;
/** 단계마다 390x844 스크린숏. 이름 앞에 단계 번호를 붙인다 */
async function shot(page: Page, name: string) {
  step += 1;
  await page.screenshot({
    path: `${EVIDENCE}/l-flow-${String(step).padStart(2, "0")}-${name}.png`,
  });
}

function sql(query: string): string {
  return execFileSync(
    "docker",
    [
      "compose",
      "exec",
      "-T",
      "postgres",
      "psql",
      "-U",
      "postgres",
      "-d",
      "nuno_e2e",
      "-t",
      "-A",
      "-c",
      query,
    ],
    { encoding: "utf8" },
  ).trim();
}

/** 콘솔 오류와 페이지 오류를 모은다. 시험 끝에 0개여야 한다 */
function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}

test("D18 웹 몫: 빈 기기에서 생년월일, 트윈 고르기, 옷 추가, 코디, 가입, 「이대로 입히기」 가짜 성공, 룩북 저장, 「공유 링크 만들기」, 다른 브라우저로 받는 화면, 「공유 중지」 까지 한 번에 이어진다", async ({
  page,
  context,
  browser,
}) => {
  test.setTimeout(300_000);
  step = 0;
  const errors = collectErrors(page);

  // 1. 생년월일
  await page.goto("/");
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: new URL(page.url()).origin,
  });
  await expect(page.getByRole("heading", { name: "생년월일을 알려 주세요" })).toBeVisible();
  await page.getByLabel("생년월일").fill(BIRTH_DATE);
  await expect(page.getByLabel("생년월일")).toHaveValue(BIRTH_DATE);
  await shot(page, "birth-date");
  await page.getByRole("button", { name: "다음" }).click();

  // 2. 트윈 고르기
  await page.getByRole("radio", { name: "하린" }).click();
  await expect(page.getByRole("radio", { name: "하린" })).toBeChecked();
  await shot(page, "twin-pick");
  await page.getByRole("button", { name: "하린으로 시작" }).click();
  await expect(page.getByRole("heading", { name: "좋아하는 스타일을 골라 주세요" })).toBeVisible();
  await page.getByRole("button", { name: "건너뛰기" }).click();
  const tour = page.getByRole("dialog", { name: "처음 둘러보기" });
  await tour.getByRole("button", { name: "다음" }).click();
  await tour.getByRole("button", { name: "다음" }).click();
  await tour.getByRole("button", { name: "시작하기" }).click();
  await expect(tour).toHaveCount(0);
  await expect(page.getByRole("img", { name: "하린 기본 코디" }).first()).toBeVisible();
  await shot(page, "home");

  // 3. 옷 추가: 앨범 사진으로 내 옷 한 벌
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "옷장" }).click();
  await page.getByRole("button", { name: "옷 추가", exact: true }).first().click();
  const chooser = page.waitForEvent("filechooser");
  await page
    .getByRole("dialog", { name: "옷을 어떻게 추가할까요?" })
    .getByRole("button", { name: "앨범에서 고르기" })
    .click();
  await (await chooser).setFiles("e2e/fixtures/garments/knit-stripe.jpg");
  await expect(page.getByRole("heading", { name: "배경을 지웠어요" })).toBeVisible();
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByRole("textbox", { name: "이름" }).fill(KNIT);
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByRole("button", { name: "내 옷에 추가", exact: true }).click();
  await expect(page.getByRole("heading", { name: "내 옷에 추가했어요" })).toBeVisible();
  await shot(page, "garment-added");

  // 4. 코디: 넣은 옷을 무대에 입힌다
  await page.getByRole("button", { name: "이 옷으로 코디하기" }).click();
  await expect(page.getByRole("button", { name: `무대의 ${KNIT}` })).toBeVisible();
  await shot(page, "coordi");

  // 5. 가입과 동의
  await page.getByRole("button", { name: "이대로 입히기" }).click();
  const join = page.getByRole("dialog", { name: "완성 룩을 만들려면 가입이 필요해요" });
  await expect(join).toBeVisible();
  await shot(page, "join-sheet");
  await join.getByRole("button", { name: "시험 계정으로 계속하기" }).click();
  await expect(
    page.getByRole("heading", { name: "완성 룩을 만들기 전에 확인해 주세요" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "모두 동의하기" }).click();
  await shot(page, "consent");
  await page.getByRole("button", { name: "동의하고 만들기" }).click();

  // 6. 「이대로 입히기」 가짜 성공 한 번
  const make = page.getByRole("dialog", { name: "완성 룩 만들기" });
  await expect(make).toBeVisible();
  await make.getByRole("button", { name: "무료로 만들기" }).click();
  await expect(page.getByText("AI로 만든 이미지", { exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByRole("img", { name: "완성 룩 사진" }).first()).toBeVisible();
  await shot(page, "result");
  const subject = await page.evaluate(() => localStorage.getItem("nuno.dev-subject") ?? "");
  const userId = sql(
    `SELECT user_id FROM auth_identities WHERE provider = 'dev' AND subject = '${subject}'`,
  );
  expect(
    sql(`SELECT status || ' ' || payment_kind FROM generation_jobs WHERE user_id = '${userId}'`),
  ).toBe("succeeded trial");

  // 7. 룩북 저장
  await page.getByRole("button", { name: "룩북에 저장", exact: true }).click();
  await expect(page.getByRole("button", { name: "룩북에 저장했어요" })).toBeVisible();
  await shot(page, "saved");
  expect(sql(`SELECT count(*) FROM looks WHERE user_id = '${userId}'`)).not.toBe("0");

  // 8. 「공유 링크 만들기」: 처음이라 안내를 먼저 보고, 7일 링크를 만들어 복사한다
  await page.getByRole("button", { name: "공유하기", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: /링크를 만들기 전에\s*꼭 알아 두세요/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "알겠어요" }).click();
  await expect(page.getByRole("heading", { name: "공유 링크 만들기", level: 1 })).toBeVisible();
  const expiry = page.getByRole("radiogroup", { name: "링크 만료일" });
  await expect(expiry.getByRole("radio", { name: "7일" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "링크 만들기", exact: true }).click();
  await page
    .getByRole("dialog", { name: "링크를 만들까요?" })
    .getByRole("button", { name: "만들고 복사하기" })
    .click();
  await expect(
    page.getByRole("alert").filter({ hasText: "링크를 복사했어요. 7일 뒤 만료돼요" }),
  ).toBeVisible();
  await shot(page, "link-copied");
  const url = await page.evaluate<string>("navigator.clipboard.readText()");
  expect(url).toMatch(new RegExp(`^${API_URL}/l/[A-Za-z0-9_-]+$`));
  const token = url.split("/l/")[1] ?? "";
  expect(sql(`SELECT count(*) FROM share_links WHERE user_id = '${userId}'`)).toBe("1");

  // 9. 다른 브라우저(로그인 없음)로 받는 화면을 연다
  const other = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: BROWSER_UA,
  });
  try {
    const guest = await other.newPage();
    const opened = await guest.goto(url);
    expect(opened?.status()).toBe(200);
    await expect(guest.getByText(/링크가 만료돼요/)).toBeVisible();
    await expect(guest.getByText(KNIT)).toBeVisible();
    await expect(guest.getByRole("link", { name: "이 콘텐츠 신고하기" })).toBeVisible();
    const image = guest.locator(`img[src$="/l/${token}/image.jpg"]`);
    await expect(image).toBeVisible();
    expect(
      await image.evaluate((element) => (element as { naturalWidth: number }).naturalWidth),
    ).toBeGreaterThan(0);
    await guest.screenshot({
      path: `${EVIDENCE}/l-flow-${String(++step).padStart(2, "0")}-guest-open.png`,
    });
    expect(sql(`SELECT open_count FROM share_links WHERE token = '${token}'`)).toBe("1");

    // 10. 「설정」 의 「내 공유 링크」 에서 「공유 중지」
    await page.goto("/");
    await page.getByRole("tab", { name: "마이" }).click();
    await page.getByRole("button", { name: "설정" }).click();
    await page.getByRole("button", { name: "내 공유 링크" }).click();
    const card = page.getByRole("list", { name: "내 공유 링크" }).getByRole("listitem").first();
    await expect(card.getByText("조회 1회", { exact: true })).toBeVisible();
    await shot(page, "share-links");
    await card.getByRole("button", { name: "공유 중지" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "공유를 중지했어요" })).toBeVisible();
    await expect(card.getByText("공유 종료", { exact: true })).toBeVisible();
    await shot(page, "share-stopped");

    // 11. 다른 브라우저에서 같은 주소를 다시 열면 닫혀 있다
    const reopened = await guest.goto(url);
    expect(reopened?.status()).toBe(404);
    await expect(guest.getByRole("heading", { name: "이 링크는 볼 수 없어요" })).toBeVisible();
    expect((await other.request.get(`${url}/image.jpg`)).status()).toBe(404);
    await guest.screenshot({
      path: `${EVIDENCE}/l-flow-${String(++step).padStart(2, "0")}-guest-closed.png`,
    });
  } finally {
    await other.close();
  }
  expect(sql(`SELECT revoke_reason FROM share_links WHERE token = '${token}'`)).toBe("owner");
  expect(errors).toEqual([]);
});
