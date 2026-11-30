import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { API_URL, makeResult, signInWithGold } from "./server-looks";

// 기대값은 로드맵 T8 DoD D5, D6 과 plan_T8 「화면 테스트 시나리오」 D6, 설계 결정 17, 24 다.
// 운영 명령은 저장소의 명령(`pnpm --filter api ops switch`)을 e2e DB 의 관리 계정 주소로 그대로 돌린다.
test.use({ viewport: { width: 390, height: 844 } });

const ADMIN_URL = `postgres://postgres:nuno-local@localhost:${process.env.NUNO_DB_PORT ?? 54329}/nuno_e2e`;
const COAT = { key: "w21", name: "그레이 더블 울 하프코트", category: "outer" };
const SWITCH_OFF_MESSAGE = "지금은 완성 룩을 만들 수 없어요. 잠시 후 다시 시도해 주세요";

function ops(...args: string[]): string {
  return execFileSync("pnpm", ["--filter", "api", "ops", ...args], {
    encoding: "utf8",
    env: { ...process.env, DATABASE_ADMIN_URL: ADMIN_URL },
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

const toast = (page: Page) => page.getByRole("alert");
const stageButton = (page: Page) => page.getByRole("button", { name: "이대로 입히기" });
// 웹에서는 사진 틀과 그 안 img 가 같은 이름이라 첫째 것만 본다.
const resultPhoto = (page: Page) => page.getByRole("img", { name: "완성 룩 사진" }).first();
const reportSheet = (page: Page) => page.getByRole("dialog", { name: "신고하기" });

async function openCoordi(page: Page) {
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "코디" }).click();
}

test("D5: 완성 룩 결과의 「신고」 로 「신고하기」 시트를 열어 보내면 「신고를 보냈어요. 사람이 확인해요」, 다시 보내면 「이미 신고한 게시물이에요」 가 뜨고 reports 행은 1개다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const token = await signInWithGold(page, 4);
  const jobId = await makeResult(page, token, COAT);
  await page.goto(`/generate/${jobId}`);
  await expect(resultPhoto(page)).toBeVisible();

  await page.getByRole("button", { name: "신고", exact: true }).click();
  const sheet = reportSheet(page);
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByText(
      "신고는 24시간 안에 사람이 확인해요. 신고한 사람이 누구인지는 상대에게 알리지 않아요",
    ),
  ).toBeVisible();
  await expect(sheet.getByText("가장 먼저 확인해요")).toBeVisible();
  const reasons = sheet.getByRole("radio");
  await expect(reasons).toHaveCount(8);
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
  await expect(toast(page)).toHaveText("신고를 보냈어요. 사람이 확인해요");
  await expect(sheet).toHaveCount(0);

  await page.getByRole("button", { name: "신고", exact: true }).click();
  await reportSheet(page).getByRole("radio", { name: "기타" }).click();
  await reportSheet(page).getByRole("button", { name: "신고 보내기" }).click();
  await expect(toast(page)).toHaveText("이미 신고한 게시물이에요");

  const view = await page.request.get(`${API_URL}/v1/generation-jobs/${jobId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const { resultId } = (await view.json()) as { resultId: string };
  expect(
    sql(
      `SELECT count(*) || ' ' || min(reason) || ' ' || min(seen_url) FROM reports WHERE target_result_id = '${resultId}'`,
    ),
  ).toBe("1 seen_outside https://example.com/seen");
  // 「앱 밖에서 봤어요」 는 바로 숨기는 사유가 아니라 결과는 그대로 보인다.
  await expect(resultPhoto(page)).toBeVisible();
});

test("내 완성 룩을 「아동 안전이 걱정돼요」 로 신고하면 결과가 숨겨져 사진과 「내 룩북에 저장」 이 사라지고 「이 완성 룩을 찾지 못했어요」 가 보인다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const token = await signInWithGold(page, 4);
  const jobId = await makeResult(page, token, COAT);
  await page.goto(`/generate/${jobId}`);
  await expect(resultPhoto(page)).toBeVisible();

  await page.getByRole("button", { name: "신고", exact: true }).click();
  await reportSheet(page).getByRole("button", { name: "신고 보내기" }).click();
  await expect(toast(page)).toHaveText("신고를 보냈어요. 사람이 확인해요");
  await expect(page.getByText("이 완성 룩을 찾지 못했어요")).toBeVisible();
  await expect(page.getByRole("img", { name: "완성 룩 사진" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "내 룩북에 저장" })).toHaveCount(0);

  // 저장하지 않은 결과로 보지 않아 「저장하지 않고 나갈까요?」 없이 무대로 돌아간다.
  await page.getByRole("button", { name: "코디로 돌아가기" }).click();
  await expect(page.getByRole("dialog", { name: "저장하지 않고 나갈까요?" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "옷 목록 크게 올리기" })).toBeVisible();
});

test("D6: 운영 명령으로 「이대로 입히기」 스위치를 끄면 띄워 둔 무대에서 눌러도 만들 수 없다는 알림이 뜨고 버튼이 사라진다. API 를 직접 불러도 503 switch_off 다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const token = await signInWithGold(page, 4);
  await page.goto("/");
  await openCoordi(page);
  await expect(stageButton(page)).toHaveCount(1);
  await expect(stageButton(page)).toBeVisible();

  try {
    expect(ops("switch", "generate_look", "off", "--reason", "e2e D6")).toContain(
      "기능 스위치 generate_look: 끔",
    );
    await stageButton(page).click();
    await expect(toast(page)).toHaveText(SWITCH_OFF_MESSAGE);
    await expect(stageButton(page)).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: "완성 룩 만들기" })).toHaveCount(0);

    await page.getByRole("tab", { name: "홈" }).click();
    await openCoordi(page);
    await expect(page.getByRole("button", { name: "옷 목록 크게 올리기" })).toBeVisible();
    await expect(stageButton(page)).toHaveCount(0);

    const consent = await page.request.get(`${API_URL}/v1/consents/generation-transfer`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const { currentVersion } = (await consent.json()) as { currentVersion: number };
    const direct = await page.request.post(`${API_URL}/v1/generation-jobs`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        requestId: `e2e-${crypto.randomUUID()}`,
        manifest: {
          twin: { preset: "harin", version: 1 },
          items: [
            {
              id: `s:${COAT.key}`,
              name: COAT.name,
              category: COAT.category,
              closet: null,
              imageHash: "",
            },
          ],
          promptVersion: 1,
        },
        consentVersion: currentVersion,
        payWith: "gold",
      },
    });
    expect(direct.status()).toBe(503);
    expect(await direct.json()).toEqual({ error: "switch_off" });
    expect(
      sql(
        "SELECT count(*) FROM moderation_events WHERE switch_key = 'generate_look' AND reason = 'e2e D6' AND NOT enabled",
      ),
    ).toBe("1");
  } finally {
    ops("switch", "generate_look", "on", "--reason", "e2e D6 되돌리기");
  }
  await page.getByRole("tab", { name: "홈" }).click();
  await openCoordi(page);
  await expect(stageButton(page)).toBeVisible();
});
