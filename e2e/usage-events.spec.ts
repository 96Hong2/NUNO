import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { API_URL, signInWithGold } from "./server-looks";

// 사용 이벤트. 기대값은 개발 계획 확인 항목 S7-12 「가입 전에는 이벤트 요청이 서버로 가지 않는다.
// 가입하면 기기의 이벤트가 한 번만 올라간다」 와 「앱 열기 이벤트는 하루에 한 번만 기록한다」 다.
// 시험마다 새 브라우저라 시험 로그인 subject 가 새로 생기고, 서버에는 새 사용자다.
test.use({ viewport: { width: 390, height: 844 } });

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

interface EventBody {
  events: { id: string; name: string; props: Record<string, unknown> }[];
}

/** 「저장소 보기」 의 표마다 행 수에서 device_events 행 수를 읽는다 */
async function deviceEventRows(page: Page): Promise<number> {
  await page.goto("/dev/storage");
  const line = page.getByLabel("표마다 행 수").getByText(/^device_events: \d+행$/);
  await expect(line).toBeVisible();
  return Number(/(\d+)행$/.exec((await line.textContent()) ?? "")?.[1]);
}

async function saveOutfit(page: Page, toast: string) {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await expect(page.getByRole("button", { name: "옷 목록 크게 올리기" })).toBeVisible();
  await page.getByRole("button", { name: "내 코디" }).click();
  const sheet = page.getByRole("dialog", { name: "내 코디" });
  await sheet.getByRole("button", { name: "지금 코디 담기", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(toast);
  // 이벤트는 저장 알림 뒤에 기기에 적힌다. 바로 새로고침하면 그 기록이 끊겨 「첫 코디 저장」 이 빠진다.
  await page.waitForFunction(() => "nunoUsageSettled" in globalThis);
  await page.evaluate(() =>
    (globalThis as unknown as { nunoUsageSettled: () => Promise<void> }).nunoUsageSettled(),
  );
}

/** 그 ID 들의 서버 행 수. user 를 주면 그 사용자 행만 센다 */
function serverRows(ids: readonly string[], userId?: string): number {
  const list = ids.map((id) => `'${id}'`).join(",");
  const mine = userId ? ` AND user_id = '${userId}'` : "";
  return Number(sql(`SELECT count(*) FROM events WHERE id IN (${list})${mine}`));
}

const userRows = (userId: string) =>
  Number(sql(`SELECT count(*) FROM events WHERE user_id = '${userId}'`));

test("S7-12: 가입 전에는 이벤트 요청이 서버로 가지 않고, 가입하면 기기에 쌓인 이벤트가 한 번만 올라간다", async ({
  page,
}) => {
  const posts: EventBody[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/v1/events")
      posts.push(request.postDataJSON() as EventBody);
  });

  // 가입 전: 앱을 열고 코디를 저장한다. 앱 열기, 코디 저장, 첫 코디 저장이 기기에만 쌓인다.
  await saveOutfit(page, "내 코디에 저장했어요 1/5");
  await page.reload();
  const before = await deviceEventRows(page);
  expect(before).toBeGreaterThanOrEqual(3);
  expect(posts).toEqual([]);

  // 「이대로 입히기」 의 가입 시트에서 시험 계정으로 가입한다.
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("button", { name: "이대로 입히기" }).click();
  await page
    .getByRole("dialog", { name: "완성 룩을 만들려면 가입이 필요해요" })
    .getByRole("button", { name: "시험 계정으로 계속하기" })
    .click();
  await expect(
    page.getByRole("heading", { name: "완성 룩을 만들기 전에 확인해 주세요" }),
  ).toBeVisible();
  await expect.poll(() => posts.length).toBe(1);

  const token = await page.evaluate(() => localStorage.getItem("nuno.session-token") ?? "");
  const me = await page.request.get(`${API_URL}/v1/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(me.ok()).toBe(true);
  const userId = ((await me.json()) as { user: { id: string } }).user.id;
  const first = posts[0]?.events ?? [];
  const names = first.map((event) => event.name);
  expect(names).toHaveLength(before);
  // 올린 이벤트는 서버에 ID 마다 한 행이다. 이 사용자의 행은 올린 이벤트뿐이다.
  // 시험 브라우저는 모두 온보딩 준비 단계의 기기 저장소를 복사해 쓴다. 그 단계에서 적힌 줄은 ID 가 같아,
  // 앞선 시험이 다른 계정으로 먼저 올렸으면 그 계정의 행으로 남는다. 그래서 행 수는 ID 로 센다.
  const firstIds = first.map((event) => event.id);
  await expect.poll(() => serverRows(firstIds)).toBe(before);
  expect(userRows(userId)).toBe(serverRows(firstIds, userId));
  // 이 시험이 가입 전에 새로 만든 두 줄(코디 저장, 첫 코디 저장)은 가입한 계정의 행이다.
  const madeHere = first
    .filter((event) => event.name === "outfit_saved" || event.name === "first_outfit_saved")
    .map((event) => event.id);
  expect(madeHere).toHaveLength(2);
  expect(serverRows(madeHere, userId)).toBe(2);
  expect(names).toEqual(
    expect.arrayContaining(["app_opened", "outfit_saved", "first_outfit_saved"]),
  );
  // 앱 열기는 하루 한 번이라, 가입 전에 새로고침했어도 한 건이다.
  expect(names.filter((name) => name === "app_opened")).toHaveLength(1);

  // 다시 열어도 이미 올린 이벤트는 다시 가지 않는다. 같은 날이라 앱 열기도 새로 적지 않는다.
  await page.reload();
  expect(await deviceEventRows(page)).toBe(before);
  expect(posts).toHaveLength(1);

  // 가입 뒤 코디를 한 번 더 저장하면 새 코디 저장 한 건만 올라간다. 첫 코디 저장은 다시 적지 않는다.
  await saveOutfit(page, "내 코디에 저장했어요 2/5");
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[1]?.events.map((event) => event.name)).toEqual(["outfit_saved"]);
  const secondIds = posts[1]?.events.map((event) => event.id) ?? [];
  await expect.poll(() => serverRows(secondIds, userId)).toBe(1);
  expect(serverRows([...firstIds, ...secondIds])).toBe(before + 1);
  expect(await deviceEventRows(page)).toBe(before + 1);
  expect(posts).toHaveLength(2);
  console.log(
    `가입 전 기기 이벤트 ${before}건, 올린 요청 ${posts.length}번: ${JSON.stringify(posts.map((body) => body.events.map((event) => event.name)))}`,
  );
});

/** 앱을 백그라운드로 보냈다가 앞으로 가져온 것처럼 문서의 보이기 상태를 바꾼다 */
async function setVisibility(page: Page, state: "hidden" | "visible") {
  await page.evaluate((value) => {
    // 시험 tsconfig 에는 DOM 타입이 없어 문서를 좁은 꼴로 본다.
    const doc = (globalThis as unknown as { document: { dispatchEvent(event: Event): boolean } })
      .document;
    Object.defineProperty(doc, "visibilityState", { configurable: true, get: () => value });
    doc.dispatchEvent(new Event("visibilitychange"));
  }, state);
}

const kstDate = (at: Date) =>
  new Date(at.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

test("백그라운드에서 돌아온 앱은 날짜가 바뀌었으면 그날의 앱 열기를 한 번 적고 올린다", async ({
  page,
}) => {
  const posts: EventBody[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/v1/events")
      posts.push(request.postDataJSON() as EventBody);
  });
  const today = new Date();
  const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);
  const openedOn = (date: string) =>
    posts
      .flatMap((body) => body.events)
      .filter((event) => event.name === "app_opened" && event.props.date === date);

  await page.clock.setFixedTime(today);
  await signInWithGold(page, 4);
  await page.reload();
  await expect(page.getByRole("tab", { name: "홈" })).toBeVisible();
  await expect.poll(() => openedOn(kstDate(today)).length).toBe(1);

  // 다음 날 앱을 앞으로 가져오면 루트 화면을 다시 그리지 않아도 그날의 앱 열기가 올라간다.
  await page.clock.setFixedTime(tomorrow);
  await setVisibility(page, "hidden");
  await setVisibility(page, "visible");
  await expect.poll(() => openedOn(kstDate(tomorrow)).length).toBe(1);

  // 같은 날 한 번 더 앞으로 와도 새로 적지 않는다.
  const sent = posts.length;
  await setVisibility(page, "hidden");
  await setVisibility(page, "visible");
  await page.getByRole("tab", { name: "마이" }).click();
  await expect(page.getByRole("button", { name: "설정" })).toBeVisible();
  expect(posts).toHaveLength(sent);
  expect(openedOn(kstDate(tomorrow))).toHaveLength(1);
});
