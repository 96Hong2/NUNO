import { expect, test, type Page } from "@playwright/test";

// 룩북 책장 머리 줄과 카드, 「룩북 편집」 시트, 태그 필터와 태그 검색. 기대값은 plan_UX3 Y12~Y15 와
// 개선 시안 v3 「03 룩북」 after_1_shelf, after_3_edit 에서 가져온다. 책장 카드의 이름 바꾸기 진입점은 없앴다.
// 새 시험 계정으로 로그인하고 서버에 빈 룩북 「겨울 여행」 하나를 만든 뒤 시작한다.

const API_URL = `http://localhost:${process.env.NUNO_E2E_API_PORT ?? 8877}`;
const TOKEN_KEY = "nuno.session-token";
const SUBJECT_KEY = "nuno.dev-subject";
const EVIDENCE = "docs/plans/evidence/UX3/C1";

const toast = (page: Page) => page.getByRole("alert");
const book = (page: Page, title: string) =>
  page.getByRole("button", { name: new RegExp(`^${title} 룩북 보기`) });
const shot = (page: Page, name: string) => page.screenshot({ path: `${EVIDENCE}/${name}.png` });

/** 새 시험 계정으로 로그인한 상태로 열고, 서버 룩북 하나를 만든다 */
async function signInWithBook(page: Page, title: string): Promise<string> {
  await page.goto("/");
  await expect(page.getByRole("tab", { name: "홈" })).toBeVisible();
  const subject = `e2e-rename-${crypto.randomUUID()}`;
  const login = await page.request.post(`${API_URL}/v1/dev/login`, { data: { subject } });
  expect(login.ok()).toBe(true);
  const { token } = (await login.json()) as { token: string };
  const made = await page.request.post(`${API_URL}/v1/lookbooks`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { title },
  });
  expect(made.status()).toBe(201);
  await page.evaluate(
    ([subjectKey, tokenKey, value, sessionToken]) => {
      localStorage.setItem(subjectKey, value);
      localStorage.setItem(tokenKey, sessionToken);
    },
    [SUBJECT_KEY, TOKEN_KEY, subject, token] as const,
  );
  await page.reload();
  await expect(page.getByRole("tab", { name: "홈" })).toBeVisible();
  return token;
}

async function openShelf(page: Page) {
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "룩북" }).click();
  await expect(page.getByRole("heading", { name: "룩북", exact: true, level: 2 })).toBeVisible();
}

// 증거 그림을 개선 시안과 같은 휴대폰 폭으로 남긴다.
test.use({ viewport: { width: 402, height: 874 } });

test("Y12, Y13: 책장 머리 줄은 「룩북」 과 돋보기, 카드는 표지와 이름과 룩 수이고 「새 룩북」 으로 만든 룩북이 바로 생긴다", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signInWithBook(page, "겨울 여행");
  await openShelf(page);

  // 「내 룩북 n권」, 「누르면 룩을 크게 봐요」, 「기본 룩북」, 카드의 이름 바꾸기 버튼이 없다.
  await expect(page.getByText(/내 룩북 \d+권/)).toHaveCount(0);
  await expect(page.getByText("누르면 룩을 크게 봐요")).toHaveCount(0);
  await expect(page.getByText("기본 룩북", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /이름 바꾸기/ })).toHaveCount(0);
  await expect(book(page, "모든 룩")).toContainText("룩 0개");
  await expect(book(page, "겨울 여행")).toContainText("겨울 여행");
  await expect(book(page, "겨울 여행")).toContainText("룩 0개");
  await expect(book(page, "겨울 여행")).toContainText("아직 룩이 없어요");

  // 두 카드는 같은 줄에 나란히 놓인다.
  const all = await book(page, "모든 룩").boundingBox();
  const winter = await book(page, "겨울 여행").boundingBox();
  expect(all && winter && Math.abs(all.y - winter.y)).toBeLessThan(1);
  expect(all && winter && winter.x - (all.x + all.width)).toBeGreaterThan(8);
  const newCard = page.getByRole("button", { name: "새 룩북", exact: true });
  await expect(newCard).toHaveText("새 룩북");
  await expect(page.getByText("이름을 정해 만들어요")).toHaveCount(0);
  await shot(page, "Y13-1-shelf");

  // 「새 룩북」 카드는 이름 시트를 열고, 만든 룩북은 책장에 바로 생긴다.
  await newCard.click();
  const sheet = page.getByRole("dialog", { name: "새 룩북 만들기" });
  await expect(sheet).toBeVisible();
  await shot(page, "Y12-1-new-sheet");
  await sheet.getByLabel("룩북 이름").fill("주말 데이트");
  await sheet.getByRole("button", { name: "만들기" }).click();
  await expect(toast(page)).toContainText("「주말 데이트」 룩북을 만들었어요");
  await expect(sheet).toHaveCount(0);
  await expect(book(page, "주말 데이트")).toContainText("룩 0개");
  await shot(page, "Y12-2-created-on-shelf");

  // 돋보기는 「검색」 화면을 연다.
  await page.getByRole("button", { name: "검색", exact: true }).click();
  await expect(page).toHaveURL(/\/search/);
});

const EVIDENCE_C2 = "docs/plans/evidence/UX3/C2";
const editSheet = (page: Page) => page.getByRole("dialog", { name: "룩북 편집" });

test("Y14, Y15: 「룩북 편집」 으로 이름과 태그를 저장하면 바로 바뀌고 남으며, 책장 태그 칩과 검색 「룩북」 묶음으로 찾는다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const token = await signInWithBook(page, "겨울 여행");
  // 둘째 룩북은 API 로 만들고 태그를 붙인다. # 를 붙여 보내도 # 없이 저장된다.
  const made = await page.request.post(`${API_URL}/v1/lookbooks`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { title: "주말 데이트" },
  });
  const { id: weekend } = (await made.json()) as { id: string };
  const tagged = await page.request.patch(`${API_URL}/v1/lookbooks/${weekend}`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { tags: ["#데이트"] },
  });
  expect(await tagged.json()).toMatchObject({ tags: ["데이트"] });
  await openShelf(page);

  // 「모든 룩」 크게 보기에는 「룩북 편집」 이 없다.
  await book(page, "모든 룩").click();
  await expect(page.getByRole("heading", { name: "모든 룩", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "룩북 편집" })).toHaveCount(0);
  await page.getByRole("button", { name: "뒤로" }).click();

  await book(page, "겨울 여행").click();
  await expect(page.getByRole("heading", { name: "겨울 여행", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "룩북 편집" }).click();
  const sheet = editSheet(page);
  const name = sheet.getByLabel("룩북 이름");
  await expect(name).toHaveValue("겨울 여행");
  await expect(sheet).toContainText("5/12");
  await expect(sheet.getByRole("button", { name: /태그 삭제$/ })).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: /^추천 태그/ })).toHaveText([
    "#데이트",
    "#미니멀",
    "#러블리",
    "#캐주얼",
  ]);

  await name.fill("겨울 출근룩");
  await expect(sheet).toContainText("6/12");
  const add = sheet.getByLabel("태그 추가");
  await add.fill("겨울");
  await add.press("Enter");
  await add.fill("#출근");
  await add.press("Enter");
  await add.fill("겨울");
  await add.press("Enter");
  await expect(toast(page)).toContainText("이미 추가한 태그예요");
  await sheet.getByRole("button", { name: "추천 태그 데이트 추가" }).click();
  await expect(sheet.getByRole("button", { name: /태그 삭제$/ })).toHaveText([
    "겨울×",
    "출근×",
    "데이트×",
  ]);
  await sheet.getByRole("button", { name: "데이트 태그 삭제" }).click();
  await expect(sheet.getByRole("button", { name: /태그 삭제$/ })).toHaveCount(2);
  // 「#여행#출장」 처럼 # 로 이어 적으면 태그 둘로 붙는다.
  await add.fill("#여행#출장");
  await add.press("Enter");
  await expect(sheet.getByRole("button", { name: /태그 삭제$/ })).toHaveText([
    "겨울×",
    "출근×",
    "여행×",
    "출장×",
  ]);
  await expect(add).toHaveValue("");
  await sheet.getByRole("button", { name: "여행 태그 삭제" }).click();
  await sheet.getByRole("button", { name: "출장 태그 삭제" }).click();
  await expect(sheet.getByRole("button", { name: /태그 삭제$/ })).toHaveCount(2);
  await page.screenshot({ path: `${EVIDENCE_C2}/Y14-1-edit-sheet.png` });
  await sheet.getByRole("button", { name: "저장", exact: true }).click();

  // 저장하면 시트가 닫히고 머리 줄 제목과 태그 줄이 바로 바뀐다.
  await expect(sheet).toHaveCount(0);
  await expect(toast(page)).toContainText("룩북 이름을 「겨울 출근룩」으로 바꿨어요");
  await expect(page.getByRole("heading", { name: "겨울 출근룩", level: 1 })).toBeVisible();
  await expect(page.getByLabel("룩북 태그")).toHaveText("#겨울  #출근");
  await page.screenshot({ path: `${EVIDENCE_C2}/Y14-2-saved-header.png` });

  // 앱을 처음부터 다시 열어도 남아 있고, 책장 카드에 태그가 붙는다.
  await page.goto("/");
  await expect(page.getByRole("tab", { name: "홈" })).toBeVisible();
  await openShelf(page);
  await expect(book(page, "겨울 출근룩")).toContainText("#겨울");
  await expect(book(page, "겨울 출근룩")).toContainText("#출근");
  await expect(book(page, "주말 데이트")).toContainText("#데이트");

  // 태그 필터 칩: 「전체」 와 쓰인 태그들. 칩을 누르면 그 태그가 붙은 룩북만 보인다.
  const chips = page.getByRole("group", { name: "태그 필터" }).getByRole("button");
  await expect(chips).toHaveText(["전체", "#겨울", "#출근", "#데이트"]);
  await expect(chips.first()).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({ path: `${EVIDENCE_C2}/Y13-2-shelf-tag-chips.png` });
  await page.getByRole("button", { name: "#데이트", exact: true }).click();
  await expect(book(page, "주말 데이트")).toBeVisible();
  await expect(book(page, "겨울 출근룩")).toHaveCount(0);
  await expect(book(page, "모든 룩")).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE_C2}/Y13-3-shelf-filtered.png` });
  // 「#출근」 칩을 고른 채로 둔다. 아래에서 그 태그를 빼면 칩 줄이 「전체」 로 돌아와야 한다.
  await page.getByRole("button", { name: "#출근", exact: true }).click();
  await expect(book(page, "겨울 출근룩")).toBeVisible();
  await expect(book(page, "주말 데이트")).toHaveCount(0);

  // 책장 돋보기 → 「검색」. # 없는 태그로 찾으면 「룩북」 묶음이 생기고, 누르면 그 룩북 크게 보기가 열린다.
  await page.getByRole("button", { name: "검색", exact: true }).click();
  const query = page.getByLabel("검색어");
  await query.fill("출근");
  await query.press("Enter");
  const bookTab = page.getByRole("tab", { name: "룩북 1", exact: true });
  await expect(bookTab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: "룩북 겨울 출근룩" })).toContainText("#겨울");
  await page.screenshot({ path: `${EVIDENCE_C2}/Y15-1-search-tag.png` });
  // 룩북 이름으로도 찾는다.
  await query.fill("주말");
  await query.press("Enter");
  await expect(page.getByRole("button", { name: "룩북 주말 데이트" })).toBeVisible();
  await query.fill("#출근");
  await query.press("Enter");
  await page.getByRole("button", { name: "룩북 겨울 출근룩" }).click();
  await expect(page.getByRole("heading", { name: "겨울 출근룩", level: 1 })).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE_C2}/Y15-2-search-opens-book.png` });

  // 이름과 태그에서 「출근」 을 빼고 돌아오면, 다시 찾은 결과에 「룩북」 탭이 없어 「코디」 탭으로 돌아간다.
  await page.getByRole("button", { name: "룩북 편집" }).click();
  await sheet.getByLabel("룩북 이름").fill("겨울룩");
  await sheet.getByRole("button", { name: "출근 태그 삭제" }).click();
  await sheet.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByRole("heading", { name: "겨울룩", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page.getByRole("tab", { name: /^룩북 / })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "코디 0", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByText("「#출근」 결과가 없어요.")).toBeVisible();

  // 책장으로 돌아오면 「#출근」 칩이 사라지고 「전체」 가 골라져 모든 카드가 보인다.
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(chips).toHaveText(["전체", "#겨울", "#데이트"]);
  await expect(chips.first()).toHaveAttribute("aria-pressed", "true");
  await expect(book(page, "모든 룩")).toBeVisible();
  await expect(book(page, "주말 데이트")).toBeVisible();
  await expect(book(page, "겨울룩")).toBeVisible();
});
