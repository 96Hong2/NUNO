import { mkdirSync, readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  adjustStage,
  measureMaskedExposure,
  settleStage,
  wearBodyFitOutfit,
} from "./body-fit-stage";
import { decodePng } from "./png-pixels";
import { API_URL, keepResult, lookbookWith, makeResult, signInWithGold } from "./server-looks";

// 무대 그리기 손보기. 기대값은 plan_UX7 DoD(리뷰 반영)에서 가져온다.
// 자리 기준은 그 트윈 landmarks.json 몸 점을 화면의 사진 자리로 옮긴 값이고, 값은 사진 높이와 폭 비율이다.
// 「고치기 전」 값은 고치기 전 main 에서 이 파일의 같은 재기로 잰 값이다(plan_UX7 「착수 측정」).
const EVIDENCE = "docs/plans/evidence/UX7";
const FIXTURES = "e2e/fixtures/garments";

test.use({ viewport: { width: 402, height: 874 } });
test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

interface PhotoRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 고치기 전 「크림 퍼 장갑」 상자 */
const GLOVES_BEFORE: Record<string, PhotoRect> = {
  harin: { x: 0.4125, y: 0.4471, width: 0.1653, height: 0.1 },
  moa: { x: 0.4184, y: 0.4657, width: 0.1653, height: 0.1 },
};
/** 고치기 전 레깅스 한 벌 무대: 두 무릎 사이 띠, 골반 아래 다리 띠, 허리와 골반 띠의 비치는 몸 비율 */
const LEGGINGS_BEFORE = {
  w38: { inner: 0.1974, legs: 0.3034, upper: 0.3148 },
  w43: { inner: 0.1785, legs: 0.3261, upper: 0.335 },
} as const;
/** 고치기 전 T15 옷 다섯 벌 무대의 다리 띠 비율 */
const OUTFIT_LEGS_BEFORE = 0.1283;
/** 고치기 전 넓은 하의 상자 */
const WIDE_BEFORE: readonly (readonly [string, PhotoRect])[] = [
  ["아이보리 퍼 와이드 팬츠", { x: 0.329, y: 0.396, width: 0.3441, height: 0.4528 }],
  ["아이보리 핀턱 와이드 팬츠", { x: 0.3341, y: 0.396, width: 0.3339, height: 0.5014 }],
  ["블랙 울 H라인 롱스커트", { x: 0.3594, y: 0.396, width: 0.2834, height: 0.4031 }],
  ["블랙 울 쇼츠", { x: 0.3493, y: 0.396, width: 0.3036, height: 0.1607 }],
];

type Pose = number[][];
const poseOf = (twin: string): Pose =>
  (
    JSON.parse(readFileSync(`apps/mobile/assets/twins/${twin}/landmarks.json`, "utf8")) as {
      pose: Pose;
    }
  ).pose;
const px = (pose: Pose, index: number) => pose[index]?.[0] ?? Number.NaN;
const py = (pose: Pose, index: number) => pose[index]?.[1] ?? Number.NaN;

/** P1~P3 에 쓰는 몸 자리(사진 비율) */
function bodyMarks(twin: string) {
  const pose = poseOf(twin);
  const mouth = (py(pose, 9) + py(pose, 10)) / 2;
  return {
    eye: (py(pose, 2) + py(pose, 5)) / 2,
    chin: mouth + (mouth - py(pose, 0)),
    shoulder: (py(pose, 11) + py(pose, 12)) / 2,
    wrist16: { x: px(pose, 16), y: py(pose, 16) },
    hipX: (px(pose, 23) + px(pose, 24)) / 2,
  };
}

const stageBox = (page: Page) => page.getByTestId("coordi-stage-box");
const piece = (page: Page, name: string, stage: Locator = stageBox(page)) =>
  stage.getByTestId("stage-piece").and(page.getByLabel(`무대의 ${name}`, { exact: true }));

/** 사진 위 상자를 트윈 사진 대비 비율로 낸다 */
async function ratioRect(photo: Locator, target: Locator): Promise<PhotoRect> {
  const [p, b] = [await photo.boundingBox(), await target.boundingBox()];
  if (!p || !b) throw new Error("상자나 트윈 사진이 없어요");
  return {
    x: (b.x - p.x) / p.width,
    y: (b.y - p.y) / p.height,
    width: b.width / p.width,
    height: b.height / p.height,
  };
}

const stagePhoto = (stage: Locator) =>
  stage.getByRole("img", { name: "트윈 기본 사진" }).locator("img");

async function photoRect(page: Page, name: string, stage: Locator = stageBox(page)) {
  await expect(piece(page, name, stage)).toBeVisible();
  return ratioRect(stagePhoto(stage), piece(page, name, stage));
}

const bottomOf = (rect: PhotoRect) => rect.y + rect.height;
const fmt = (rect: PhotoRect) =>
  [rect.x, rect.y, rect.width, rect.height].map((v) => v.toFixed(4)).join(", ");

function expectSameRect(actual: PhotoRect, expected: PhotoRect, tolerance: number) {
  for (const key of ["x", "y", "width", "height"] as const) {
    expect(Math.abs(actual[key] - expected[key]), key).toBeLessThanOrEqual(tolerance);
  }
}

async function openCoordi(page: Page) {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await expect(page).toHaveURL("/fitting/coordi");
}

async function emptyStage(page: Page) {
  await page.getByRole("button", { name: "옷 비우기" }).click();
  await expect(page.getByTestId("stage-piece")).toHaveCount(0);
}

async function wear(page: Page, category: string, name: string) {
  // 입은 옷이 있는 분류 칩은 이름 끝에 「, 입은 옷 있음」 이 붙는다.
  await page
    .getByRole("group", { name: "옷 종류" })
    .getByRole("button", { name: new RegExp(`^${category}(, 입은 옷 있음)?$`) })
    .click();
  // 펼친 옷 목록은 위의 「추천 코디」 그림을 읽으며 아래 칸이 밀린다. 다 읽은 뒤 눌러야 추천 코디를 잘못 누르지 않는다.
  await page.waitForFunction("Array.from(document.images).every((image) => image.complete)");
  const card = page.getByRole("list", { name: "옷 목록" }).getByRole("button", { name, exact: true });
  await card.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await card.click();
  await expect(piece(page, name)).toBeVisible();
}

async function switchTwin(page: Page, name: string, label: string) {
  await page.getByRole("button", { name: /, 트윈 메뉴 열기$/ }).click();
  const sheet = page.getByRole("dialog", { name: "내 트윈" });
  await sheet.getByRole("button", { name: label }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("button", { name: `${name}, 트윈 메뉴 열기` })).toBeVisible();
}

/** 「맞춰 보는 옷」 이 자리를 멈출 때까지 기다린 상자 */
async function settledFit(page: Page): Promise<PhotoRect> {
  const garment = page.getByRole("img", { name: "맞춰 보는 옷" }).first();
  const photo = page.locator('img[src*="base"]:visible').last();
  await expect(garment).toBeVisible();
  let last = await ratioRect(photo, garment);
  for (let i = 0; i < 20; i += 1) {
    await page.waitForTimeout(250);
    const next = await ratioRect(photo, garment);
    if (Math.abs(next.y - last.y) < 0.001 && Math.abs(next.height - last.height) < 0.001) {
      return next;
    }
    last = next;
  }
  return last;
}

/**
 * 옷장 「옷 추가」 로 액세서리를 넣고 무대에 입힌다. 4 / 4 「트윈에 맞춰 보세요」 상자를 돌려준다.
 * 흐름은 accessory-spot.spec.ts 와 같다.
 */
async function addAccessory(page: Page, file: string, name: string, spot: string) {
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "옷장" }).click();
  await page.getByRole("button", { name: "옷 추가", exact: true }).first().click();
  const chooser = page.waitForEvent("filechooser");
  await page
    .getByRole("dialog", { name: "옷을 어떻게 추가할까요?" })
    .getByRole("button", { name: "앨범에서 고르기" })
    .click();
  await (await chooser).setFiles(file);
  await expect(page.getByRole("heading", { name: "배경을 지웠어요" })).toBeVisible();
  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByRole("heading", { name: "어떤 옷인가요?" })).toBeVisible();
  await page.getByRole("textbox", { name: "이름" }).fill(name);
  await page.getByRole("button", { name: "신발", exact: true }).click();
  await page.getByRole("button", { name: "액세서리", exact: true }).click();
  await page
    .getByRole("group", { name: "착용 위치" })
    .getByRole("button", { name: spot, exact: true })
    .click();
  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByRole("heading", { name: "트윈에 맞춰 보세요" })).toBeVisible();
  const fit = await settledFit(page);
  await page.screenshot({ path: `${EVIDENCE}/P6-fit-${spot}.png` });
  await page.getByRole("button", { name: "내 옷에 추가", exact: true }).click();
  await expect(page.getByRole("heading", { name: "내 옷에 추가했어요" })).toBeVisible();
  await page.getByRole("button", { name: "이 옷으로 코디하기" }).click();
  await expect(page.getByRole("button", { name: `무대의 ${name}` })).toBeVisible();
  return fit;
}

const HEAD = "비즈 비니";
const NECK = "후드 머플러";
const HAND = "가죽 장갑";
const BERET = "블랙 울 베레모";
const SAMPLE_NECK = "레드 니트 후드 머플러";
const BAG = "블랙 스웨이드 벨트 바게트백";

function expectHead(rect: PhotoRect, marks: ReturnType<typeof bodyMarks>) {
  expect(bottomOf(rect)).toBeLessThanOrEqual(marks.eye - 0.01);
}
function expectNeck(rect: PhotoRect, marks: ReturnType<typeof bodyMarks>) {
  expect(rect.y).toBeGreaterThanOrEqual(marks.chin - 0.005);
  expect(Math.abs(rect.y + rect.height / 2 - marks.shoulder)).toBeLessThanOrEqual(0.05);
}
function expectHand(rect: PhotoRect, marks: ReturnType<typeof bodyMarks>) {
  expect(rect.y).toBeGreaterThanOrEqual(marks.wrist16.y - 0.05);
  expect(rect.y).toBeLessThanOrEqual(marks.wrist16.y + 0.02);
  expect(rect.x + rect.width / 2).toBeLessThan(marks.wrist16.x);
  expect(rect.x + rect.width).toBeLessThan(marks.hipX);
}

test("P1~P3, P5, P6: 착용 위치를 고른 내 액세서리가 머리, 목, 손 자리에 놓이고 「내 코디」 와 「옷 조정」 에서도 같다", async ({
  page,
}) => {
  test.setTimeout(360_000);
  const harin = bodyMarks("harin");
  await page.goto("/");
  const fitHead = await addAccessory(page, `${FIXTURES}/beads-beanie.jpg`, HEAD, "머리");
  const fitNeck = await addAccessory(page, `${FIXTURES}/hood-muffler.jpg`, NECK, "목");
  await addAccessory(page, `${FIXTURES}/hobo-bag.jpg`, HAND, "손");
  // P6: 「트윈에 맞춰 보세요」 미리보기도 머리, 목 판정을 지킨다.
  expectHead(fitHead, harin);
  expectNeck(fitNeck, harin);

  await settleStage(page);
  const head = await photoRect(page, HEAD);
  const neck = await photoRect(page, NECK);
  const hand = await photoRect(page, HAND);
  console.log(`하린 머리 ${fmt(head)} 목 ${fmt(neck)} 손 ${fmt(hand)}`);
  expectHead(head, harin);
  expectNeck(neck, harin);
  expectHand(hand, harin);
  // 맞춰 보기 화면과 무대는 같은 상자 계산이다.
  expect(Math.abs(bottomOf(fitHead) - bottomOf(head))).toBeLessThanOrEqual(0.005);
  await stageBox(page).screenshot({ path: `${EVIDENCE}/P1-P3-stage-harin.png` });

  // P5: 「내 코디」 로 저장하고 비운 뒤 다시 입혀도 같은 자리다.
  await page.getByRole("button", { name: "내 코디", exact: true }).click();
  const my = page.getByRole("dialog", { name: "내 코디" });
  await my.getByRole("button", { name: "지금 코디 담기", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("내 코디에 저장했어요");
  await my.getByRole("button", { name: "닫기" }).first().click();
  await emptyStage(page);
  await page.getByRole("button", { name: "내 코디", exact: true }).click();
  await my
    .getByRole("button", { name: /코디 입히기$/ })
    .first()
    .click();
  await expect(piece(page, NECK)).toBeVisible();
  await settleStage(page);
  for (const [name, before] of [
    [HEAD, head],
    [NECK, neck],
    [HAND, hand],
  ] as const) {
    expectSameRect(await photoRect(page, name), before, 0.005);
  }
  // 「옷 조정」 무대에서도 같은 몸 자리다.
  await page.getByRole("button", { name: "조정하기", exact: true }).click();
  await expect(page.getByRole("heading", { name: "옷 조정" })).toBeVisible();
  await settleStage(page, adjustStage(page));
  expectHead(await photoRect(page, HEAD, adjustStage(page)), harin);
  expectNeck(await photoRect(page, NECK, adjustStage(page)), harin);
  expectHand(await photoRect(page, HAND, adjustStage(page)), harin);
  await page.screenshot({ path: `${EVIDENCE}/P5-adjust.png` });
});

test("P1~P3: 내 머리, 손 액세서리는 견본 베레모와 같은 줄, 견본 가방 반대쪽 손에 놓이고, 견본 후드 머플러도 목 자리다", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const harin = bodyMarks("harin");
  await page.goto("/");
  await addAccessory(page, `${FIXTURES}/beads-beanie.jpg`, HEAD, "머리");
  await addAccessory(page, `${FIXTURES}/hobo-bag.jpg`, HAND, "손");
  // 「이 옷으로 코디하기」 로 연 코디 화면에서 견본 옷을 더하면 코디가 추천 코디로 바뀌어 버린다.
  // 이 시험은 그 흐름을 보지 않으므로 피팅룸 「코디」 칸을 새로 열어 옷 목록에서 입힌다.
  await openCoordi(page);
  await emptyStage(page);
  await wear(page, "액세서리", HEAD);
  await wear(page, "액세서리", HAND);
  await settleStage(page);
  const head = await photoRect(page, HEAD);
  const hand = await photoRect(page, HAND);

  // P3: 견본 가방은 사진 오른쪽 손 바깥이라 내 손 액세서리와 겹치지 않는다.
  await wear(page, "가방", BAG);
  await settleStage(page);
  const bag = await photoRect(page, BAG);
  expect(bag.x).toBeGreaterThan(hand.x + hand.width);
  await stageBox(page).screenshot({ path: `${EVIDENCE}/P3-hands.png` });

  // P1: 견본 베레모 상자 아래 끝과 0.02 안이다.
  await wear(page, "액세서리", BERET);
  await settleStage(page);
  const beret = await photoRect(page, BERET);
  expect(Math.abs(bottomOf(beret) - bottomOf(head))).toBeLessThanOrEqual(0.02);
  // P2: 견본 후드 머플러도 같은 목 판정이다. 액세서리는 셋까지라 먼저 넣은 비니가 빠진다.
  await wear(page, "액세서리", SAMPLE_NECK);
  await settleStage(page);
  expectNeck(await photoRect(page, SAMPLE_NECK), harin);
  await stageBox(page).screenshot({ path: `${EVIDENCE}/P2-neck.png` });

  // 유나에서도 머리 판정이 같다.
  await switchTwin(page, "유나", "유나로 바꾸기");
  await emptyStage(page);
  await wear(page, "액세서리", HEAD);
  await wear(page, "액세서리", BERET);
  await settleStage(page);
  const yuna = bodyMarks("yuna");
  const yunaHead = await photoRect(page, HEAD);
  expectHead(yunaHead, yuna);
  expect(Math.abs(bottomOf(await photoRect(page, BERET)) - bottomOf(yunaHead))).toBeLessThanOrEqual(
    0.02,
  );
  await stageBox(page).screenshot({ path: `${EVIDENCE}/P1-head-yuna.png` });
  await switchTwin(page, "하린", "하린으로 바꾸기");
  await emptyStage(page);
  await wear(page, "액세서리", HEAD);
  await wear(page, "액세서리", BERET);
  await settleStage(page);
  await stageBox(page).screenshot({ path: `${EVIDENCE}/P1-head-harin.png` });
});

test.describe("처음 체형 무대를 3배 화소로 잰다", () => {
  test.use({ deviceScaleFactor: 3 });

  test("P4: 견본 「크림 퍼 장갑」 은 하린과 모아에서 고치기 전과 같은 두 손 자리다", async ({
    page,
  }) => {
    await openCoordi(page);
    await emptyStage(page);
    await wear(page, "액세서리", "크림 퍼 장갑");
    await settleStage(page);
    const harin = await photoRect(page, "크림 퍼 장갑");
    console.log(`P4 하린 ${fmt(harin)}`);
    expectSameRect(harin, GLOVES_BEFORE.harin as PhotoRect, 0.01);
    await switchTwin(page, "모아", "모아로 바꾸기");
    await emptyStage(page);
    await wear(page, "액세서리", "크림 퍼 장갑");
    await settleStage(page);
    const moa = await photoRect(page, "크림 퍼 장갑");
    console.log(`P4 모아 ${fmt(moa)}`);
    expectSameRect(moa, GLOVES_BEFORE.moa as PhotoRect, 0.01);
    await stageBox(page).screenshot({ path: `${EVIDENCE}/P4-gloves-moa.png` });
  });

  for (const [category, name, file] of [
    ["액세서리", "차콜 기모 레깅스", "w38"],
    ["하의", "블랙 기모 레깅스", "w43"],
  ] as const) {
    test(`L1: ${name} 하나만 입힌 하린 처음 체형 무대에서 두 다리 사이 맨살이 고치기 전의 절반 이하다`, async ({
      page,
    }) => {
      const pose = poseOf("harin");
      await openCoordi(page);
      await emptyStage(page);
      await wear(page, category, name);
      await settleStage(page);
      const rect = await photoRect(page, name);
      const hip = (py(pose, 23) + py(pose, 24)) / 2;
      const inner = await measureMaskedExposure(
        page,
        "harin",
        {
          top: hip,
          bottom: bottomOf(rect),
          left: Math.min(px(pose, 25), px(pose, 26)),
          right: Math.max(px(pose, 25), px(pose, 26)),
        },
        `${EVIDENCE}/L1-${file}-after.png`,
      );
      const legs = await measureMaskedExposure(page, "harin", { top: hip, bottom: 1 });
      // 허리와 골반 띠: 레깅스 위 끝부터 골반과 무릎 사이 30% 줄까지, 사진 폭 전체. 다리를 맞춰도 늘면 안 된다.
      const knee = (py(pose, 25) + py(pose, 26)) / 2;
      const upper = await measureMaskedExposure(page, "harin", {
        top: rect.y,
        bottom: hip + (knee - hip) * 0.3,
      });
      console.log(
        `L1 ${file}: 두 무릎 사이 ${inner.toFixed(4)}, 다리 띠 ${legs.toFixed(4)}, 허리와 골반 ${upper.toFixed(4)}`,
      );
      const before = LEGGINGS_BEFORE[file];
      expect(inner).toBeLessThanOrEqual(before.inner / 2);
      expect(legs).toBeLessThanOrEqual(before.legs);
      expect(upper).toBeLessThanOrEqual(before.upper + 0.005);
    });
  }

  test("L2: T15 옷 다섯 벌을 입힌 하린 처음 체형 무대의 다리 띠 비율이 고치기 전보다 작다", async ({
    page,
  }) => {
    const pose = poseOf("harin");
    await openCoordi(page);
    await wearBodyFitOutfit(page);
    const hip = (py(pose, 23) + py(pose, 24)) / 2;
    const legs = await measureMaskedExposure(
      page,
      "harin",
      { top: hip, bottom: 1 },
      `${EVIDENCE}/L2-outfit-after.png`,
    );
    console.log(`L2 다리 띠 ${legs.toFixed(4)}`);
    expect(legs).toBeLessThan(OUTFIT_LEGS_BEFORE);
  });

  test("L3: 넓은 바지, 롱스커트, 쇼츠 상자는 고치기 전과 같다", async ({ page }) => {
    await openCoordi(page);
    for (const [name, before] of WIDE_BEFORE) {
      await emptyStage(page);
      await wear(page, "하의", name);
      await settleStage(page);
      expectSameRect(await photoRect(page, name), before, 0.005);
    }
    await stageBox(page).screenshot({ path: `${EVIDENCE}/L3-shorts.png` });
  });
});

/** 위 끝 3% 빨강 띠, 아래 끝 3% 파랑 띠, 가운데 회색인 2:3 시험 그림(PNG) */
function bandedPhoto(): Buffer {
  const width = 200;
  const height = 300;
  const band = Math.round(height * 0.03);
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const color = y < band ? [255, 0, 0] : y >= height - band ? [0, 0, 255] : [128, 128, 128];
    for (let x = 0; x < width; x += 1) {
      raw.set(color, y * (width * 3 + 1) + 1 + x * 3);
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (data: Buffer) => {
    let c = 0xffffffff;
    for (const byte of data) c = (crcTable[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, body: Buffer) => {
    const head = Buffer.alloc(4);
    head.writeUInt32BE(body.length);
    const typed = Buffer.concat([Buffer.from(type, "ascii"), body]);
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE(crc(typed));
    return Buffer.concat([head, typed, tail]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** 무대 분홍(apps/mobile/src/ui/stage-config.ts STAGE_PINK) */
const STAGE_PINK = [0xcd, 0xb7, 0xb9] as const;

/** 찍은 그림에서 빨강 띠와 파랑 띠 화소 수 */
async function bandPixels(target: Locator, evidence: string) {
  const shot = decodePng(await target.screenshot({ path: evidence }));
  let red = 0;
  let blue = 0;
  for (let i = 0; i < shot.rgba.length; i += 4) {
    const [r, g, b] = [shot.rgba[i] ?? 0, shot.rgba[i + 1] ?? 0, shot.rgba[i + 2] ?? 0];
    if (r > 200 && g < 60 && b < 60) red += 1;
    if (b > 200 && r < 60 && g < 60) blue += 1;
  }
  return { red, blue, shot };
}

async function expectWholePhoto(target: Locator, evidence: string) {
  const { red, blue } = await bandPixels(target, evidence);
  console.log(`${evidence}: 빨강 ${red}, 파랑 ${blue}`);
  expect(red).toBeGreaterThan(20);
  expect(blue).toBeGreaterThan(20);
}

test("R1, R2: 2:3 완성 룩 사진이 3:4 칸과 룩북, 대표 룩, 공유 받는 화면에서 위아래 잘리지 않는다", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const photo = bandedPhoto();
  const fulfill = (route: { fulfill: (r: object) => Promise<void> }) =>
    route.fulfill({ status: 200, contentType: "image/png", body: photo });
  await page.route("**/v1/files/**", fulfill);
  await page.route("**/l/*/image.jpg", fulfill);

  const token = await signInWithGold(page, 10);
  const wearItem = { key: "w21", name: "그레이 더블 울 하프코트", category: "outer" };
  const jobId = await makeResult(page, token, wearItem);
  const lookId = await keepResult(page, token, jobId, wearItem);
  const lookbook = await lookbookWith(page, token, "겨울 여행", [lookId]);
  const auth = { Authorization: `Bearer ${token}` };
  const visibility = await page.request.put(`${API_URL}/v1/lookbooks/${lookbook}/visibility`, {
    headers: auth,
    data: { visibility: "public" },
  });
  expect(visibility.ok()).toBe(true);
  const link = await page.request.post(`${API_URL}/v1/share-links`, {
    headers: auth,
    data: { lookId, clientRequestId: crypto.randomUUID() },
  });
  expect(link.ok()).toBe(true);
  const shareToken = ((await link.json()) as { url: string }).url.split("/l/")[1] ?? "";

  // R1: 완성 룩 화면. 칸은 3:4 그대로이고 양옆은 무대 분홍이다.
  await page.goto(`/generate/${jobId}`);
  const result = page.getByRole("img", { name: "완성 룩 사진" }).first();
  await expect(result).toBeVisible({ timeout: 20_000 });
  await page.waitForFunction("Array.from(document.images).every((image) => image.complete)");
  const cell = result.locator("..");
  const box = await cell.boundingBox();
  if (!box) throw new Error("사진 칸이 없어요");
  expect(box.width / box.height).toBeCloseTo(3 / 4, 2);
  const { shot } = await bandPixels(cell, `${EVIDENCE}/R1-result.png`);
  await expectWholePhoto(cell, `${EVIDENCE}/R1-result.png`);
  const side = (Math.round(shot.height / 2) * shot.width + 1) * 4;
  for (const c of [0, 1, 2]) {
    expect(Math.abs((shot.rgba[side + c] ?? 0) - (STAGE_PINK[c] ?? 0))).toBeLessThanOrEqual(12);
  }
  await page.screenshot({ path: `${EVIDENCE}/R1-result-screen.png` });

  // R2: 책장 표지, 대표 룩 무대, 룩 크게 보기, 룩북 그리드 칸.
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "룩북" }).click();
  await expect(page.getByRole("heading", { name: "룩북", exact: true, level: 2 })).toBeVisible();
  const cover = page.getByRole("button", { name: /^겨울 여행 룩북 보기/ });
  await expect(cover).toBeVisible();
  await page.waitForFunction("Array.from(document.images).every((image) => image.complete)");
  await expectWholePhoto(cover, `${EVIDENCE}/R2-book-cover.png`);

  const stage = page.getByTestId("featured-stage");
  await stage.getByRole("button", { name: "대표 룩 고르기" }).click();
  const picker = page.getByRole("dialog", { name: "대표 룩 고르기" });
  await picker.getByRole("checkbox", { name: "룩 1" }).click();
  await picker.getByRole("button", { name: "선택 완료" }).click();
  await expect(picker).toHaveCount(0);
  await expect(stage.getByText("대표 룩 1 / 3")).toBeVisible();
  await page.waitForFunction("Array.from(document.images).every((image) => image.complete)");
  await expectWholePhoto(stage, `${EVIDENCE}/R2-featured-stage.png`);

  await page.getByRole("button", { name: /^모든 룩 룩북 보기/ }).click();
  const book = page.getByTestId("lookbook-book");
  await expect(book).toBeVisible();
  await page.waitForFunction("Array.from(document.images).every((image) => image.complete)");
  await expectWholePhoto(book, `${EVIDENCE}/R2-look-view.png`);
  await book.getByRole("button", { name: "목록 보기", exact: true }).click();
  const tile = page.getByTestId("lookbook-grid").getByRole("button", { name: /^1번째 룩, / });
  await expect(tile).toBeVisible();
  await page.waitForFunction("Array.from(document.images).every((image) => image.complete)");
  await expectWholePhoto(tile, `${EVIDENCE}/R2-grid-tile.png`);

  // 공유 받는 앱 화면과 웹 화면.
  await page.goto(`/l/${shareToken}`);
  const shared = page.getByRole("img", { name: "완성 룩 사진" }).first();
  await expect(shared).toBeVisible({ timeout: 20_000 });
  await page.waitForFunction("Array.from(document.images).every((image) => image.complete)");
  await expectWholePhoto(shared.locator(".."), `${EVIDENCE}/R2-share-app.png`);
  await page.goto(`${API_URL}/l/${shareToken}`);
  const web = page.locator(".look img");
  await expect(web).toBeVisible();
  await page.waitForFunction("Array.from(document.images).every((image) => image.complete)");
  await expectWholePhoto(web, `${EVIDENCE}/R2-share-web.png`);
});
