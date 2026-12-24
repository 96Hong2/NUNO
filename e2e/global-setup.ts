import { chromium, type FullConfig, type Page } from "@playwright/test";

// 첫 화면을 한 번 열어 Metro 가 웹 번들을 미리 만들게 한다. 시험마다 번들을 기다리지 않는다.
// 번들 응답이 오류(문법 오류 등은 Metro 가 500 으로 준다)이거나 첫 화면에서 오류가 나면
// 첫 화면을 기다리지 않고 그 오류로 바로 실패한다. 원인 글은 [WebServer] 로그에도 남는다.
/**
 * 화면이 쓸 때 따로 받는 코드(「완성 룩 만들기」 무대 그림 등)도 미리 묶는다. 처음 묶는 데 5초 가까이 걸려,
 * 그 코드를 처음 쓰는 시험이 기다리는 시간을 넘긴다. 주소는 첫 번들 안에 적혀 있다.
 */
async function bundleLazyScreens(page: Page, baseURL: string): Promise<void> {
  const entry = await page.locator('script[src*=".bundle"]').first().getAttribute("src");
  if (!entry) throw new Error("첫 화면에 번들 주소가 없다");
  const code = await (await page.request.get(new URL(entry, baseURL).href)).text();
  const lazy = new Set(code.match(/\/apps\/mobile\/[^"?]+\.bundle\?[^"]*modulesOnly=true[^"]*/g));
  if (lazy.size === 0) throw new Error("첫 번들에서 따로 받는 코드의 주소를 찾지 못했다");
  for (const path of lazy) {
    const response = await page.request.get(new URL(path, baseURL).href, { timeout: 120_000 });
    if (!response.ok()) throw new Error(`번들 응답 ${response.status()}: ${path}`);
  }
}

export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0]?.use.baseURL;
  if (!baseURL) throw new Error("playwright.config.ts 의 use.baseURL 이 없다");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const pageError = new Promise<never>((_, reject) => {
      page.on("pageerror", (error) => reject(new Error(`첫 화면 오류: ${error.message}`)));
      page.on("response", (response) => {
        if (response.url().includes(".bundle") && response.status() >= 400) {
          reject(new Error(`번들 응답 ${response.status()}: ${response.url()}`));
        }
      });
    });
    // 첫 화면이 뜬 뒤 나는 오류는 각 시험이 본다. 여기서는 처리하지 않은 거부로 남기지 않는다.
    pageError.catch(() => undefined);
    await Promise.race([
      (async () => {
        await page.goto(baseURL, { timeout: 120_000 });
        // 빈 브라우저라 첫 화면은 간편 가입 화면이다.
        await page.getByRole("button", { name: "카카오로 시작하기" }).waitFor({ timeout: 120_000 });
        await bundleLazyScreens(page, baseURL);
      })(),
      pageError,
    ]);
  } finally {
    await browser.close();
  }
}
