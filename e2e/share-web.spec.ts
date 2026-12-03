import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { API_URL, makeResult, signInWithGold } from "./server-looks";

// 로그인 없는 브라우저로 여는 공유 링크 받는 화면(API 서버 /l/<토큰>).
// 기대값은 로드맵 T9 DoD D3, D5, D7, D20 과 plan_T9 「화면 테스트 시나리오」 D3, D5, 설계 결정 14~19 다.
// 링크와 저장한 룩은 앱과 같은 주소로 API 에서 만든다. 만료는 plan 「명령과 DB 판정 방법」 의 SQL 로 만든다.
test.use({ viewport: { width: 390, height: 844 } });

const COAT = { key: "w21", name: "그레이 더블 울 하프코트", category: "outer" };
const SKIRT = { key: "w14", name: "블랙 프레피 플리츠 초미니", category: "bottom" };
const EVIDENCE = "docs/plans/evidence/T9";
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

async function call<T>(page: Page, token: string, path: string, body?: object): Promise<T> {
  const response = await page.request.fetch(`${API_URL}${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}` },
    data: body,
  });
  expect(response.ok(), `${path} ${response.status()}`).toBe(true);
  return (await response.json()) as T;
}

/** 두 벌을 입은 완성 룩을 저장하고 공유 링크를 만든다 */
async function sharedLook(page: Page, token: string) {
  const jobId = await makeResult(page, token, COAT);
  const { lookId } = await call<{ lookId: string }>(
    page,
    token,
    `/v1/generation-jobs/${jobId}/keep`,
    {
      wornItems: [COAT, SKIRT].map((wear) => ({
        id: `s:${wear.key}`,
        name: wear.name,
        category: wear.category,
        closet: null,
      })),
    },
  );
  const link = await call<{ linkId: string; url: string; expiresAt: string | null }>(
    page,
    token,
    "/v1/share-links",
    { lookId, clientRequestId: crypto.randomUUID() },
  );
  return { ...link, lookId, token: link.url.split("/l/")[1] ?? "" };
}

const openCount = (linkId: string) =>
  Number(sql(`SELECT open_count FROM share_links WHERE id = '${linkId}'`));

test("D5, D3: 로그인 없는 브라우저로 링크를 열면 입은 옷과 맨 아래 작은 글자 「AI로 만든 이미지」, 「신고」 가 보이고, 그림 밖 딱지, 만료일, 차단 버튼, 프로필 링크가 없으며 조회 수가 1 오른다", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const token = await signInWithGold(page, 4);
  const link = await sharedLook(page, token);
  expect(link.url).toBe(`${API_URL}/l/${link.token}`);
  expect(openCount(link.linkId)).toBe(0);

  const anon = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: BROWSER_UA,
  });
  const guest = await anon.newPage();
  try {
    const response = await guest.goto(link.url);
    expect(response?.status()).toBe(200);
    expect(response?.headers()["cache-control"]).toBe("no-store, private");

    await expect(
      guest.getByRole("heading", { name: `${COAT.name}와 ${SKIRT.name}` }),
    ).toBeVisible();
    expect(link.expiresAt).toBeNull();
    await expect(guest.getByText(/만료/)).toHaveCount(0);
    const worn = guest.getByLabel("입은 옷");
    await expect(worn.getByText(COAT.name)).toBeVisible();
    await expect(worn.getByText("아우터")).toBeVisible();
    await expect(worn.getByText(SKIRT.name)).toBeVisible();
    await expect(worn.getByText("하의")).toBeVisible();
    await expect(guest.getByRole("link", { name: "NUNO 에서 나도 입어 보기" })).toBeVisible();
    // 맨 아래 작은 글자 「AI로 만든 이미지」 와 「신고」 링크. 「NUNO 에서 나도 입어 보기」 보다 아래다.
    const note = guest.getByText("AI로 만든 이미지", { exact: true });
    const report = guest.getByRole("link", { name: "신고", exact: true });
    await expect(note).toBeVisible();
    await expect(report).toBeVisible();
    const introBox = await guest.getByRole("link", { name: "NUNO 에서 나도 입어 보기" }).boundingBox();
    const reportBox = await report.boundingBox();
    expect(introBox && reportBox && reportBox.y > introBox.y + introBox.height).toBe(true);
    expect(
      await note.evaluate(
        (el) => (globalThis as unknown as { getComputedStyle(e: unknown): { fontSize: string } })
          .getComputedStyle(el).fontSize,
      ),
    ).toBe("12px");

    // 차단 버튼과 프로필로 가는 링크가 없다. 링크는 버튼 하나와 「신고」 뿐이다.
    await expect(guest.getByText("차단")).toHaveCount(0);
    await expect(guest.getByRole("button")).toHaveCount(0);
    await expect(guest.getByRole("link")).toHaveCount(2);
    const hrefs: string[] = [];
    for (const link of await guest.getByRole("link").all()) {
      hrefs.push((await link.getAttribute("href")) ?? "");
    }
    expect(hrefs.some((href) => /profile|\/u\//i.test(href))).toBe(false);

    // 그림 밖에 따로 얹은 딱지는 없다. 표시는 사본 그림 바이트 안에만 있다.
    const photo = guest.getByRole("img", { name: /^AI 생성 완성 룩/ });
    await expect(photo).toBeVisible();
    await expect
      .poll(() =>
        photo.evaluate((img) => (img as unknown as { naturalWidth: number }).naturalWidth),
      )
      .toBeGreaterThan(0);
    await expect(guest.getByText("AI 생성", { exact: true })).toHaveCount(0);
    await guest.screenshot({ path: `${EVIDENCE}/c-share-web-page.png`, fullPage: true });
    await guest.screenshot({ path: "docs/plans/evidence/UX2/x8-share-web-page.png", fullPage: true });

    // 그림 주소의 바이트에도 「AI 생성」 이 얹혀 있다. 원본(앱이 받는 서명 주소)과 왼쪽 위 화소가 다르고 가운데는 거의 같다.
    const { links } = await call<{
      links: { linkId: string; imageUrl: string; openCount: number }[];
    }>(page, token, "/v1/share-links");
    const listed = links.find((row) => row.linkId === link.linkId);
    if (!listed) throw new Error("목록에 링크가 없다");
    const diff = await guest.evaluate(
      async ([copyUrl, originalUrl]) => {
        // e2e 타입 설정에는 DOM 이 없어 쓰는 칸만 적는다.
        interface Img {
          naturalWidth: number;
          naturalHeight: number;
          src: string;
          onload: (() => void) | null;
          onerror: ((error: unknown) => void) | null;
        }
        interface Pixels {
          width: number;
          height: number;
          data: Uint8ClampedArray;
        }
        interface Canvas {
          width: number;
          height: number;
          getContext(kind: "2d"): {
            drawImage(img: Img, x: number, y: number): void;
            getImageData(x: number, y: number, w: number, h: number): Pixels;
          } | null;
        }
        const dom = globalThis as unknown as {
          Image: new () => Img;
          document: { createElement(tag: "canvas"): Canvas };
        };
        const load = (src: string) =>
          new Promise<Img>((resolve, reject) => {
            const img = new dom.Image();
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = src;
          });
        const [copy, original] = await Promise.all([load(copyUrl), load(originalUrl)]);
        const pixels = (img: Img) => {
          const canvas = dom.document.createElement("canvas");
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          const context = canvas.getContext("2d");
          if (!context) throw new Error("캔버스가 없다");
          context.drawImage(img, 0, 0);
          return context.getImageData(0, 0, canvas.width, canvas.height);
        };
        const a = pixels(copy);
        const b = pixels(original);
        const meanDiff = (x0: number, y0: number, x1: number, y1: number) => {
          let sum = 0;
          let count = 0;
          for (let y = y0; y < y1; y += 1) {
            for (let x = x0; x < x1; x += 1) {
              const i = (y * a.width + x) * 4;
              for (let c = 0; c < 3; c += 1)
                sum += Math.abs((a.data[i + c] ?? 0) - (b.data[i + c] ?? 0));
              count += 3;
            }
          }
          return sum / count;
        };
        const w = a.width;
        const h = a.height;
        return {
          sameSize: a.width === b.width && a.height === b.height,
          corner: meanDiff(
            Math.round(w * 0.03),
            Math.round(w * 0.03),
            Math.round(w * 0.03) + 140,
            Math.round(w * 0.03) + 44,
          ),
          center: meanDiff(
            Math.round(w * 0.4),
            Math.round(h * 0.4),
            Math.round(w * 0.6),
            Math.round(h * 0.6),
          ),
        };
      },
      [`${link.url}/image.jpg`, listed.imageUrl] as const,
    );
    expect(diff.sameSize).toBe(true);
    expect(diff.corner).toBeGreaterThan(20);
    expect(diff.center).toBeLessThan(6);

    // 사람이 한 번 열어 조회 수 1. 그림 주소, 미리보기 봇의 HTML 은 세지 않는다.
    expect(openCount(link.linkId)).toBe(1);
    expect((await anon.request.get(`${link.url}/image.jpg`)).status()).toBe(200);
    for (const userAgent of [
      "facebookexternalhit/1.1",
      "Mozilla/5.0 (compatible; kakaotalk-scrap/1.0)",
    ]) {
      expect(
        (await anon.request.get(link.url, { headers: { "User-Agent": userAgent } })).status(),
      ).toBe(200);
    }
    expect(openCount(link.linkId)).toBe(1);
    const relisted = await call<{ links: { linkId: string; openCount: number }[] }>(
      page,
      token,
      "/v1/share-links",
    );
    expect(relisted.links.find((row) => row.linkId === link.linkId)?.openCount).toBe(1);

    // 맨 아래 「신고」 로 웹 신고 양식을 열어 「기타」 로 보낸다. 신고자는 비고 출처는 web 이다.
    await guest.getByRole("link", { name: "신고", exact: true }).click();
    await expect(guest.getByRole("heading", { name: "신고하기" })).toBeVisible();
    await guest.getByRole("radio", { name: "기타" }).check();
    await guest.getByRole("button", { name: "신고 보내기" }).click();
    await expect(
      guest.getByRole("heading", { name: "신고를 보냈어요. 사람이 확인해요" }),
    ).toBeVisible();
    await guest.screenshot({ path: `${EVIDENCE}/c-share-web-report-done.png`, fullPage: true });
    expect(
      sql(
        `SELECT count(*) || ',' || count(*) FILTER (WHERE r.reporter_id IS NULL AND r.source = 'web')
         FROM reports r JOIN share_links s ON s.result_id = r.target_result_id WHERE s.id = '${link.linkId}'`,
      ),
    ).toBe("1,1");
    // 웹 신고는 바로 숨기지 않아 받는 화면은 열린 채다.
    expect((await anon.request.get(link.url)).status()).toBe(200);
  } finally {
    await anon.close();
  }
});

test("D7, D20: 공유 중지한 링크와 만료일이 지난 링크는 받는 화면이 「이 링크는 볼 수 없어요」 이고 그림 주소도 404 다", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const token = await signInWithGold(page, 8);
  const revoked = await sharedLook(page, token);
  const expired = await sharedLook(page, token);

  const anon = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: BROWSER_UA,
  });
  const guest = await anon.newPage();
  try {
    for (const link of [revoked, expired]) {
      expect((await anon.request.get(link.url)).status()).toBe(200);
      expect((await anon.request.get(`${link.url}/image.jpg`)).status()).toBe(200);
    }

    await call(page, token, `/v1/share-links/${revoked.linkId}/revoke`, {});
    expect(
      sql(
        `UPDATE share_links SET created_at = now() - interval '2 days', expires_at = now() - interval '1 second'
         WHERE token = '${expired.token}' RETURNING 1`,
      ),
    ).toContain("1");

    for (const link of [revoked, expired]) {
      const response = await guest.goto(link.url);
      expect(response?.status()).toBe(404);
      expect(response?.headers()["cache-control"]).toBe("no-store, private");
      await expect(guest.getByRole("heading", { name: "이 링크는 볼 수 없어요" })).toBeVisible();
      await expect(guest.getByText("기간이 지났거나 만든 사람이 공유를 중지했어요.")).toBeVisible();
      const image = await anon.request.get(`${link.url}/image.jpg`);
      expect(image.status()).toBe(404);
      expect(image.headers()["cache-control"]).toBe("no-store, private");
    }
    await guest.screenshot({ path: `${EVIDENCE}/c-share-web-closed.png`, fullPage: true });
  } finally {
    await anon.close();
  }
});
