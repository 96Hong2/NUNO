import { expect, test, type Locator, type Page } from "@playwright/test";
import { sql } from "./e2e-db";
import { API_URL } from "./server-looks";

// 기대값은 plan_T22 DoD D6~D12, 결정 2(헤어 20골드, 메이크업 10골드), 결정 9(화면)와 와이어프레임 v33 S46, S47 문구다.
// 온보딩 준비 단계는 트윈 고르기를 건너뛰어 하린이 대표 트윈이다. 세린의 기본 머리는 「일자 앞머리」 다.
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/T22";
const SUBJECT_KEY = "nuno.dev-subject";
const TOKEN_KEY = "nuno.session-token";

const toast = (page: Page) => page.getByRole("alert");
const chargeSheet = (page: Page) => page.getByRole("dialog", { name: "얼마나 충전할까요?" });
const testPayment = (page: Page) => page.getByRole("dialog", { name: "시험 결제" });
const fittingCell = (page: Page, name: string) =>
  page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name, exact: true });
const footer = (page: Page) => page.getByText(/^장바구니(가 비어 있어요| \d+개 \d+골드)$/);

// 콘솔 오류와 페이지 오류가 하나라도 있으면 통과가 아니다. allowed 는 시험이 일부러 만든 서버 거절이다.
function watchErrors(page: Page, allowed?: RegExp): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && !allowed?.test(message.text())) errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

function setMarketSwitch(on: boolean): void {
  sql(
    `UPDATE feature_switches SET enabled = ${on}, reason = 'e2e', updated_by = 'e2e/twin-market.spec.ts',
     updated_at = now() WHERE key = 'twin_market'`,
  );
}

function setPrice(itemId: string, price: number): void {
  sql(`UPDATE market_items SET price_gold = ${price} WHERE id = '${itemId}'`);
}

/** 앱 첫 화면을 열고 새 시험 계정으로 로그인한 상태로 만든다. 세션 토큰과 사용자 ID 를 돌려준다 */
async function signIn(page: Page, gold = 0): Promise<{ token: string; userId: string }> {
  await page.goto("/");
  await expect(page.getByRole("tab", { name: "홈" })).toBeVisible();
  const subject = `e2e-${crypto.randomUUID()}`;
  const login = await page.request.post(`${API_URL}/v1/dev/login`, { data: { subject } });
  expect(login.ok()).toBe(true);
  const { token, userId } = (await login.json()) as { token: string; userId: string };
  if (gold > 0) {
    const grant = await page.request.post(`${API_URL}/v1/dev/gold`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { amount: gold },
    });
    expect(grant.ok()).toBe(true);
  }
  await page.evaluate(
    ([subjectKey, tokenKey, value, session]) => {
      localStorage.setItem(subjectKey, value);
      localStorage.setItem(tokenKey, session);
    },
    [SUBJECT_KEY, TOKEN_KEY, subject, token] as const,
  );
  return { token, userId };
}

async function goldOf(page: Page, token: string) {
  const response = await page.request.get(`${API_URL}/v1/gold`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(response.ok()).toBe(true);
  return (await response.json()) as {
    balance: number;
    entries: { label: string; amount: number }[];
  };
}

async function readyFigure(page: Page, testID: string): Promise<Locator> {
  const figure = page.getByTestId(`${testID}-ready`);
  await expect(figure).toBeVisible({ timeout: 30_000 });
  return figure;
}

async function openTwinCell(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await fittingCell(page, "트윈").click();
  await expect(page).toHaveURL("/fitting/twin");
  await readyFigure(page, "twin-cell-figure");
}

async function openMarket(page: Page): Promise<Locator> {
  await openTwinCell(page);
  await page.getByRole("button", { name: "둘러보기" }).click();
  await expect(page).toHaveURL("/twin-market");
  await expect(page.getByRole("heading", { name: "트윈 마켓", level: 1 })).toBeVisible();
  return readyFigure(page, "market-figure");
}

async function addToCart(page: Page, tab: "헤어" | "메이크업", name: string) {
  await page.getByRole("tab", { name: tab, exact: true }).click();
  await page.getByRole("button", { name: `${name} 담기` }).click();
  await expect(toast(page)).toHaveText("장바구니에 담았어요");
  await expect(page.getByRole("button", { name: `${name} 담았어요` })).toBeVisible();
}

async function openCart(page: Page) {
  await page.getByRole("button", { name: "구매하기", exact: true }).click();
  await expect(page).toHaveURL("/twin-market/cart");
  await expect(page.getByRole("heading", { name: "장바구니", level: 1 })).toBeVisible();
}

test("D6: 스위치가 켜지면 「트윈」 칸에 「트윈 마켓」 카드가 있고, 끄고 다시 열면 없다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  try {
    await openTwinCell(page);
    await expect(page.getByRole("heading", { name: "트윈 마켓" })).toBeVisible();
    await expect(page.getByText("헤어와 메이크업을 골라요", { exact: true })).toBeVisible();
    const browse = page.getByRole("button", { name: "둘러보기" });
    await browse.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${EVIDENCE}/D6-card-on.png` });

    setMarketSwitch(false);
    await page.reload();
    await readyFigure(page, "twin-cell-figure");
    await expect(page.getByRole("button", { name: "트윈 꾸미기", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "둘러보기" })).toHaveCount(0);
    await expect(page.getByText("헤어와 메이크업을 골라요", { exact: true })).toHaveCount(0);
    await page.screenshot({ path: `${EVIDENCE}/D6-card-off.png` });
  } finally {
    setMarketSwitch(true);
  }
  expect(errors).toEqual([]);
});

test("D7, D8: 다른 트윈에 헤어를 입어 보고, 담은 두 상품은 앱을 다시 열어도 장바구니에 남는다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  const figure = await openMarket(page);
  await expect(page.getByRole("button", { name: "트윈 고르기, 지금 하린" })).toHaveText("하린 ▾");

  await page.getByRole("button", { name: "트윈 고르기, 지금 하린" }).click();
  await expect(page.getByRole("heading", { name: "트윈 고르기" })).toBeVisible();
  await page
    .getByRole("radiogroup", { name: "트윈", exact: true })
    .getByRole("radio", { name: "세린" })
    .click();
  await expect(page.getByRole("heading", { name: "트윈 고르기" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "트윈 고르기, 지금 세린" })).toHaveText("세린 ▾");
  await expect(page.getByLabel("일자 앞머리 기본")).toBeVisible();
  await expect(page.getByRole("button", { name: "일자 앞머리 담기" })).toHaveCount(0);

  await page.getByRole("button", { name: "물결 웨이브 입어 보기" }).click();
  await expect(page.getByRole("button", { name: "물결 웨이브, 입어 보는 중" })).toBeVisible();
  await expect(page.getByText("입어 보는 중", { exact: true })).toBeVisible();
  await expect(figure).toHaveAttribute("aria-label", /헤어 물결 웨이브/);
  await page.screenshot({ path: `${EVIDENCE}/D7-trying.png` });

  await addToCart(page, "헤어", "물결 웨이브");
  await expect(footer(page)).toHaveText("장바구니 1개 20골드");
  await expect(page.getByRole("button", { name: "장바구니, 1개" })).toBeVisible();
  await addToCart(page, "메이크업", "핑크 블러셔");
  await expect(footer(page)).toHaveText("장바구니 2개 30골드");
  await page.screenshot({ path: `${EVIDENCE}/D8-cart-two.png` });

  await page.reload();
  await expect(page.getByRole("button", { name: "장바구니, 2개" })).toBeVisible({
    timeout: 30_000,
  });
  await expect(footer(page)).toHaveText("장바구니 2개 30골드");
  await page.screenshot({ path: `${EVIDENCE}/D8-after-reload.png` });

  // 마켓에서 입어 본 머리는 저장하지 않는다. 「트윈」 칸에서 세린을 보면 헤어 키가 없다.
  await openTwinCell(page);
  await page.getByRole("radio", { name: "세린" }).click();
  const cell = await readyFigure(page, "twin-cell-figure");
  await expect(cell).not.toHaveAttribute("aria-label", /헤어/);
  await page.screenshot({ path: `${EVIDENCE}/D7-twin-cell-unchanged.png` });
  expect(errors).toEqual([]);
});

test("D9: 장바구니에서 「30골드 사용」 을 누르면 두 상품을 사고 장바구니가 비며 내역에 「트윈 마켓 구매」 가 있다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  const { token, userId } = await signIn(page, 50);
  await openMarket(page);
  await addToCart(page, "헤어", "물결 웨이브");
  await addToCart(page, "메이크업", "핑크 블러셔");
  await openCart(page);

  await page.getByRole("button", { name: "2개 구매하기 30골드" }).click();
  const offer = page.getByRole("dialog", { name: "꾸미기 2개" });
  await expect(offer.getByText("50골드", { exact: true })).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/D9-offer.png` });
  await offer.getByRole("button", { name: "30골드 사용" }).click();
  await expect(toast(page)).toHaveText("구매했어요. 모든 트윈에 쓸 수 있어요");
  await expect(page.getByRole("heading", { name: "장바구니가 비어 있어요" })).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/D9-bought.png` });

  await page.getByRole("button", { name: "마켓 보러 가기" }).click();
  await expect(page.getByLabel("핑크 블러셔 보유")).toBeVisible();
  await page.getByRole("tab", { name: "헤어", exact: true }).click();
  await expect(page.getByLabel("물결 웨이브 보유")).toBeVisible();
  await expect(footer(page)).toHaveText("장바구니가 비어 있어요");
  await page.screenshot({ path: `${EVIDENCE}/D9-owned.png` });

  const gold = await goldOf(page, token);
  expect(gold.balance).toBe(20);
  expect(gold.entries.map(({ label, amount }) => ({ label, amount }))).toContainEqual({
    label: "트윈 마켓 구매",
    amount: -30,
  });
  expect(
    sql(
      `SELECT string_agg(item_id, ',' ORDER BY item_id) FROM market_ownerships
       WHERE user_id = '${userId}'`,
    ),
  ).toBe("hair:wave-bang,makeup:pink-blush");

  await page.goto("/");
  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "내 골드 20골드" }).click();
  await expect(page.getByTestId("gold-screen")).toBeVisible();
  await expect(page.getByText("트윈 마켓 구매", { exact: true })).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/D9-gold-history.png` });
  expect(errors).toEqual([]);
});

test("D10: 「선택 삭제」 는 고른 줄만 지우고, 가입 전 구매는 가입 시트, 모자라면 충전하고 계속해 산다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  await openMarket(page);
  await addToCart(page, "헤어", "물결 웨이브");
  await addToCart(page, "헤어", "레이어드");
  await addToCart(page, "메이크업", "핑크 블러셔");
  await openCart(page);

  await expect(page.getByRole("checkbox", { name: "전체 선택" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(page.getByText("3개 선택", { exact: true })).toBeVisible();
  await page.getByRole("checkbox", { name: "레이어드" }).click();
  await expect(page.getByText("2개 선택", { exact: true })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "전체 선택" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
  await page.getByRole("button", { name: "선택 삭제" }).click();
  await expect(toast(page)).toHaveText("장바구니에서 삭제했어요");
  await expect(page.getByRole("checkbox", { name: "레이어드" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "물결 웨이브" })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "핑크 블러셔" })).toHaveCount(0);
  await expect(page.getByText("살 것을 골라 주세요", { exact: true })).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/D10-delete-selected.png` });

  await page.getByRole("checkbox", { name: "전체 선택" }).click();
  await page.getByRole("button", { name: "1개 구매하기 20골드" }).click();
  const join = page.getByRole("dialog", { name: "골드를 쓰려면 가입해요" });
  await expect(join).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/D10-join.png` });
  await join.getByRole("button", { name: "시험 계정으로 계속하기" }).click();

  const offer = page.getByRole("dialog", { name: "꾸미기 1개" });
  await expect(offer.getByText("부족한 골드", { exact: true })).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/D10-short.png` });
  await offer.getByRole("button", { name: "20골드 충전하고 계속하기" }).click();
  await chargeSheet(page).getByRole("button", { name: "2,000원 결제하기" }).click();
  await testPayment(page).getByRole("button", { name: "결제하기" }).click();
  await expect(toast(page)).toHaveText("구매했어요. 모든 트윈에 쓸 수 있어요", { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "장바구니가 비어 있어요" })).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/D10-charged-bought.png` });
  expect(errors).toEqual([]);
});

test("D11: 담은 뒤 값이 바뀌면 「가격이 바뀌었어요」 가 뜨고 골드는 그대로이며 새 값이 보인다", async ({
  page,
}) => {
  const errors = watchErrors(
    page,
    /^Failed to load resource: the server responded with a status of 409 /,
  );
  const { token } = await signIn(page, 50);
  try {
    await openMarket(page);
    await addToCart(page, "헤어", "레이어드");
    await openCart(page);
    setPrice("hair:layered", 25);

    await page.getByRole("button", { name: "1개 구매하기 20골드" }).click();
    await page
      .getByRole("dialog", { name: "꾸미기 1개" })
      .getByRole("button", { name: "20골드 사용" })
      .click();
    await expect(toast(page)).toHaveText("가격이 바뀌었어요. 장바구니를 다시 확인해 주세요");
    await expect(page.getByRole("button", { name: "1개 구매하기 25골드" })).toBeVisible();
    await page.screenshot({ path: `${EVIDENCE}/D11-price-changed.png` });
    expect((await goldOf(page, token)).balance).toBe(50);

    await page.getByRole("button", { name: "뒤로" }).click();
    await expect(footer(page)).toHaveText("장바구니 1개 25골드");
  } finally {
    setPrice("hair:layered", 20);
  }
  expect(errors).toEqual([]);
});

test("스위치가 꺼지면 주소로 연 트윈 마켓과 장바구니도 「트윈 마켓을 지금 이용할 수 없어요」 이고 값이 없다", async ({
  page,
}) => {
  const errors = watchErrors(
    page,
    /^Failed to load resource: the server responded with a status of 503 /,
  );
  await page.goto("/");
  await expect(page.getByRole("tab", { name: "홈" })).toBeVisible();
  setMarketSwitch(false);
  try {
    await page.goto("/twin-market");
    await expect(page.getByRole("heading", { name: "트윈 마켓", level: 1 })).toBeVisible();
    await expect(page.getByText("트윈 마켓을 지금 이용할 수 없어요", { exact: true })).toBeVisible();
    await expect(page.getByText(/^\d+골드$/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: /담기$/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^장바구니/ })).toHaveCount(0);
    await expect(page.getByRole("tab", { name: "헤어", exact: true })).toHaveCount(0);
    await expect(footer(page)).toHaveCount(0);
    await page.screenshot({ path: `${EVIDENCE}/switch-off-market.png` });

    await page.goto("/twin-market/cart");
    await expect(page.getByText("트윈 마켓을 지금 이용할 수 없어요", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /구매하기/ })).toHaveCount(0);
    await page.screenshot({ path: `${EVIDENCE}/switch-off-cart.png` });
  } finally {
    setMarketSwitch(true);
  }
  expect(errors).toEqual([]);
});

test("하린을 보며 담은 「일자 앞머리」 는 세린으로 바꿔도 「담았어요」 이고 마켓에서 뺄 수 있다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await openMarket(page);
  await addToCart(page, "헤어", "일자 앞머리");
  await expect(footer(page)).toHaveText("장바구니 1개 20골드");

  await page.getByRole("button", { name: "트윈 고르기, 지금 하린" }).click();
  await page
    .getByRole("radiogroup", { name: "트윈", exact: true })
    .getByRole("radio", { name: "세린" })
    .click();
  await expect(page.getByRole("heading", { name: "트윈 고르기" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "트윈 고르기, 지금 세린" })).toBeVisible();
  const added = page.getByRole("button", { name: "일자 앞머리 담았어요" });
  await added.scrollIntoViewIfNeeded();
  await expect(added).toBeVisible();
  await expect(page.getByLabel("일자 앞머리 기본")).toHaveCount(0);
  await expect(toast(page)).toHaveCount(0, { timeout: 10_000 });
  await page.screenshot({ path: `${EVIDENCE}/default-hair-in-cart.png` });

  await added.click();
  await expect(toast(page)).toHaveText("장바구니에서 삭제했어요");
  await expect(page.getByLabel("일자 앞머리 기본")).toBeVisible();
  await expect(footer(page)).toHaveText("장바구니가 비어 있어요");
  await expect(page.getByRole("button", { name: "장바구니", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test("담아 둔 상품의 판매를 내리면 마켓을 다시 열 때 머리 줄 배지와 아래 줄이 함께 줄어든다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await openMarket(page);
  await addToCart(page, "헤어", "레이어드");
  await addToCart(page, "메이크업", "핑크 블러셔");
  await expect(page.getByRole("button", { name: "장바구니, 2개" })).toBeVisible();

  sql("UPDATE market_items SET on_sale = false WHERE id = 'hair:layered'");
  try {
    await page.reload();
    await expect(footer(page)).toHaveText("장바구니 1개 10골드", { timeout: 30_000 });
    await expect(page.getByRole("button", { name: "장바구니, 1개" })).toBeVisible();
    await expect(page.getByRole("button", { name: "장바구니, 2개" })).toHaveCount(0);
    await page.screenshot({ path: `${EVIDENCE}/cart-badge-after-drop.png` });
  } finally {
    sql("UPDATE market_items SET on_sale = true WHERE id = 'hair:layered'");
  }
  expect(errors).toEqual([]);
});
