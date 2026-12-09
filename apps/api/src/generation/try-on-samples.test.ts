import { SAMPLE_GARMENTS, slotLayer, slotOf, type SampleGarment } from "@nuno/outfit";
import { describe, expect, it } from "vitest";
import { SAMPLE_TRY_ON, SLOT_LAYER } from "./try-on-samples.ts";

describe("서버에 옮긴 견본 옷 값", () => {
  it("견본 옷 이름, 무대 자리, 세로 범위가 @nuno/outfit 의 견본 목록과 같다", () => {
    const app = Object.fromEntries(
      Object.entries(SAMPLE_GARMENTS).map(([key, garment]: [string, SampleGarment]) => {
        const slot = slotOf(garment.category, garment.slot);
        const stage = garment.stage ? [garment.stage.top, garment.stage.bottom] : [];
        return [key, [garment.name, slot, ...stage]];
      }),
    );
    expect(SAMPLE_TRY_ON).toEqual(app);
  });

  it("자리의 기본 겹침 순위가 @nuno/outfit 과 같다", () => {
    for (const [slot, rank] of Object.entries(SLOT_LAYER)) {
      expect(slotLayer(slot as keyof typeof SLOT_LAYER)).toBe(rank);
    }
    // 앱 쪽에만 있는 자리가 없다: 견본 옷이 쓰는 자리가 모두 서버 표에 있다
    const used = new Set(Object.values(SAMPLE_TRY_ON).map(([, slot]) => slot));
    for (const slot of used) expect(Object.keys(SLOT_LAYER)).toContain(slot);
  });
});
