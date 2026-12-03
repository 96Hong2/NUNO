import { execFileSync } from "node:child_process";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { API_URL, keepResult, makeResult, saveLooks, signInWithGold } from "./server-looks";

// 「설정」 의 「내 공유 링크」, 「공유 중지」, 앱 안 받는 화면(/l/<토큰>)의 신고와 차단.
// 기대값은 로드맵 T9 DoD D2, D3(카드 몫), D6, D9 와 plan_T9 「화면 테스트 시나리오」, 설계 결정 19, 27, 28 이다.
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/T9";
const COAT = { key: "w21", name: "그레이 더블 울 하프코트", category: "outer" };
const BROWSER_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const BOT_UA = "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)";

const shot = (page: Page, name: string) => page.screenshot({ path: `${EVIDENCE}/${name}.png` });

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

/** 한국 날짜 「M월 D일」. 화면 글자와 따로 Intl 로 센다 */
function kstMonthDay(iso: string): string {
  const parts = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "numeric",
    day: "numeric",
  }).formatToParts(new Date(iso));
  const value = (type: string) => parts.find((part) => part.type === type)?.value;
  return `${value("month")}월 ${value("day")}일`;
}

async function post<T>(page: Page, token: string, path: string, body?: object) {
  const response = await page.request.post(`${API_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    data: body,
  });
  return { status: response.status(), body: (await response.json()) as T };
}

/** 링크를 API 로 만든다(앱 「만들고 복사하기」 와 같은 주소) */
async function createLink(page: Page, token: string, lookId: string, days = 7) {
  const { status, body } = await post<{ linkId: string; url: string; expiresAt: string }>(
    page,
    token,
    "/v1/share-links",
    { lookId, expiresInDays: days, clientRequestId: crypto.randomUUID() },
  );
  expect(status).toBe(201);
  return { ...body, token: body.url.split("/l/")[1] ?? "" };
}

/** 화면을 거치지 않고 다른 시험 계정을 만든다. 기기 저장소에는 적지 않는다 */
async function otherAccount(page: Page): Promise<string> {
  const login = await page.request.post(`${API_URL}/v1/dev/login`, {
    data: { subject: `e2e-${crypto.randomUUID()}` },
  });
  expect(login.ok()).toBe(true);
  const { token } = (await login.json()) as { token: string };
  const consent = await page.request.get(`${API_URL}/v1/consents/generation-transfer`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const { currentVersion } = (await consent.json()) as { currentVersion: number };
  expect(
    (
      await post(page, token, "/v1/consents", {
        kind: "generation_transfer",
        textVersion: currentVersion,
      })
    ).status,
  ).toBeLessThan(300);
  expect((await post(page, token, "/v1/dev/gold", { amount: 4 })).status).toBeLessThan(300);
  return token;
}

/** 로그인 없는 새 브라우저로 링크 주소(API 받는 화면)를 연다 */
async function openAsGuest(browser: Browser, url: string, name?: string) {
  const anon = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: BROWSER_UA,
  });
  try {
    const guest = await anon.newPage();
    const response = await guest.goto(url);
    const heading = (await guest.getByRole("heading").first().textContent())?.trim() ?? "";
    if (name) await guest.screenshot({ path: `${EVIDENCE}/${name}.png` });
    return { status: response?.status() ?? 0, heading };
  } finally {
    await anon.close();
  }
}

async function openShareLinks(page: Page) {
  await page.goto("/");
  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "설정" }).click();
  await page.getByRole("button", { name: "내 공유 링크" }).click();
  await expect(page.getByRole("heading", { name: "내 공유 링크", level: 1 })).toBeVisible();
}

const cards = (page: Page) =>
  page.getByRole("list", { name: "내 공유 링크" }).getByRole("listitem");

test("D2, D3: 「1일」 로 만든 링크는 연타해도 1개이고 「내 공유 링크」 카드에 만든 날, 만료일과 함께 보이며, 다른 브라우저로 받는 화면을 한 번 열면 「조회 1회」 가 된다", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  const token = await signInWithGold(page, 4);
  const [lookId] = await saveLooks(page, token, [COAT]);

  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url() === `${API_URL}/v1/share-links`) {
      requests.push(request.postData() ?? "");
    }
  });

  await page.goto(`/lookbook/all?look=${lookId}`);
  await expect(page.getByTestId("lookbook-book")).toBeVisible();
  await page.getByRole("button", { name: "공유하기", exact: true }).click();
  await page.getByRole("button", { name: "알겠어요" }).click();
  const expiry = page.getByRole("radiogroup", { name: "링크 만료일" });
  await expiry.getByRole("radio", { name: "1일" }).click();
  await expect(expiry.getByRole("radio", { name: "1일" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "링크 만들기", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "링크를 만들까요?" });
  await sheet.getByRole("button", { name: "만들고 복사하기" }).click({ clickCount: 3 });
  await expect(
    page.getByRole("alert").filter({ hasText: "링크를 복사했어요. 1일 뒤 만료돼요" }),
  ).toBeVisible();

  // 앱은 보내는 동안 다시 보내지 않는다(plan 「구현 중 바뀐 것」 PR D). 같은 요청 ID 로 API 를 두 번 더 불러도 같은 링크다.
  expect(requests.length).toBeGreaterThanOrEqual(1);
  const first = JSON.parse(requests[0]!) as { clientRequestId: string; expiresInDays: number };
  expect(first.expiresInDays).toBe(1);
  const again = await Promise.all(
    [0, 1].map(() =>
      post<{ url: string; reused?: boolean }>(page, token, "/v1/share-links", {
        lookId,
        expiresInDays: 1,
        clientRequestId: first.clientRequestId,
      }),
    ),
  );
  for (const response of again) {
    expect(response.status).toBe(200);
    expect(response.body.reused).toBe(true);
  }
  expect(again[0]!.body.url).toBe(again[1]!.body.url);
  expect(Number(sql(`SELECT count(*) FROM share_links WHERE look_id = '${lookId}'`))).toBe(1);
  const [createdAt, expiresAt, linkId] = sql(
    `SELECT to_json(created_at)#>>'{}', to_json(expires_at)#>>'{}', id FROM share_links WHERE look_id = '${lookId}'`,
  ).split("|");
  expect(new Date(expiresAt!).getTime() - new Date(createdAt!).getTime()).toBe(86_400_000);

  await openShareLinks(page);
  await expect(page.getByRole("button", { name: "뒤로" })).toBeVisible();
  await expect(cards(page)).toHaveCount(1);
  const card = cards(page).first();
  await expect(card.getByText(COAT.name, { exact: true })).toBeVisible();
  await expect(
    card.getByText(`${kstMonthDay(createdAt!)} 생성, ${kstMonthDay(expiresAt!)} 만료 예정`, {
      exact: true,
    }),
  ).toBeVisible();
  await expect(card.getByText("조회 0회", { exact: true })).toBeVisible();
  await expect(card.getByRole("button", { name: "링크 복사" })).toBeVisible();
  await expect(card.getByRole("button", { name: "공유 중지" })).toBeVisible();
  await shot(page, "e-share-links-d2");

  // 다른 브라우저(로그인 없음)로 받는 화면을 한 번 연다. 그림 주소와 미리보기 봇은 세지 않는다.
  const url = again[0]!.body.url;
  expect((await openAsGuest(browser, url)).status).toBe(200);
  expect(Number(sql(`SELECT open_count FROM share_links WHERE id = '${linkId}'`))).toBe(1);
  expect((await page.request.get(`${url}/image.jpg`)).status()).toBe(200);
  expect((await page.request.get(url, { headers: { "User-Agent": BOT_UA } })).status()).toBe(200);
  expect(Number(sql(`SELECT open_count FROM share_links WHERE id = '${linkId}'`))).toBe(1);

  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page.getByRole("button", { name: "내 공유 링크" })).toContainText(
    "링크 1개 열려 있어요",
  );
  await page.getByRole("button", { name: "내 공유 링크" }).click();
  await expect(cards(page).first().getByText("조회 1회", { exact: true })).toBeVisible();
  await shot(page, "e-share-links-d3-opened");
  expect(errors).toEqual([]);
});

test("D6: 「공유 중지」 를 누르면 확인 시트 없이 카드가 흐려지고 「공유 종료」 배지와 「공유를 중지했어요」 가 뜨며, 그 주소를 다시 열면 「이 링크는 볼 수 없어요」 다", async ({
  page,
  browser,
}) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  const token = await signInWithGold(page, 4);
  const [lookId] = await saveLooks(page, token, [COAT]);
  const link = await createLink(page, token, lookId!);
  expect((await openAsGuest(browser, link.url)).status).toBe(200);

  await openShareLinks(page);
  const card = cards(page).first();
  await expect(card.getByText("조회 1회", { exact: true })).toBeVisible();
  await card.getByRole("button", { name: "공유 중지" }).click();

  await expect(page.getByRole("alert").filter({ hasText: "공유를 중지했어요" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(card.getByText("공유 종료", { exact: true })).toBeVisible();
  await expect(card.getByText(/ 생성, \d+월 \d+일 공유 중지$/)).toBeVisible();
  await expect(card.getByRole("button", { name: "공유 중지" })).toHaveCount(0);
  await expect(card.getByRole("button", { name: "링크 복사" })).toHaveCount(0);
  await expect(card).toHaveCSS("opacity", "0.5");
  expect(
    sql(
      `SELECT revoke_reason FROM share_links WHERE token = '${link.token}' AND revoked_at IS NOT NULL`,
    ),
  ).toBe("owner");
  await shot(page, "e-share-links-d6-revoked");

  const reopened = await openAsGuest(browser, link.url, "e-share-links-d6-dead-web");
  expect(reopened.status).toBe(404);
  expect(reopened.heading).toBe("이 링크는 볼 수 없어요");

  // 앱 안에서 같은 링크를 열어도 닫혀 있다. 다시 읽어도 카드는 「공유 종료」 다.
  await page.goto(`/l/${link.token}`);
  await expect(page.getByRole("heading", { name: "이 링크는 볼 수 없어요" })).toBeVisible();
  await openShareLinks(page);
  await expect(cards(page).first().getByText("공유 종료", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "뒤로" })).toBeVisible();
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page.getByRole("button", { name: "내 공유 링크" })).toContainText(
    "링크 0개 열려 있어요",
  );
  // 브라우저는 닫힌 링크를 앱에서 연 404 하나를 자원 오류로 적는다. 그 밖의 콘솔 오류는 없어야 한다.
  const induced = /^Failed to load resource: the server responded with a status of 404 /;
  expect(errors.filter((message) => induced.test(message))).toHaveLength(1);
  expect(errors.filter((message) => !induced.test(message))).toEqual([]);
});

test("D9: 로그인한 Expo 웹에서 남의 공유 링크 경로를 열면 앱 안 받는 화면이 뜨고, 「이 콘텐츠 신고하기」 로 신고하면 「신고를 보냈어요. 사람이 확인해요」 와 「이 사용자 차단」 이, 다시 신고하면 「이미 신고한 게시물이에요」 가 뜬다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  const ownerToken = await otherAccount(page);
  const ownerLook = await keepResult(
    page,
    ownerToken,
    await makeResult(page, ownerToken, COAT),
    COAT,
  );
  const link = await createLink(page, ownerToken, ownerLook);
  const resultId = sql(`SELECT result_id FROM share_links WHERE token = '${link.token}'`);

  await signInWithGold(page, 1);
  await page.goto(`/l/${link.token}`);
  await expect(page.getByRole("heading", { name: COAT.name, level: 1 })).toBeVisible();
  await expect(page.getByText(`${kstMonthDay(link.expiresAt)}에 링크가 만료돼요`)).toBeVisible();
  const worn = page.getByRole("list", { name: "입은 옷" });
  await expect(worn.getByText(COAT.name)).toBeVisible();
  await expect(worn.getByText("아우터")).toBeVisible();
  // RN 웹 그림은 role img 틀 안에 같은 이름의 <img> 를 둔다. 받은 바이트는 <img> 로 본다.
  const photo = page.getByAltText("완성 룩 사진");
  await expect(photo).toBeVisible();
  await expect
    .poll(() => photo.evaluate((img) => (img as unknown as { naturalWidth: number }).naturalWidth))
    .toBeGreaterThan(0);
  expect(await photo.getAttribute("src")).toBe(`${link.url}/image.jpg`);
  await expect(page.getByRole("button", { name: "NUNO 에서 나도 입어 보기" })).toBeVisible();
  await expect(page.getByRole("button", { name: "이 사용자 차단" })).toHaveCount(0);
  await shot(page, "e-shared-look-d9");

  const report = async () => {
    await page.getByRole("button", { name: "이 콘텐츠 신고하기" }).click();
    const sheet = page.getByRole("dialog", { name: "신고하기" });
    await sheet.getByRole("radio", { name: "기타" }).click();
    await sheet.getByRole("button", { name: "신고 보내기" }).click();
    await expect(sheet).toHaveCount(0);
  };

  await report();
  const sent = page.getByRole("alert").filter({ hasText: "신고를 보냈어요. 사람이 확인해요" });
  await expect(sent).toBeVisible();
  await expect(sent.getByRole("button", { name: "이 사용자 차단" })).toBeVisible();
  await shot(page, "e-shared-look-d9-reported");
  expect(
    sql(
      `SELECT count(*) || ',' || min(reason) || ',' || min(source) FROM reports WHERE target_result_id = '${resultId}'`,
    ),
  ).toBe("1,other,app");
  // 「기타」 는 바로 숨기지 않는다. 링크는 열린 채다.
  expect(sql(`SELECT revoked_at IS NULL FROM share_links WHERE token = '${link.token}'`)).toBe("t");

  await page.goto(`/l/${link.token}`);
  await expect(page.getByRole("heading", { name: COAT.name, level: 1 })).toBeVisible();
  await report();
  await expect(
    page.getByRole("alert").filter({ hasText: "이미 신고한 게시물이에요" }),
  ).toBeVisible();
  await shot(page, "e-shared-look-d9-already");
  expect(Number(sql(`SELECT count(*) FROM reports WHERE target_result_id = '${resultId}'`))).toBe(
    1,
  );

  // 신고한 뒤 화면의 「이 사용자 차단」 으로 차단하면 버튼이 「차단했어요」 로 바뀌고, 다시 열면 닫혀 있다.
  await page.getByRole("button", { name: "이 사용자 차단" }).last().click();
  const confirm = page.getByRole("dialog", { name: "이 사용자를 차단할까요?" });
  await confirm.getByRole("button", { name: "차단하기" }).click();
  await expect(page.getByRole("button", { name: "차단했어요" })).toBeDisabled();
  await page.goto(`/l/${link.token}`);
  await expect(page.getByRole("heading", { name: "이 링크는 볼 수 없어요" })).toBeVisible();
  // 브라우저는 다시 신고한 409 와 차단 뒤 닫힌 링크의 404 를 자원 오류로 적는다. 그 밖의 콘솔 오류는 없어야 한다.
  const induced = /^Failed to load resource: the server responded with a status of (409|404) /;
  expect(errors.filter((message) => induced.test(message))).toHaveLength(2);
  expect(errors.filter((message) => !induced.test(message))).toEqual([]);
});

test("앱 안 받는 화면의 「신고하기」 시트: 사유 8개 중 「아동 안전이 걱정돼요」 가 먼저 골라져 있고, 「앱 밖에서 봤어요」 를 골라 「본 곳의 주소」 에 적어 보내면 reports.seen_url 에 그 주소가 남는다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  const ownerToken = await otherAccount(page);
  const ownerLook = await keepResult(
    page,
    ownerToken,
    await makeResult(page, ownerToken, COAT),
    COAT,
  );
  const link = await createLink(page, ownerToken, ownerLook);
  const resultId = sql(`SELECT result_id FROM share_links WHERE token = '${link.token}'`);

  await signInWithGold(page, 1);
  await page.goto(`/l/${link.token}`);
  await expect(page.getByRole("heading", { name: COAT.name, level: 1 })).toBeVisible();

  await page.getByRole("button", { name: "이 콘텐츠 신고하기" }).click();
  const sheet = page.getByRole("dialog", { name: "신고하기" });
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByText(
      "신고는 24시간 안에 사람이 확인해요. 신고한 사람이 누구인지는 상대에게 알리지 않아요",
    ),
  ).toBeVisible();
  await expect(sheet.getByText("가장 먼저 확인해요")).toBeVisible();
  await expect(sheet.getByRole("radio")).toHaveCount(8);
  await expect(sheet.getByRole("radio", { name: "아동 안전이 걱정돼요" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(
    sheet.getByRole("radio", { name: "내 사진이나 상품 사진이 허락 없이 쓰였어요" }),
  ).toBeVisible();
  await expect(sheet.getByRole("textbox", { name: "본 곳의 주소" })).toHaveCount(0);

  await sheet.getByRole("radio", { name: "앱 밖에서 봤어요" }).click();
  await sheet.getByRole("textbox", { name: "본 곳의 주소" }).fill("https://example.com/seen");
  await sheet.getByRole("button", { name: "신고 보내기" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(
    page.getByRole("alert").filter({ hasText: "신고를 보냈어요. 사람이 확인해요" }),
  ).toBeVisible();
  expect(
    sql(
      `SELECT count(*) || ' ' || min(reason) || ' ' || min(seen_url) FROM reports WHERE target_result_id = '${resultId}'`,
    ),
  ).toBe("1 seen_outside https://example.com/seen");
  // 「앱 밖에서 봤어요」 는 바로 숨기는 사유가 아니라 링크는 열린 채다.
  expect(sql(`SELECT revoked_at IS NULL FROM share_links WHERE token = '${link.token}'`)).toBe("t");
  await expect(page.getByRole("heading", { name: COAT.name, level: 1 })).toBeVisible();
  expect(errors).toEqual([]);
});

test("앱 안 받는 화면: 보는 사이 링크가 닫히면 신고는 닫힌 화면으로 바뀌고, 바로 숨기는 사유로 신고해 서버가 숨기면 그 자리에서 닫힌 화면이 된다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  const ownerToken = await otherAccount(page);
  // 한 룩에 링크 둘을 만든다. 시험 계정 골드로는 결과를 하나만 만든다.
  const ownerLook = await keepResult(
    page,
    ownerToken,
    await makeResult(page, ownerToken, COAT),
    COAT,
  );
  const revoked = await createLink(page, ownerToken, ownerLook);
  const hidden = await createLink(page, ownerToken, ownerLook);

  await signInWithGold(page, 1);
  const sendReport = async (reason: string) => {
    await page.getByRole("button", { name: "이 콘텐츠 신고하기" }).click();
    const sheet = page.getByRole("dialog", { name: "신고하기" });
    await sheet.getByRole("radio", { name: reason }).click();
    await sheet.getByRole("button", { name: "신고 보내기" }).click();
    await expect(sheet).toHaveCount(0);
  };

  // 화면을 연 뒤 주인이 공유를 중지한다. 그 뒤 신고하면 다시 시도하라는 알림 대신 닫힌 화면이다.
  await page.goto(`/l/${revoked.token}`);
  await expect(page.getByRole("heading", { name: COAT.name, level: 1 })).toBeVisible();
  expect((await post(page, ownerToken, `/v1/share-links/${revoked.linkId}/revoke`)).status).toBe(
    200,
  );
  await sendReport("기타");
  await expect(page.getByRole("heading", { name: "이 링크는 볼 수 없어요" })).toBeVisible();
  await expect(page.getByText("기간이 지났거나 만든 사람이 공유를 중지했어요.")).toBeVisible();
  await expect(page.getByText("신고를 보내지 못했어요. 잠시 후 다시 시도해 주세요")).toHaveCount(0);
  expect(
    sql(
      `SELECT count(*) FROM reports WHERE source = 'app' AND target_result_id = (SELECT result_id FROM share_links WHERE token = '${revoked.token}')`,
    ),
  ).toBe("0");

  // 「아동 안전이 걱정돼요」 는 서버가 바로 숨긴다. 보냈다는 알림이 뜨고 화면은 닫힌 화면으로 바뀐다.
  await page.goto(`/l/${hidden.token}`);
  await expect(page.getByRole("heading", { name: COAT.name, level: 1 })).toBeVisible();
  await sendReport("아동 안전이 걱정돼요");
  await expect(
    page.getByRole("alert").filter({ hasText: "신고를 보냈어요. 사람이 확인해요" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "이 링크는 볼 수 없어요" })).toBeVisible();
  await expect(page.getByRole("button", { name: "NUNO 둘러보기" })).toBeVisible();
  await shot(page, "e-shared-look-hidden-closed");

  // 닫힌 뒤 보낸 신고의 404 와 숨긴 뒤 다시 읽은 404 를 브라우저가 자원 오류로 적는다. 그 밖의 콘솔 오류는 없어야 한다.
  const induced = /^Failed to load resource: the server responded with a status of 404 /;
  expect(errors.filter((message) => induced.test(message))).toHaveLength(2);
  expect(errors.filter((message) => !induced.test(message))).toEqual([]);
});

test("앱 안 받는 화면: 로그인하지 않은 Expo 웹으로 열린 링크를 열면 닫힌 링크 문구 대신 「로그인하면 공유된 룩을 볼 수 있어요」 와 「로그인」 이 보이고, 누르면 마이로 간다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  const ownerToken = await otherAccount(page);
  const look = await keepResult(page, ownerToken, await makeResult(page, ownerToken, COAT), COAT);
  const link = await createLink(page, ownerToken, look);

  await page.goto(`/l/${link.token}`);
  await expect(
    page.getByRole("heading", { name: "로그인하면 공유된 룩을 볼 수 있어요", level: 1 }),
  ).toBeVisible();
  await expect(page.getByText("앱에서 공유 링크를 열려면 로그인이 필요해요.")).toBeVisible();
  await expect(page.getByText("이 링크는 볼 수 없어요")).toHaveCount(0);
  await expect(page.getByText("기간이 지났거나 만든 사람이 공유를 중지했어요.")).toHaveCount(0);
  await shot(page, "e-shared-look-signed-out");
  await page.getByRole("button", { name: "로그인", exact: true }).click();
  await expect(page).toHaveURL(/\/my$/);
  // 링크는 열린 채다
  expect(sql(`SELECT revoked_at IS NULL FROM share_links WHERE token = '${link.token}'`)).toBe("t");
  expect(errors).toEqual([]);
});
