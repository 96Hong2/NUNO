import { expect, test, type Locator, type Page } from "@playwright/test";

// 「옷 조정」 화면. 기대값은 plan_UX3 Y8~Y11 과 개선 시안 v3 02_adjust(402x874):
// 하단 탭 없음, 머리 줄 「취소」 「옷 조정」 「완료」, 입은 옷 원형 목록, 점선 상자와 모서리 손잡이 넷, 상자 아래 회전 손잡이,
// 「크기」(처음 100%), 「각도」(처음 0°), 「좌우 반전」, 겹침 버튼 넷, 「초기화」. 「완료」 만 지금 코디에 쓴다(기기 판 15).
test.use({ viewport: { width: 402, height: 874 }, hasTouch: true });

const EVIDENCE = "docs/plans/evidence/UX3/B2";
// 시험 기기의 대표 트윈 하린의 처음 코디(추천 코디 첫 장)에 든 아우터
const COAT = "차콜 더플 숏코트";

const box = async (locator: Locator) => {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error("요소가 화면에 그려지지 않았어요");
  return rect;
};
const center = (rect: { x: number; y: number; width: number; height: number }) => ({
  x: rect.x + rect.width / 2,
  y: rect.y + rect.height / 2,
});

const selection = (page: Page) => page.getByTestId("adjust-selection");
const slider = (page: Page, name: "크기" | "각도") => page.getByRole("slider", { name });
const stagePieces = (page: Page) => page.getByTestId("stage-piece");

async function openAdjust(page: Page) {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await expect(page.getByRole("button", { name: "옷 목록 크게 올리기" })).toBeVisible();
  await page.getByRole("button", { name: "조정하기", exact: true }).click();
  await expect(page.getByRole("heading", { name: "옷 조정" })).toBeVisible();
  await expect(selection(page)).toBeVisible();
}

/** 고른 옷의 이름(원형 목록에서 체크된 항목) */
async function selectedName(page: Page) {
  return (await page.getByRole("radio", { checked: true }).getAttribute("aria-label")) ?? "";
}

test("Y8: 「조정하기」 는 하단 탭 없는 「옷 조정」 을 열고, 착장 사진 대신 옷 그림 위에 점선 상자와 손잡이를 그린다", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  // 처음 코디는 추천 코디라 무대가 착장 사진이다.
  await expect(page.getByRole("img", { name: "코디를 입은 트윈 사진" }).first()).toBeVisible();
  await page.getByRole("button", { name: "조정하기", exact: true }).click();

  await expect(page).toHaveURL(/\/outfit-adjust$/);
  await expect(page.getByRole("heading", { name: "옷 조정" })).toBeVisible();
  await expect(page.getByRole("button", { name: "취소", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "완료", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "홈" })).toBeHidden();

  // 착장 사진이 아니라 옷 그림을 겹친다.
  await expect(page.getByRole("img", { name: "코디를 입은 트윈 사진" })).toHaveCount(0);
  expect(await stagePieces(page).count()).toBeGreaterThan(1);

  // 입은 옷 원형 목록: 처음에는 아우터가 골라져 있다.
  const list = page.getByRole("radiogroup", { name: "입은 옷" });
  expect(await list.getByRole("radio").count()).toBe(await stagePieces(page).count());
  expect(await selectedName(page)).toBe(COAT);

  // 점선 상자, 모서리 손잡이 넷, 상자 아래 가운데 회전 손잡이
  const frame = await box(selection(page));
  for (const corner of ["tl", "tr", "bl", "br"]) {
    await expect(page.getByTestId(`adjust-corner-${corner}`)).toBeVisible();
  }
  const rotate = await box(page.getByTestId("adjust-rotate"));
  expect(rotate.y).toBeGreaterThan(frame.y + frame.height);
  expect(Math.abs(center(rotate).x - center(frame).x)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: `${EVIDENCE}/Y8-adjust-open.png` });

  // 다른 옷을 고르면 상자가 그 옷으로 옮겨 간다.
  const other = list.getByRole("radio", { checked: false }).first();
  const otherName = (await other.getAttribute("aria-label")) ?? "";
  await other.click();
  expect(await selectedName(page)).toBe(otherName);
  const piece = await box(page.getByRole("img", { name: `무대의 ${otherName}` }));
  const moved = await box(selection(page));
  expect(Math.abs(center(moved).x - center(piece).x)).toBeLessThanOrEqual(1);
  expect(Math.abs(center(moved).y - center(piece).y)).toBeLessThanOrEqual(1);
  // 코디 무대와 「옷 조정」 을 오가는 동안 콘솔 오류가 없다.
  expect(errors).toEqual([]);
});

test("Y9: 막대, 「좌우 반전」, 끌기, 모서리 손잡이, 두 손가락으로 고른 옷의 크기, 각도, 방향, 자리가 바로 바뀐다", async ({
  page,
}) => {
  await openAdjust(page);
  const coat = page.getByRole("img", { name: `무대의 ${COAT}` });
  const start = await box(coat);
  await expect(slider(page, "크기")).toHaveAttribute("aria-valuenow", "100");
  await expect(slider(page, "각도")).toHaveAttribute("aria-valuenow", "0");

  // 「크기」 를 120% 로 올리면 옷이 1.2배가 된다.
  await slider(page, "크기").focus();
  for (let i = 0; i < 20; i += 1) await page.keyboard.press("ArrowRight");
  await expect(slider(page, "크기")).toHaveAttribute("aria-valuenow", "120");
  await expect(page.getByText("120%", { exact: true })).toBeVisible();
  const bigger = await box(coat);
  expect(bigger.width / start.width).toBeCloseTo(1.2, 1);

  // 「각도」 를 15° 로 돌리면 옷 줄에 회전이 걸린다.
  await slider(page, "각도").focus();
  for (let i = 0; i < 15; i += 1) await page.keyboard.press("ArrowRight");
  await expect(page.getByText("15°", { exact: true })).toBeVisible();
  await expect(coat).not.toHaveCSS("transform", "none");

  // 「좌우 반전」 은 옷 그림을 좌우로 뒤집는다.
  await page.getByRole("button", { name: "좌우 반전" }).click();
  // react-native-web 은 그림을 감싼 칸에 transform 을 건다.
  await expect(coat.locator("div").first()).toHaveCSS("transform", /^matrix\(-1/);
  await page.screenshot({ path: `${EVIDENCE}/Y9-size-angle-flip.png` });

  // 무대를 끌면 고른 옷이 끈 만큼 옮겨진다.
  const before = center(await box(selection(page)));
  const stage = await box(page.getByTestId("adjust-stage"));
  const from = { x: stage.x + 60, y: stage.y + stage.height - 60 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y - 30, { steps: 6 });
  await page.mouse.up();
  const after = center(await box(selection(page)));
  expect(after.x - before.x).toBeCloseTo(40, -1);
  expect(after.y - before.y).toBeCloseTo(-30, -1);

  // 오른쪽 아래 모서리 손잡이를 바깥으로 끌면 커진다.
  const corner = center(await box(page.getByTestId("adjust-corner-br")));
  await page.mouse.move(corner.x, corner.y);
  await page.mouse.down();
  await page.mouse.move(corner.x + 30, corner.y + 30, { steps: 6 });
  await page.mouse.up();
  expect(Number(await slider(page, "크기").getAttribute("aria-valuenow"))).toBeGreaterThan(120);

  // 두 손가락으로 벌리고 돌리면 크기와 각도가 바뀐다.
  const scaleBefore = Number(await slider(page, "크기").getAttribute("aria-valuenow"));
  const angleBefore = Number(await slider(page, "각도").getAttribute("aria-valuenow"));
  const cdp = await page.context().newCDPSession(page);
  const mid = { x: stage.x + stage.width / 2, y: stage.y + stage.height - 80 };
  const touch = (points: { x: number; y: number }[]) =>
    points.map((point, id) => ({ x: point.x, y: point.y, id }));
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: touch([
      { x: mid.x - 30, y: mid.y },
      { x: mid.x + 30, y: mid.y },
    ]),
  });
  for (let step = 1; step <= 5; step += 1) {
    const spread = 30 + step * 6;
    const lift = step * 4;
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: touch([
        { x: mid.x - spread, y: mid.y + lift },
        { x: mid.x + spread, y: mid.y - lift },
      ]),
    });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  expect(Number(await slider(page, "크기").getAttribute("aria-valuenow"))).toBeGreaterThan(
    scaleBefore,
  );
  expect(Number(await slider(page, "각도").getAttribute("aria-valuenow"))).toBeLessThan(
    angleBefore,
  );
});

test("Y10: 겹침 버튼 넷은 무대 겹침 순서를 바로 바꾸고, 「초기화」 는 고른 옷을 처음 모습과 순서로 되돌린다", async ({
  page,
}) => {
  await openAdjust(page);
  const order = async () => {
    const labels: string[] = [];
    const count = await stagePieces(page).count();
    for (let i = 0; i < count; i += 1) {
      const label = (await stagePieces(page).nth(i).getAttribute("aria-label")) ?? "";
      labels.push(label.replace(/^무대의 /, ""));
    }
    return labels;
  };
  const initial = await order();
  const coat = COAT;
  const start = await box(page.getByRole("img", { name: `무대의 ${COAT}` }));

  await page.getByRole("button", { name: "맨 뒤로" }).click();
  expect((await order())[0]).toBe(coat);
  await expect(page.getByRole("button", { name: "맨 뒤로" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "뒤로", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "앞으로", exact: true }).click();
  expect((await order())[1]).toBe(coat);
  await page.getByRole("button", { name: "맨 앞으로" }).click();
  expect((await order()).at(-1)).toBe(coat);
  await expect(page.getByRole("button", { name: "맨 앞으로" })).toBeDisabled();
  await page.getByRole("button", { name: "뒤로", exact: true }).click();
  expect((await order()).at(-2)).toBe(coat);
  await page.screenshot({ path: `${EVIDENCE}/Y10-layer.png` });

  // 크기와 각도도 바꾼 뒤 「초기화」
  await slider(page, "크기").focus();
  for (let i = 0; i < 10; i += 1) await page.keyboard.press("ArrowLeft");
  await page.getByRole("button", { name: "좌우 반전" }).click();
  await page.getByRole("button", { name: "초기화" }).click();
  await expect(slider(page, "크기")).toHaveAttribute("aria-valuenow", "100");
  await expect(slider(page, "각도")).toHaveAttribute("aria-valuenow", "0");
  expect(await order()).toEqual(initial);
  const reset = await box(page.getByRole("img", { name: `무대의 ${COAT}` }));
  expect(Math.round(reset.width)).toBe(Math.round(start.width));
  expect(Math.round(reset.x)).toBe(Math.round(start.x));

  // 순서를 바꿨다가 처음으로 되돌린 코디는 「완료」 뒤에도 추천 코디 착장 사진으로 보인다.
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await expect(page).toHaveURL(/\/fitting\/coordi/);
  await expect(page.getByRole("img", { name: "코디를 입은 트윈 사진" }).first()).toBeVisible();
});

test("Y11: 「완료」 는 조정을 저장해 새로 열어도, 「내 코디」 로 다시 입혀도 같고, 「취소」 는 조정 전 모습으로 돌아간다", async ({
  page,
}) => {
  await openAdjust(page);
  // 코디 무대의 옷은 누르면 벗는 단추이고, 「옷 조정」 무대의 옷은 그림이다.
  const coatOnStage = stagePieces(page).and(page.getByLabel(`무대의 ${COAT}`, { exact: true }));
  await slider(page, "크기").focus();
  for (let i = 0; i < 30; i += 1) await page.keyboard.press("ArrowRight");
  await page.getByRole("button", { name: "맨 뒤로" }).click();
  await page.getByRole("button", { name: "완료", exact: true }).click();

  // 코디 무대: 착장 사진이 아니라 조정한 옷 그림이고, 아우터가 맨 아래다.
  await expect(page).toHaveURL(/\/fitting\/coordi/);
  await expect(page.getByRole("img", { name: "코디를 입은 트윈 사진" })).toHaveCount(0);
  const firstPiece = () => stagePieces(page).first().getAttribute("aria-label");
  expect(await firstPiece()).toBe(`무대의 ${COAT}`);
  const saved = await box(coatOnStage);
  await page.screenshot({ path: `${EVIDENCE}/Y11-coordi-after-done.png` });

  // 새로 열어도 같다(기기 판 15).
  await page.reload();
  await expect(coatOnStage).toBeVisible();
  const reloaded = await box(coatOnStage);
  expect(Math.round(reloaded.width)).toBe(Math.round(saved.width));
  expect(Math.round(reloaded.x)).toBe(Math.round(saved.x));
  expect(await firstPiece()).toBe(`무대의 ${COAT}`);

  // 다른 추천 코디로 바꾼 뒤 최근 코디 카드로 다시 입혀도 같은 모습이다.
  await page.getByRole("button", { name: "옷 목록 크게 올리기" }).click();
  await page.getByRole("button", { name: "추천 코디", exact: true }).click();
  await page.getByRole("list", { name: "추천 코디" }).getByRole("button").nth(2).click();
  await expect(coatOnStage).toHaveCount(0);
  await page.getByRole("button", { name: "최근 입혀 본 코디", exact: true }).click();
  const recents = page.getByRole("list", { name: "최근 입혀 본 코디" }).getByRole("button");
  await recents.nth(1).click();
  await expect(coatOnStage).toBeVisible();
  // 무대 빈 자리를 짧게 눌러 시트를 기본으로 내린 뒤(무대 크기를 저장 때와 같게) 잰다.
  const stageBox = await box(page.getByTestId("coordi-stage"));
  await page.mouse.click(stageBox.x + 30, stageBox.y + 140);
  await expect(page.getByRole("button", { name: "전체", exact: true })).toHaveCount(0);
  await expect
    .poll(async () => Math.round((await box(coatOnStage)).width))
    .toBe(Math.round(saved.width));
  expect(await firstPiece()).toBe(`무대의 ${COAT}`);

  // 「내 코디」 에 담고, 옷을 비운 뒤 다시 입혀도 같은 모습이다.
  await page.getByRole("button", { name: "내 코디", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "내 코디" });
  await sheet.getByRole("button", { name: "지금 코디 담기", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("내 코디에 저장했어요");
  await sheet.getByRole("button", { name: "닫기" }).click();
  await page.getByRole("button", { name: "옷 비우기" }).click();
  await expect(stagePieces(page)).toHaveCount(0);
  await page.getByRole("button", { name: "내 코디", exact: true }).click();
  await sheet
    .getByRole("button", { name: /코디 입히기$/ })
    .first()
    .click();
  await expect(coatOnStage).toBeVisible();
  const again = await box(coatOnStage);
  expect(Math.round(again.width)).toBe(Math.round(saved.width));
  expect(await firstPiece()).toBe(`무대의 ${COAT}`);

  // 「취소」 는 바꾼 것을 쓰지 않는다.
  await page.getByRole("button", { name: "조정하기", exact: true }).click();
  await expect(page.getByRole("heading", { name: "옷 조정" })).toBeVisible();
  await page.getByRole("button", { name: "초기화" }).click();
  await page.getByRole("button", { name: "좌우 반전" }).click();
  await page.getByRole("button", { name: "취소", exact: true }).click();
  await expect(page).toHaveURL(/\/fitting\/coordi/);
  const cancelled = await box(coatOnStage);
  expect(Math.round(cancelled.width)).toBe(Math.round(saved.width));
  expect(await firstPiece()).toBe(`무대의 ${COAT}`);
});
