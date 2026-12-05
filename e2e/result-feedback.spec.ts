import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { API_URL, makeResult, signInWithGold } from "./server-looks";

// 완성 룩 결과 화면의 「결과가 이상해요」 시트: 사유를 골라야 보낼 수 있고, 보내면 의견 줄이 하나 남으며 결과는 숨기지 않는다.
// 「불쾌하거나 부적절해요」 는 의견 표 대신 신고 표에 남는다.
// 시트를 연 사이 결과가 지워지면 재시도 문구를 반복하지 않고 찾지 못한 화면으로 바뀐다.
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/T11";
const COAT = { key: "w21", name: "그레이 더블 울 하프코트", category: "outer" };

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
// 웹에서는 사진 틀과 그 안 img 가 같은 이름이라 첫째 것만 본다.
const resultPhoto = (page: Page) => page.getByRole("img", { name: "완성 룩 사진" }).first();
const feedbackSheet = (page: Page) => page.getByRole("dialog", { name: "어떤 점이 이상한가요?" });

test("D1: 완성 룩 결과의 「결과가 이상해요」 는 사진 아래 「AI로 만든 이미지」 보다 아래 왼쪽에 있고, 시트를 열면 사유를 고르기 전에는 「보내기」 가 눌리지 않으며, 보내면 시트가 닫히고 「의견을 보냈어요」 가 뜨고 의견 줄이 하나 남는다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const token = await signInWithGold(page, 4);
  const jobId = await makeResult(page, token, COAT);
  await page.goto(`/generate/${jobId}`);
  await expect(resultPhoto(page)).toBeVisible();
  await expect(page.getByText("안전 확인 완료")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "신고", exact: true })).toHaveCount(0);

  // 「AI로 만든 이미지」 는 사진 바로 아래, 「결과가 이상해요」 는 그 아래 왼쪽에 있다.
  // 입은 옷 목록과의 순서는 기기에서 만든 작업이라 목록이 있는 make-look-v27 이 본다.
  const photoBox = await resultPhoto(page).boundingBox();
  const noteBox = await page.getByText("AI로 만든 이미지", { exact: true }).boundingBox();
  expect(photoBox && noteBox && noteBox.y >= photoBox.y + photoBox.height - 1).toBe(true);
  expect(photoBox && noteBox && noteBox.y - (photoBox.y + photoBox.height) < 16).toBe(true);
  const button = page.getByRole("button", { name: "결과가 이상해요" });
  await button.scrollIntoViewIfNeeded();
  const buttonBox = await button.boundingBox();
  const noteAfter = await page.getByText("AI로 만든 이미지", { exact: true }).boundingBox();
  expect(noteAfter && buttonBox && buttonBox.y >= noteAfter.y + noteAfter.height - 1).toBe(true);
  expect(photoBox && buttonBox && Math.abs(buttonBox.x - photoBox.x) < 2).toBe(true);
  await page.screenshot({ path: `${EVIDENCE}/d1-result-button.png` });

  await button.click();
  const sheet = feedbackSheet(page);
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("radio")).toHaveCount(4);
  for (const label of [
    "옷이 다르게 입혀졌어요",
    "몸이나 얼굴이 이상해요",
    "불쾌하거나 부적절해요",
    "기타",
  ]) {
    await expect(sheet.getByRole("radio", { name: label })).toHaveAttribute(
      "aria-checked",
      "false",
    );
  }
  await page.screenshot({ path: "docs/plans/evidence/UX3/C1/Y16-5-feedback-other-reason.png" });
  const send = sheet.getByRole("button", { name: "보내기" });
  await expect(send).toBeDisabled();
  await page.screenshot({ path: `${EVIDENCE}/d1-sheet-before-choice.png` });

  await sheet.getByRole("radio", { name: "몸이나 얼굴이 이상해요" }).click();
  await expect(sheet.getByRole("radio", { name: "몸이나 얼굴이 이상해요" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(send).toBeEnabled();
  await page.screenshot({ path: `${EVIDENCE}/d1-sheet-chosen.png` });

  await send.click();
  await expect(toast(page)).toHaveText("의견을 보냈어요");
  await expect(sheet).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/d1-sent-toast.png` });

  const view = await page.request.get(`${API_URL}/v1/generation-jobs/${jobId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const { resultId } = (await view.json()) as { resultId: string };
  expect(
    sql(
      `SELECT count(*) || ' ' || min(reason) FROM result_feedback WHERE result_id = '${resultId}'`,
    ),
  ).toBe("1 body_face");
  expect(sql(`SELECT count(*) FROM reports WHERE target_result_id = '${resultId}'`)).toBe("0");
  // 의견은 결과를 숨기지 않는다.
  await expect(resultPhoto(page)).toBeVisible();
});

test("「불쾌하거나 부적절해요」 를 골라 보내면 의견 표 대신 신고 표에 사유 other 로 1건 남고, 다시 보내도 1건이며 결과는 그대로 보인다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const token = await signInWithGold(page, 4);
  const jobId = await makeResult(page, token, COAT);
  await page.goto(`/generate/${jobId}`);
  await expect(resultPhoto(page)).toBeVisible();
  const view = await page.request.get(`${API_URL}/v1/generation-jobs/${jobId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const { resultId } = (await view.json()) as { resultId: string };

  for (const round of [1, 2]) {
    await page.getByRole("button", { name: "결과가 이상해요" }).click();
    const sheet = feedbackSheet(page);
    await sheet.getByRole("radio", { name: "불쾌하거나 부적절해요" }).click();
    await sheet.getByRole("button", { name: "보내기" }).click();
    await expect(toast(page)).toHaveText("의견을 보냈어요");
    await expect(sheet).toHaveCount(0);
    if (round === 1) await page.screenshot({ path: `${EVIDENCE}/inappropriate-sent.png` });
  }

  expect(
    sql(
      `SELECT count(*) || ' ' || min(reason) FROM reports WHERE target_result_id = '${resultId}'`,
    ),
  ).toBe("1 other");
  expect(sql(`SELECT count(*) FROM result_feedback WHERE result_id = '${resultId}'`)).toBe("0");
  expect(sql(`SELECT hidden_at IS NULL FROM generation_results WHERE id = '${resultId}'`)).toBe(
    "t",
  );
  await expect(resultPhoto(page)).toBeVisible();
});

for (const gone of [
  {
    slug: "deleted",
    name: "보관 기간이 끝나 지워지면",
    update: "storage_state = 'deleted', deleted_at = now()",
  },
  {
    slug: "hidden",
    name: "신고로 숨겨지면",
    update: "hidden_at = now(), hidden_reason = 'report'",
  },
]) {
  test(`시트를 연 사이 결과가 ${gone.name} 「보내기」 를 눌렀을 때 시트가 닫히고 찾지 못한 화면으로 바뀐다`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const token = await signInWithGold(page, 4);
    const jobId = await makeResult(page, token, COAT);
    await page.goto(`/generate/${jobId}`);
    await expect(resultPhoto(page)).toBeVisible();

    await page.getByRole("button", { name: "결과가 이상해요" }).click();
    const sheet = feedbackSheet(page);
    await sheet.getByRole("radio", { name: "기타" }).click();

    const view = await page.request.get(`${API_URL}/v1/generation-jobs/${jobId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const { resultId } = (await view.json()) as { resultId: string };
    sql(`UPDATE generation_results SET ${gone.update} WHERE id = '${resultId}'`);

    await sheet.getByRole("button", { name: "보내기" }).click();
    await expect(page.getByText("이 완성 룩을 찾지 못했어요")).toBeVisible();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByText("의견을 보내지 못했어요. 잠시 후 다시 시도해 주세요")).toHaveCount(
      0,
    );
    await page.screenshot({
      path: `${EVIDENCE}/result-gone-${gone.slug}.png`,
    });
    expect(sql(`SELECT count(*) FROM result_feedback WHERE result_id = '${resultId}'`)).toBe("0");
  });
}

test("「기타」 를 고르면 글 칸(0/200)이 나오고, 적은 글이 의견 줄에 사유 other 와 함께 저장된다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const token = await signInWithGold(page, 4);
  const jobId = await makeResult(page, token, COAT);
  await page.goto(`/generate/${jobId}`);
  await expect(resultPhoto(page)).toBeVisible();

  await page.getByRole("button", { name: "결과가 이상해요" }).click();
  const sheet = feedbackSheet(page);
  const note = sheet.getByRole("textbox", { name: "기타 내용" });
  await expect(note).toHaveCount(0);
  await sheet.getByRole("radio", { name: "몸이나 얼굴이 이상해요" }).click();
  await expect(note).toHaveCount(0);

  await sheet.getByRole("radio", { name: "기타" }).click();
  await expect(note).toBeVisible();
  await expect(note).toHaveAttribute("placeholder", "어떤 점이 이상한지 적어 주세요");
  await expect(note).toHaveAttribute("maxlength", "200");
  await expect(sheet.getByText("0/200", { exact: true })).toBeVisible();
  await page.screenshot({ path: "docs/plans/evidence/UX5/G/v9-e2e-1-note-field.png" });

  await note.fill("  가방 끈 색이 무대와 달라요 ");
  await expect(sheet.getByText("18/200", { exact: true })).toBeVisible();
  await page.screenshot({ path: "docs/plans/evidence/UX5/G/v9-e2e-2-note-typed.png" });
  await sheet.getByRole("button", { name: "보내기" }).click();
  await expect(toast(page)).toHaveText("의견을 보냈어요");
  await expect(sheet).toHaveCount(0);

  const view = await page.request.get(`${API_URL}/v1/generation-jobs/${jobId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const { resultId } = (await view.json()) as { resultId: string };
  expect(
    sql(`SELECT reason || '|' || note FROM result_feedback WHERE result_id = '${resultId}'`),
  ).toBe("other|가방 끈 색이 무대와 달라요");

  // 시트를 다시 열면 글 칸은 비어 있다.
  await page.getByRole("button", { name: "결과가 이상해요" }).click();
  await sheet.getByRole("radio", { name: "기타" }).click();
  await expect(note).toHaveValue("");
});
