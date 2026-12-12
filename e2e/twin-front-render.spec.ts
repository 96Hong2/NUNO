import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// 기대값은 로드맵 T10 의 정면 사진 판정(무대와 4% 이하, 맨 위 2% 분홍, 폭 900)에서 가져온다.
// 개발 화면 「정면 사진 보기」 가 같은 막대 값으로 무대 그림과 정면 사진을 함께 그린다.
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/T10";
// 프리셋 트윈 여섯(@nuno/twin 의 PRESET_TWIN_KEYS)
const PRESETS = ["yuna", "harin", "serin", "moa", "lulu", "noel"] as const;
// 무대 분홍 바탕(apps/mobile/src/ui/stage-config.ts 의 STAGE_PINK, #CDB7B9)
const PINK = [0xcd, 0xb7, 0xb9] as const;
// 무대 그림과의 채널 평균 절대 차이는 255 의 4% 이하
const MAX_MEAN_DIFF = 0.04;
// 「위아래」 108 사진에서 바탕 분홍이어야 하는 맨 위 2% 줄
const TOP_SHARE = 0.02;
// JPEG 압축이 단색 바탕에 남기는 흔들림. 머리카락 색은 이보다 훨씬 멀다.
const PINK_TOLERANCE = 8;

// 「트윈 꾸미기」 와 체형 편집에서 여러 막대를 함께 민 꾸민 값
const DECORATED = {
  faceWidth: 60,
  eyeSize: 40,
  bodyPreset: "curvy",
  shoulderWidth: 40,
  stretchX: 104,
  stretchY: 104,
};

interface DevResult {
  photo: string;
  stage: string;
  stageBox: { width: number; height: number };
  crop: { x: number; y: number; width: number; height: number };
}

interface Measured {
  photoWidth: number;
  photoHeight: number;
  comparedWidth: number;
  meanDiff: number;
  topRows: number;
  topMaxChannelDiff: number;
  composite: string;
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

async function drawFront(
  page: Page,
  twin: string,
  params: object,
  { stage = true, repeat = 1 }: { stage?: boolean; repeat?: number } = {},
): Promise<DevResult> {
  const query = new URLSearchParams({ twin, params: JSON.stringify(params) });
  if (!stage) query.set("stage", "0");
  if (repeat > 1) query.set("repeat", String(repeat));
  await page.goto(`/dev/twin-front?${query.toString()}`);
  await expect(page.getByTestId("dev-twin-front-done")).toBeVisible({ timeout: 60_000 });
  const result = await page.evaluate(
    () => (globalThis as { __nunoTwinFront?: DevResult }).__nunoTwinFront,
  );
  if (!result) throw new Error("정면 사진 결과가 없어요");
  return result;
}

/**
 * 정면 사진을 무대 그림의 같은 자리 폭으로 줄여 채널 평균 절대 차이를 잰다.
 * 맨 위 2% 줄이 분홍에서 얼마나 먼지도 잰다. 둘을 나란히 붙인 그림을 함께 낸다.
 */
function measure(page: Page, result: DevResult, stageFrom: DevResult = result): Promise<Measured> {
  return page.evaluate(
    async ({ result, stageFrom, pink, topShare }) => {
      // 시험 파일은 DOM 타입 없이 돈다. 브라우저에서 쓰는 이름만 좁게 적는다.
      interface Bitmap {
        width: number;
        height: number;
      }
      interface Context2d {
        fillStyle: string;
        imageSmoothingQuality: string;
        fillRect(x: number, y: number, w: number, h: number): void;
        drawImage(image: Bitmap, ...rect: number[]): void;
        getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
      }
      interface Offscreen {
        width: number;
        height: number;
        getContext(kind: "2d"): Context2d | null;
        convertToBlob(options: { type: string; quality: number }): Promise<Blob>;
      }
      const dom = globalThis as unknown as {
        createImageBitmap(blob: Blob): Promise<Bitmap>;
        OffscreenCanvas: new (width: number, height: number) => Offscreen;
      };
      const { OffscreenCanvas } = dom;
      const decode = (base64: string, type: string) =>
        dom.createImageBitmap(
          new Blob([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], { type }),
        );
      const photo = await decode(result.photo, "image/jpeg");
      const stage = await decode(stageFrom.stage, "image/png");
      const ratio = stage.width / stageFrom.stageBox.width;
      const source = {
        x: stageFrom.crop.x * ratio,
        y: stageFrom.crop.y * ratio,
        width: stageFrom.crop.width * ratio,
        height: stageFrom.crop.height * ratio,
      };
      const width = Math.round(source.width);
      const height = Math.round(source.height);
      const pixels = (image: Bitmap, rect: number[]) => {
        const canvas = new OffscreenCanvas(width, height);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("2d 캔버스가 없어요");
        context.imageSmoothingQuality = "high";
        const [sx = 0, sy = 0, sw = 0, sh = 0] = rect;
        context.drawImage(image, sx, sy, sw, sh, 0, 0, width, height);
        return context.getImageData(0, 0, width, height).data;
      };
      const stagePixels = pixels(stage, [source.x, source.y, source.width, source.height]);
      const photoPixels = pixels(photo, [0, 0, photo.width, photo.height]);
      let sum = 0;
      for (let index = 0; index < stagePixels.length; index += 4) {
        for (let channel = 0; channel < 3; channel += 1) {
          sum += Math.abs(
            (stagePixels[index + channel] ?? 0) - (photoPixels[index + channel] ?? 0),
          );
        }
      }
      const meanDiff = sum / (width * height * 3) / 255;

      const topRows = Math.ceil(photo.height * topShare);
      const full = new OffscreenCanvas(photo.width, topRows);
      const fullContext = full.getContext("2d");
      if (!fullContext) throw new Error("2d 캔버스가 없어요");
      fullContext.drawImage(photo, 0, 0);
      const top = fullContext.getImageData(0, 0, photo.width, topRows).data;
      let topMaxChannelDiff = 0;
      for (let index = 0; index < top.length; index += 4) {
        for (let channel = 0; channel < 3; channel += 1) {
          const diff = Math.abs((top[index + channel] ?? 0) - (pink[channel] ?? 0));
          if (diff > topMaxChannelDiff) topMaxChannelDiff = diff;
        }
      }

      // 왼쪽 정면 사진(줄임), 오른쪽 무대 그림의 같은 자리
      const gap = 8;
      const side = new OffscreenCanvas(width * 2 + gap, height);
      const sideContext = side.getContext("2d");
      if (!sideContext) throw new Error("2d 캔버스가 없어요");
      sideContext.fillStyle = "#ffffff";
      sideContext.fillRect(0, 0, side.width, side.height);
      sideContext.imageSmoothingQuality = "high";
      sideContext.drawImage(photo, 0, 0, width, height);
      sideContext.drawImage(
        stage,
        source.x,
        source.y,
        source.width,
        source.height,
        width + gap,
        0,
        width,
        height,
      );
      const blob = await side.convertToBlob({ type: "image/jpeg", quality: 0.85 });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let text = "";
      for (const byte of bytes) text += String.fromCharCode(byte);
      return {
        photoWidth: photo.width,
        photoHeight: photo.height,
        comparedWidth: width,
        meanDiff,
        topRows,
        topMaxChannelDiff,
        composite: btoa(text),
      };
    },
    { result, stageFrom, pink: PINK, topShare: TOP_SHARE },
  );
}

const percent = (measured: Measured) => Number((measured.meanDiff * 100).toFixed(2));
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

test("꾸민 트윈 정면 사진이 같은 값의 무대 그림과 맞고, 꾸민 값마다 바이트가 다르며, 「위아래」 108 에서도 머리가 잘리지 않는다", async ({
  page,
}) => {
  test.setTimeout(600_000);
  const errors = watchErrors(page);
  mkdirSync(EVIDENCE, { recursive: true });
  const rows: Record<string, unknown>[] = [];

  const run = async (name: string, twin: string, params: object) => {
    const result = await drawFront(page, twin, params);
    const measured = await measure(page, result);
    const photo = Buffer.from(result.photo, "base64");
    writeFileSync(
      `${EVIDENCE}/front-compare-${name}.jpg`,
      Buffer.from(measured.composite, "base64"),
    );
    rows.push({
      name,
      twin,
      params,
      photoSize: `${measured.photoWidth}x${measured.photoHeight}`,
      photoSha256: sha256(photo),
      comparedWidth: measured.comparedWidth,
      meanDiffPercent: percent(measured),
      topRows: measured.topRows,
      topMaxChannelDiff: measured.topMaxChannelDiff,
    });
    return { result, measured, photo };
  };

  // 프리셋 여섯의 처음 값 사진과 꾸민 값 사진이 같은 값 무대와 맞는지
  for (const twin of PRESETS) {
    const plain = await run(`${twin}-default`, twin, {});
    const decorated = await run(`${twin}-decorated`, twin, DECORATED);
    for (const [label, { measured }] of [
      ["default", plain],
      ["decorated", decorated],
    ] as const) {
      // 폭은 프리셋 기본 사진(base.jpg) 폭 900 이다.
      expect(measured.photoWidth, `${twin} ${label} 사진 폭`).toBe(900);
      expect(measured.meanDiff, `${twin} ${label} 무대와의 차이`).toBeLessThanOrEqual(
        MAX_MEAN_DIFF,
      );
    }
    // 4% 기준은 꾸민 값이 빠진 사진도 통과할 만큼 넓다. 꾸민 사진이 처음 값 무대보다
    // 같은 값 무대에 더 가까운지도 본다.
    const againstPlain = await measure(page, decorated.result, plain.result);
    rows.push({
      name: `${twin}-decorated-vs-default-stage`,
      meanDiffPercent: percent(againstPlain),
    });
    expect(
      decorated.measured.meanDiff,
      `${twin} 꾸민 사진이 같은 값 무대에 더 가깝다`,
    ).toBeLessThan(againstPlain.meanDiff);
  }

  // 「얼굴 폭」 -100, 100 사진의 바이트 비교: 서로 다르고 base.jpg 와도 다르다.
  const narrow = await run("harin-face-100", "harin", { faceWidth: -100 });
  const wide = await run("harin-face+100", "harin", { faceWidth: 100 });
  writeFileSync(`${EVIDENCE}/front-harin-face-100.jpg`, narrow.photo);
  writeFileSync(`${EVIDENCE}/front-harin-face+100.jpg`, wide.photo);
  // 앱 번들에 들어가는 하린 기본 사진
  const base = readFileSync("apps/mobile/assets/twins/harin/base.jpg");
  expect(base.length).toBeGreaterThan(0);
  expect(sha256(narrow.photo)).not.toBe(sha256(wide.photo));
  expect(sha256(narrow.photo)).not.toBe(sha256(base));
  expect(sha256(wide.photo)).not.toBe(sha256(base));
  for (const { measured } of [narrow, wide]) {
    expect(measured.meanDiff).toBeLessThanOrEqual(MAX_MEAN_DIFF);
  }

  // 무대가 없어 canvaskit 이 실리지 않은 화면에서도 LoadSkiaWeb 길로 같은 사진을 그린다.
  const alone = await drawFront(page, "harin", { faceWidth: 100 }, { stage: false });
  expect(alone.stage).toBe("");
  expect(sha256(Buffer.from(alone.photo, "base64"))).toBe(sha256(wide.photo));

  // 「위아래」 108 사진의 머리 잘림: 맨 위 2% 줄은 모두 바탕 분홍이다. 머리 높이가 트윈마다 달라 여섯 다 본다.
  for (const twin of PRESETS) {
    const tall = await run(`${twin}-stretch108`, twin, { stretchY: 108 });
    if (twin === "harin") writeFileSync(`${EVIDENCE}/front-harin-stretch108.jpg`, tall.photo);
    expect(tall.measured.topMaxChannelDiff, `${twin} 맨 위 줄`).toBeLessThanOrEqual(PINK_TOLERANCE);
    expect(tall.measured.meanDiff, `${twin} 무대와의 차이`).toBeLessThanOrEqual(MAX_MEAN_DIFF);
  }

  writeFileSync(
    `${EVIDENCE}/front-render-metrics.json`,
    `${JSON.stringify({ baseSha256: sha256(base), rows }, null, 2)}\n`,
  );
  expect(errors).toEqual([]);
});

test("한 화면에서 정면 사진을 20번 연달아 그려도 무대 그림이 남고 WebGL 경고가 없다", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const errors = watchErrors(page);
  const webglWarnings: string[] = [];
  page.on("console", (message) => {
    if (/webgl/i.test(message.text())) webglWarnings.push(message.text());
  });
  // Chrome 은 활성 WebGL 문맥이 16개를 넘으면 오래된 문맥을 잃게 한다. 그보다 많이 그린다.
  const result = await drawFront(page, "harin", DECORATED, { repeat: 20 });
  const measured = await measure(page, result);
  mkdirSync(EVIDENCE, { recursive: true });
  writeFileSync(
    `${EVIDENCE}/front-compare-harin-repeat20.jpg`,
    Buffer.from(measured.composite, "base64"),
  );
  expect(measured.photoWidth).toBe(900);
  expect(measured.meanDiff, "20번 그린 뒤 뜬 무대와의 차이").toBeLessThanOrEqual(MAX_MEAN_DIFF);
  expect(webglWarnings).toEqual([]);
  expect(errors).toEqual([]);
});

test("UX3 S: 헤어와 메이크업을 고른 정면 사진이 같은 값의 무대와 맞고, 기본 머리 사진과 다르다", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const errors = watchErrors(page);
  const dir = "docs/plans/evidence/UX3/S";
  mkdirSync(dir, { recursive: true });
  const styled = { faceWidth: 60, eyeSize: 40, hair: "wave-bang", makeup: "glossy-rose" };
  for (const twin of ["yuna", "serin"] as const) {
    const plain = await drawFront(page, twin, { faceWidth: 60, eyeSize: 40 });
    const result = await drawFront(page, twin, styled);
    const measured = await measure(page, result);
    writeFileSync(
      `${dir}/front-compare-${twin}-wave-bang-glossy-rose.jpg`,
      Buffer.from(measured.composite, "base64"),
    );
    expect(measured.photoWidth, `${twin} 사진 폭`).toBe(900);
    expect(measured.meanDiff, `${twin} 무대와의 차이`).toBeLessThanOrEqual(MAX_MEAN_DIFF);
    const againstPlain = await measure(page, result, plain);
    expect(measured.meanDiff, `${twin} 같은 값 무대에 더 가깝다`).toBeLessThan(
      againstPlain.meanDiff,
    );
    expect(sha256(Buffer.from(result.photo, "base64"))).not.toBe(
      sha256(Buffer.from(plain.photo, "base64")),
    );
  }
  expect(errors).toEqual([]);
});

test("UX3 S: 모아 일자 앞머리에 글로시 로즈를 그려도 바뀐 화소는 모두 눈썹 아랫줄 아래 얼굴 안쪽이다", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const errors = watchErrors(page);
  const dir = "docs/plans/evidence/UX3/S";
  mkdirSync(dir, { recursive: true });
  const plain = await drawFront(page, "moa", { hair: "hime-bang" }, { stage: false });
  const made = await drawFront(
    page,
    "moa",
    { hair: "hime-bang", makeup: "glossy-rose" },
    { stage: false },
  );
  writeFileSync(
    `${dir}/Y34-moa-hime-bang-glossy-rose-front.jpg`,
    Buffer.from(made.photo, "base64"),
  );
  writeFileSync(`${dir}/Y34-moa-hime-bang-plain-front.jpg`, Buffer.from(plain.photo, "base64"));

  // 칸 점에서 두 눈썹 아랫줄(MediaPipe 46, 53, 52, 65, 55, 285, 295, 282, 283, 276)의 정면 사진 높이를 잰다.
  // 정면 사진은 폭 900 에 점 image 크기 배율로 그리고, 위에 「위아래」 끝값 108% 와 「다리 길이」 끝값 배율을 곱한 만큼 여백을 둔다.
  const marks = JSON.parse(
    readFileSync("apps/mobile/assets/twins/moa/hair/hime-bang/landmarks.json", "utf8"),
  ) as { image: { width: number; height: number }; face: number[][] };
  const height = (marks.image.height * 900) / marks.image.width;
  const top = height * (1.08 * (1 + 0.06 * 0.47) - 1);
  const browY = Math.min(
    ...[46, 53, 52, 65, 55, 285, 295, 282, 283, 276].map(
      (i) => top + (marks.face[i]?.[1] ?? 0) * height,
    ),
  );
  const faceXs = marks.face.map((point) => (point[0] ?? 0) * 900);

  const changed = await page.evaluate(
    async ({ a, b }) => {
      interface Bitmap {
        width: number;
        height: number;
      }
      const dom = globalThis as unknown as {
        createImageBitmap(blob: Blob): Promise<Bitmap>;
        OffscreenCanvas: new (
          width: number,
          height: number,
        ) => {
          getContext(kind: "2d"): {
            drawImage(image: Bitmap, x: number, y: number): void;
            getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
          } | null;
        };
      };
      const decode = (base64: string) =>
        dom.createImageBitmap(
          new Blob([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], {
            type: "image/jpeg",
          }),
        );
      const [first, second] = await Promise.all([decode(a), decode(b)]);
      const read = (image: Bitmap) => {
        const context = new dom.OffscreenCanvas(image.width, image.height).getContext("2d");
        if (!context) throw new Error("2d 캔버스가 없어요");
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height).data;
      };
      const pa = read(first);
      const pb = read(second);
      let count = 0;
      let minY = Infinity;
      let minX = Infinity;
      let maxX = -Infinity;
      for (let y = 0; y < first.height; y += 1) {
        for (let x = 0; x < first.width; x += 1) {
          const i = (y * first.width + x) * 4;
          const diff = Math.max(
            Math.abs((pa[i] ?? 0) - (pb[i] ?? 0)),
            Math.abs((pa[i + 1] ?? 0) - (pb[i + 1] ?? 0)),
            Math.abs((pa[i + 2] ?? 0) - (pb[i + 2] ?? 0)),
          );
          // JPEG 압축 흔들림(8 안팎)보다 큰 차이만 메이크업으로 센다.
          if (diff <= 24) continue;
          count += 1;
          minY = Math.min(minY, y);
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
        }
      }
      return { count, minY, minX, maxX };
    },
    { a: plain.photo, b: made.photo },
  );
  expect(changed.count, "메이크업이 그려졌다").toBeGreaterThan(200);
  // JPEG 8x8 블록 경계만큼(8px) 넘침을 둔다.
  expect(changed.minY, "눈썹 아랫줄 위는 바뀌지 않는다").toBeGreaterThanOrEqual(browY - 8);
  expect(changed.minX).toBeGreaterThanOrEqual(Math.min(...faceXs) - 8);
  expect(changed.maxX).toBeLessThanOrEqual(Math.max(...faceXs) + 8);
  expect(errors).toEqual([]);
});
