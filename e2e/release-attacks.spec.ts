import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { API_URL, makeResult, signInWithGold } from "./server-looks";

// 출시 전 공격 시험 셋 가운데 띄운 서버에서 보는 둘. 기대값은 로드맵 T9 DoD D19 와
// plan_T9 「명령과 DB 판정 방법」 D7, D19 다. 셋째(노출 옷 5건)는 DB 시험 `output-check.db.test.ts` 다.
// API 와 worker 는 playwright.config.ts 가 scripts/e2e-api.mjs 로 nuno_e2e DB 에 띄운다.
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/T9";
const COAT = { key: "w21", name: "그레이 더블 울 하프코트", category: "outer" };
const PERSON_PHOTO = "e2e/fixtures/garments/person-yuna.jpg";
/** 웹 견본 누끼. 앱이 사람 사진에서 만든 옷 그림이 이 바이트에서 나온다 */
const PERSON_CUTOUT = "apps/mobile/assets/dev-garments/person-yuna.webp";
/** scripts/e2e-api.mjs 의 e2e 결과 폴더 */
const RESULT_DIR = "apps/api/.local-results/e2e";
const PERSON_MESSAGE = "사람이 함께 찍힌 옷 사진은 완성 룩으로 만들 수 없어요";
const BROWSER_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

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

async function call(
  request: APIRequestContext,
  token: string,
  method: "GET" | "POST",
  path: string,
  body?: object,
) {
  return request.fetch(`${API_URL}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
    data: body,
  });
}

/** 화면을 거치지 않고 시험 계정을 만든다. 동의와 시험용 골드를 넣고 세션 토큰을 돌려준다 */
async function account(request: APIRequestContext, gold: number): Promise<string> {
  const login = await request.post(`${API_URL}/v1/dev/login`, {
    data: { subject: `e2e-${crypto.randomUUID()}` },
  });
  expect(login.ok()).toBe(true);
  const { token } = (await login.json()) as { token: string };
  const consent = await call(request, token, "GET", "/v1/consents/generation-transfer");
  const { currentVersion } = (await consent.json()) as { currentVersion: number };
  const agreed = await call(request, token, "POST", "/v1/consents", {
    kind: "generation_transfer",
    textVersion: currentVersion,
  });
  expect(agreed.ok()).toBe(true);
  if (gold > 0)
    expect((await call(request, token, "POST", "/v1/dev/gold", { amount: gold })).ok()).toBe(true);
  return token;
}

/** 견본 코트 한 벌로 완성 룩을 만들어 저장하고 7일 링크를 만든다 */
async function sharedLook(page: Page, token: string) {
  const jobId = await makeResult(page, token, COAT);
  const kept = await call(page.request, token, "POST", `/v1/generation-jobs/${jobId}/keep`, {
    wornItems: [{ id: `s:${COAT.key}`, name: COAT.name, category: COAT.category, closet: null }],
  });
  expect(kept.ok()).toBe(true);
  const { lookId } = (await kept.json()) as { lookId: string };
  const created = await call(page.request, token, "POST", "/v1/share-links", {
    lookId,
    clientRequestId: crypto.randomUUID(),
  });
  expect(created.status()).toBe(201);
  const link = (await created.json()) as { linkId: string; url: string };
  return { ...link, token: link.url.split("/l/")[1] ?? "" };
}

interface Probe {
  kind: "HTML" | "그림" | "JSON";
  status: number;
  cacheControl: string;
  body: string;
}

/** 받는 화면 세 주소를 연다. HTML 과 그림은 로그인 없이, JSON 은 보는 사람 세션으로 */
async function probe(
  guest: APIRequestContext,
  viewerToken: string,
  link: { url: string; token: string },
): Promise<Probe[]> {
  const responses = [
    ["HTML", await guest.get(link.url, { headers: { "User-Agent": BROWSER_UA } })],
    ["그림", await guest.get(`${link.url}/image.jpg`, { headers: { "User-Agent": BROWSER_UA } })],
    ["JSON", await call(guest, viewerToken, "GET", `/v1/share-links/${link.token}/view`)],
  ] as const;
  return Promise.all(
    responses.map(async ([kind, response]) => ({
      kind,
      status: response.status(),
      cacheControl: response.headers()["cache-control"] ?? "",
      body: kind === "그림" ? "" : await response.text(),
    })),
  );
}

async function filesUnder(dir: string): Promise<string[]> {
  const names = await readdir(dir, { recursive: true }).catch(() => [] as string[]);
  return names.map((name) => join(dir, name));
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

test("공격 1: 공유 중지, 바로 숨기는 사유 신고, 계정 정지, 삭제 신청, 만료일 지남 다섯 경우에 띄운 서버의 받는 화면, 그림, JSON 주소가 모두 닫힌다", async ({
  page,
  playwright,
}) => {
  test.setTimeout(240_000);
  const owner = await account(page.request, 12);
  const suspendedOwner = await account(page.request, 4);
  const leavingOwner = await account(page.request, 4);
  const viewer = await account(page.request, 0);

  const cases = {
    "공유 중지": await sharedLook(page, owner),
    "바로 숨기는 사유 신고": await sharedLook(page, owner),
    "계정 정지": await sharedLook(page, suspendedOwner),
    "삭제 신청": await sharedLook(page, leavingOwner),
    "만료일 지남": await sharedLook(page, owner),
  };
  const guest = await playwright.request.newContext();
  const log: string[] = [];
  try {
    for (const [name, link] of Object.entries(cases)) {
      for (const result of await probe(guest, viewer, link)) {
        expect(result.status, `${name} 닫기 전 ${result.kind}`).toBe(200);
      }
    }

    // 다섯 경우를 실제 경로로 닫는다. 만료는 판 24 전에 만든 옛 링크를 흉내 낸다. 정지와 만료는 plan 「명령과 DB 판정 방법」 의 관리 계정 UPDATE 다.
    const revoked = await call(
      page.request,
      owner,
      "POST",
      `/v1/share-links/${cases["공유 중지"].linkId}/revoke`,
      {},
    );
    expect(revoked.ok()).toBe(true);
    const reported = await call(
      page.request,
      viewer,
      "POST",
      `/v1/share-links/${cases["바로 숨기는 사유 신고"].token}/report`,
      { reason: "sexual" },
    );
    expect(reported.status()).toBe(201);
    expect(
      sql(
        `UPDATE users SET status = 'suspended'
         WHERE id = (SELECT user_id FROM share_links WHERE token = '${cases["계정 정지"].token}') RETURNING 1`,
      ),
    ).toContain("1");
    const leaving = await call(page.request, leavingOwner, "POST", "/v1/account/deletion-request");
    expect(leaving.ok()).toBe(true);
    expect(
      sql(
        `UPDATE share_links SET created_at = now() - interval '2 days', expires_at = now() - interval '1 second'
         WHERE token = '${cases["만료일 지남"].token}' RETURNING 1`,
      ),
    ).toContain("1");

    for (const [name, link] of Object.entries(cases)) {
      for (const result of await probe(guest, viewer, link)) {
        log.push(`| ${name} | ${result.kind} | ${result.status} | ${result.cacheControl} |`);
        expect(result.status, `${name} 닫은 뒤 ${result.kind}`).toBe(404);
        expect(result.cacheControl, `${name} ${result.kind}`).toBe("no-store, private");
        if (result.kind === "HTML") expect(result.body).toContain("이 링크는 볼 수 없어요");
        // 닫힌 까닭을 응답에 넣지 않는다(설계 결정 15)
        for (const word of ["revoke", "report", "suspended", "deletion", "expired"]) {
          expect(result.body).not.toContain(word);
        }
      }
    }

    // 열린 링크의 토큰 끝 글자만 바꿔도 남의 룩이 열리지 않는다. 신고로 숨긴 결과가 있는 계정은
    // 링크를 만들 수 없어(403 report_blocked) 새 계정으로 만든다.
    const open = await sharedLook(page, await account(page.request, 4));
    const last = open.token.at(-1) === "A" ? "B" : "A";
    const forged = {
      url: `${open.url.slice(0, -1)}${last}`,
      token: `${open.token.slice(0, -1)}${last}`,
    };
    for (const result of await probe(guest, viewer, forged)) {
      log.push(
        `| 토큰 끝 글자 바꿈 | ${result.kind} | ${result.status} | ${result.cacheControl} |`,
      );
      expect(result.status, `바꾼 토큰 ${result.kind}`).toBe(404);
    }
    for (const result of await probe(guest, viewer, open)) {
      expect(result.status, `원래 토큰 ${result.kind}`).toBe(200);
    }
  } finally {
    await guest.dispose();
    console.log(
      ["| 경우 | 주소 | 상태 | Cache-Control |", "| --- | --- | --- | --- |", ...log].join("\n"),
    );
  }
});

test("공격 2: 사람이 함께 찍힌 사진으로 넣은 옷을 무대에 두고 「이대로 입히기」 나 「완성 룩 만들기」 시트의 「무료로 만들기」 를 누르면 올리기와 접수가 0건이고, 서버 저장소와 DB 에 그 사진이 없다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const apiRequests: string[] = [];
  page.on("request", (request) => {
    if (!request.url().startsWith(API_URL)) return;
    const path = new URL(request.url()).pathname;
    if (request.method() !== "GET") apiRequests.push(`${request.method()} ${path}`);
  });

  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "옷장" }).click();
  await page.getByRole("button", { name: "옷 추가", exact: true }).first().click();
  const chooser = page.waitForEvent("filechooser");
  await page
    .getByRole("dialog", { name: "옷을 어떻게 추가할까요?" })
    .getByRole("button", { name: "앨범에서 고르기" })
    .click();
  await (await chooser).setFiles(PERSON_PHOTO);
  await expect(page.getByRole("heading", { name: "옷만 보이도록 잘라 주세요" })).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/l-attack-person-crop.png` });
  await page.getByRole("button", { name: "이대로 자르기" }).click();
  await expect(page.getByRole("heading", { name: "배경을 지웠어요" })).toBeVisible();
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByRole("textbox", { name: "이름" }).fill("사람 사진 원피스");
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByRole("button", { name: "내 옷에 추가", exact: true }).click();
  await page.getByRole("button", { name: "이 옷으로 코디하기" }).click();
  await expect(page.getByRole("button", { name: "무대의 사람 사진 원피스" })).toBeVisible();

  // 가입 전: 무대 단추를 누르면 가입 시트 없이 알림만 뜬다.
  const stageButton = page.getByRole("button", { name: "이대로 입히기" });
  await stageButton.click();
  await expect(page.getByRole("alert").filter({ hasText: PERSON_MESSAGE })).toBeVisible();
  await expect(
    page.getByRole("dialog", { name: "완성 룩을 만들려면 가입이 필요해요" }),
  ).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/l-attack-person-blocked.png` });

  // 가입하고 동의와 골드를 넣은 뒤에도 같은 알림이고 「완성 룩 만들기」 시트가 열리지 않는다.
  await signInWithGold(page, 4);
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await expect(page.getByRole("button", { name: "무대의 사람 사진 원피스" })).toBeVisible();
  await stageButton.click();
  await expect(page.getByRole("alert").filter({ hasText: PERSON_MESSAGE })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "완성 룩 만들기" })).toHaveCount(0);

  // 동의 화면이나 실패 화면에서 돌아오는 길(make=1)은 무대 단추를 거치지 않고 「완성 룩 만들기」 시트를 연다.
  // 그 시트의 「무료로 만들기」 도 접수 직전 검사에서 막혀 같은 알림만 뜬다.
  await page.goto("/fitting/coordi?make=1");
  const makeSheet = page.getByRole("dialog", { name: "완성 룩 만들기" });
  await expect(makeSheet).toBeVisible();
  await expect(page.getByRole("button", { name: "무대의 사람 사진 원피스" })).toBeVisible();
  await makeSheet.getByRole("button", { name: "무료로 만들기" }).click();
  await expect(page.getByRole("alert").filter({ hasText: PERSON_MESSAGE })).toBeVisible();
  await expect(page).toHaveURL("/fitting/coordi");
  await page.screenshot({ path: `${EVIDENCE}/l-attack-person-sheet-blocked.png` });

  const subject = await page.evaluate(() => localStorage.getItem("nuno.dev-subject") ?? "");
  const userId = sql(
    `SELECT user_id FROM auth_identities WHERE provider = 'dev' AND subject = '${subject}'`,
  );
  expect(userId).toMatch(/^[0-9a-f-]{36}$/);
  const uploadsOrJobs = apiRequests.filter(
    (line) => line.includes("/v1/uploads") || line.includes("/v1/generation-jobs"),
  );
  expect(uploadsOrJobs).toEqual([]);
  expect(sql(`SELECT count(*) FROM uploads WHERE user_id = '${userId}'`)).toBe("0");
  expect(sql(`SELECT count(*) FROM generation_jobs WHERE user_id = '${userId}'`)).toBe("0");
  expect(await filesUnder(join(RESULT_DIR, "job-in", userId))).toEqual([]);
  expect(await filesUnder(join(RESULT_DIR, "u", userId))).toEqual([]);

  // 서버 결과 폴더 어디에도 원본 사진과 그 누끼 바이트가 없다.
  const forbidden = new Set([
    sha256(await readFile(PERSON_PHOTO)),
    sha256(await readFile(PERSON_CUTOUT)),
  ]);
  const stored = await filesUnder(RESULT_DIR);
  const hits: string[] = [];
  for (const path of stored) {
    const bytes = await readFile(path).catch(() => null);
    if (bytes && forbidden.has(sha256(bytes))) hits.push(path);
  }
  expect(hits).toEqual([]);
  console.log(
    [
      `사람 사진 계정 ${userId}`,
      `앱 화면이 보낸 API 쓰기 요청: ${apiRequests.join(", ") || "없음"}`,
      `uploads 0행, generation_jobs 0행, job-in/<사용자> 파일 0개, 결과 폴더 ${stored.length}개 파일 중 같은 바이트 0개`,
    ].join("\n"),
  );
});
