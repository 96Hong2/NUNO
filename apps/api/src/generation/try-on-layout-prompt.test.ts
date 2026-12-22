import { SAMPLE_GARMENTS } from "@nuno/outfit";
import { describe, expect, it } from "vitest";
import { tryOnLayoutPrompt } from "./try-on-layout-prompt.ts";

const item = (id: string, slot: string, layer: number, wear?: string) => ({
  id,
  name: "앱이 보낸 이름",
  slot,
  layer,
  uploadId: `00000000-0000-4000-8000-${String(layer + 1).padStart(12, "0")}`,
  ...(wear ? { wear } : {}),
});
const prompt = (items: unknown[], promptVersion = 2) => tryOnLayoutPrompt({ items, promptVersion });

describe("무대 그림을 함께 보내는 지시문", () => {
  it("옷은 겹침 순서로 번호를 매기고 무대 그림은 그다음 번호다. 옷 이름은 넣지 않는다", () => {
    const made = prompt([item("s:w58", "outer", 2), item("s:w57", "top", 1), item("g:1", "bottom", 0)]);
    expect(made).toContain("Image 2: bottom.\nImage 3: top.\nImage 4: outerwear.\nImage 5: the user's intended layout");
    expect(made).toContain("Keep the top (Image 3) untucked over the bottom (Image 2).");
    expect(made).not.toContain(SAMPLE_GARMENTS.w58.name);
    expect(made).not.toContain("앱이 보낸 이름");
  });

  it("상의를 하의 밑으로 보내면 넣어 입기, 착용 방식을 고르면 그 문장을 적는다", () => {
    const made = prompt([
      item("g:1", "top", 0),
      item("g:2", "bottom", 1),
      item("g:3", "bag", 2, "cross"),
      item("g:4", "eyes", 3, "on_head"),
    ]);
    expect(made).toContain("Tuck the top (Image 2) into the bottom (Image 3).");
    expect(made).toContain("Wear the bag (Image 4) crossbody");
    expect(made).toContain("Push the eyewear (Image 5) up onto the top of the head");
    expect(made).toContain("changed only where an item physically sits on the head");
  });

  it("다리 옷, 목도리, 장갑, 모자는 겹침 순서에 맞는 착용 문장을 적는다", () => {
    const inner = prompt([
      item("g:1", "legwear", 0),
      item("g:2", "shoes", 1),
      item("g:3", "neck", 2),
      item("g:4", "outer", 3),
      item("g:5", "hands", 4),
      item("g:6", "head", 5),
    ]);
    expect(inner).toContain("The legwear (Image 2) goes inside the shoes (Image 3).");
    expect(inner).toContain("with its loose ends inside the outerwear (Image 5)");
    expect(inner).toContain("Wear the gloves (Image 6) on both hands.");
    expect(inner).toContain("Wear the headwear (Image 7) on the head.");
    const over = prompt([
      item("g:1", "shoes", 0),
      item("g:2", "legwear", 1),
      item("g:3", "outer", 2),
      item("g:4", "neck", 3),
    ]);
    expect(over).toContain("The legwear (Image 3) is worn over the shoes (Image 2)");
    expect(over).toContain("draped outside the outerwear (Image 4)");
  });

  it("옷이 한 벌이면 옷 그림은 2번, 무대 그림은 3번이다", () => {
    const made = prompt([item("g:1", "top", 0)]);
    expect(made).toContain("Image 2: the selected item.");
    expect(made).toContain("placement as shown in Image 3");
  });

  it("읽을 수 없는 입력 목록이면 만들지 않는다", () => {
    expect(prompt([item("g:1", "top", 0)], 1)).toBeNull();
    expect(prompt([])).toBeNull();
    expect(prompt([item("g:1", "top", 0), item("g:2", "bottom", 0)])).toBeNull();
  });
});
