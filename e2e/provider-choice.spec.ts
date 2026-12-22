import { writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

// 설정 「시험 도구」 의 「생성 공급사」 와 완성 룩 화면의 공급사 표시(시험 빌드).
// e2e 서버에는 공급사 키가 없다. 실제 공급사 줄은 「API 키 미등록」 으로 보이고 눌리지 않으며, 가짜 공급사만 고를 수 있다.
// 기대값은 plan_T6 「실제 공급사 연결」 의 완료 기준 문장과 와이어프레임 v34 「생성 공급사」 시트 문구(plan_W4D 결정 9)다.
test.use({ viewport: { width: 390, height: 844 } });

const sheet = (page: Page) => page.getByRole("dialog", { name: "생성 공급사" });

test("P1, P2: 「생성 공급사」 시트는 공급사마다 한 장 값과 키 상태를 보이고, 키 없는 공급사는 고를 수 없다", async ({
  page,
}) => {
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
  await page.getByRole("button", { name: "뒤로" }).click();

  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "설정" }).click();
  const row = page.getByRole("button", { name: /^생성 공급사/ });
  await expect(row).toContainText("개발 서버 가짜 공급사");
  await row.click();

  await expect(sheet(page)).toContainText("「이대로 입히기」 로 완성 룩을 만들 AI 업체를 골라요");
  const fake = sheet(page).getByRole("radio", { name: "개발 서버 가짜 공급사" });
  await expect(fake).toHaveAttribute("aria-checked", "true");

  const seedream = sheet(page).getByRole("radio", { name: "BytePlus Seedream" });
  await expect(seedream).toContainText("한 장 약 63원, API 키 미등록");
  await expect(seedream).toHaveAttribute("aria-disabled", "true");
  // GPT Image 는 모델마다 한 줄이고, 기본 모델 2.5 가 2.6 위에 온다.
  const gpt25 = sheet(page).getByRole("radio", { name: "OpenAI GPT-Image 2.5", exact: true });
  const layout = sheet(page).getByRole("radio", {
    name: "OpenAI GPT-Image 2.5 무대 그림 함께",
    exact: true,
  });
  const gpt26 = sheet(page).getByRole("radio", { name: "OpenAI GPT-Image 2.6", exact: true });
  await expect(gpt25).toContainText("한 장 약 84원, API 키 미등록");
  await expect(gpt26).toContainText("한 장 약 126원, API 키 미등록");
  await expect(layout).toContainText("한 장 약 98원, API 키 미등록");
  await expect(layout).toHaveAttribute("aria-disabled", "true");
  const [box25, boxLayout, box26] = await Promise.all([
    gpt25.boundingBox(),
    layout.boundingBox(),
    gpt26.boundingBox(),
  ]);
  if (!box25 || !boxLayout || !box26) throw new Error("OpenAI 줄 자리를 읽지 못했다");
  expect(box25.y).toBeLessThan(boxLayout.y);
  expect(boxLayout.y).toBeLessThan(box26.y);
  await page.screenshot({ path: "docs/plans/evidence/TP4/P6-provider-sheet.png" });
  await expect(sheet(page).getByRole("radio", { name: "FASHN" })).toContainText("API 키 미등록");
  await expect(sheet(page).getByRole("radio", { name: "Google Gemini" })).toContainText(
    "개발 시험 전용",
  );

  // 키 없는 줄을 눌러도 고른 것이 바뀌지 않고 시트가 남는다.
  await seedream.click({ force: true });
  await expect(sheet(page)).toBeVisible();
  await expect(fake).toHaveAttribute("aria-checked", "true");

  await fake.click();
  await expect(page.getByText("다음 완성 룩부터 개발 서버 가짜 공급사로 만들어요")).toBeVisible();
  await expect(sheet(page)).toHaveCount(0);
  await expect(row).toContainText("개발 서버 가짜 공급사");
});

test("추천 코디 그대로 만들면 착장 사진과 함께, 트윈 기본 사진과 같은 틀에 옷 그림을 겹친 그림을 올린다", async ({
  page,
}) => {
  const uploaded = new Map<string, Buffer>();
  let preview: { uploadId: string; layoutUploadId?: string } | undefined;
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    const body = request.postDataBuffer();
    if (request.method() === "PUT" && path.startsWith("/v1/uploads/") && body) {
      uploaded.set(path.split("/").at(-1) ?? "", body);
    }
    if (request.method() === "POST" && path === "/v1/generation-jobs" && body) {
      preview = (JSON.parse(body.toString()) as { manifest: { stagePreview?: typeof preview } })
        .manifest.stagePreview;
    }
  });
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("button", { name: "이대로 입히기" }).click();
  await page
    .getByRole("dialog", { name: "완성 룩을 만들려면 가입이 필요해요" })
    .getByRole("button", { name: "시험 계정으로 계속하기" })
    .click();
  await page.getByRole("button", { name: "모두 동의하기" }).click();
  await page.getByRole("button", { name: "동의하고 만들기" }).click();
  await page
    .getByRole("dialog", { name: "완성 룩 만들기" })
    .getByRole("button", { name: "무료로 만들기" })
    .click();
  await expect(page.getByText("AI로 만든 이미지", { exact: true })).toBeVisible({
    timeout: 20_000,
  });

  const look = uploaded.get(preview?.uploadId ?? "");
  const layout = uploaded.get(preview?.layoutUploadId ?? "");
  if (!look || !layout) throw new Error("착장 사진이나 옷 그림을 겹친 그림을 올리지 않았다");
  expect(layout.equals(look)).toBe(false);
  const evidence = new URL("../docs/plans/evidence/TP4/", import.meta.url);
  await writeFile(new URL("P3-layout-recommended.jpg", evidence), layout);
  // 프리셋 기본 사진(base.jpg)은 900x1205 다. 그림은 브라우저가 풀어 잰다.
  const size = await page.evaluate(
    async (src) => {
      const image = new (
        globalThis as unknown as {
          Image: new () => {
            src: string;
            decode(): Promise<void>;
            naturalWidth: number;
            naturalHeight: number;
          };
        }
      ).Image();
      image.src = src;
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    },
    `data:image/jpeg;base64,${layout.toString("base64")}`,
  );
  expect(size).toEqual([900, 1205]);
});

test("P3: 가짜 공급사로 만든 완성 룩 사진 아래에는 「AI로 만든 이미지」 한 줄만 있고 생성 공급사 줄과 「AI 생성」 딱지가 없다", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("button", { name: "이대로 입히기" }).click();
  await page
    .getByRole("dialog", { name: "완성 룩을 만들려면 가입이 필요해요" })
    .getByRole("button", { name: "시험 계정으로 계속하기" })
    .click();
  await page.getByRole("button", { name: "모두 동의하기" }).click();
  await page.getByRole("button", { name: "동의하고 만들기" }).click();
  await page
    .getByRole("dialog", { name: "완성 룩 만들기" })
    .getByRole("button", { name: "무료로 만들기" })
    .click();
  await expect(page.getByText("AI로 만든 이미지", { exact: true })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText(/^생성 공급사:/)).toHaveCount(0);
  await expect(page.getByText("AI 생성", { exact: true })).toHaveCount(0);
});
