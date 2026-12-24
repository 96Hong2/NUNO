import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// 기대값은 plan_UX13 M1: 트윈 여섯과 헤어 칸마다 다리 윤곽이 있고, 무릎부터 발목 가까이까지 두 다리를 담는다.
const TWINS = join(import.meta.dirname, "../../assets/twins");
const outline = JSON.parse(readFileSync(join(TWINS, "leg-outline.json"), "utf8")) as {
  step: number;
  unit: number;
  items: Record<string, { top: number; rows: [number, number, number, number][] }>;
};
const cells = readdirSync(TWINS)
  .flatMap((twin) => {
    const hair = join(TWINS, twin, "hair");
    return [
      twin,
      ...(existsSync(hair) ? readdirSync(hair).map((cell) => `${twin}/hair/${cell}`) : []),
    ];
  })
  .filter((key) => existsSync(join(TWINS, key, "mask.png")));

describe("트윈 다리 윤곽", () => {
  it("그림이 있는 칸과 윤곽이 있는 칸이 같다", () => {
    expect(cells.length).toBeGreaterThanOrEqual(6);
    expect(Object.keys(outline.items).sort()).toEqual([...cells].sort());
  });

  it.each(cells)("%s: 무릎 위부터 발목까지 줄마다 왼다리와 오른다리가 차례로 있다", (key) => {
    const item = outline.items[key];
    if (!item) throw new Error(`${key} 윤곽이 없어요`);
    const { pose } = JSON.parse(readFileSync(join(TWINS, key, "landmarks.json"), "utf8")) as {
      pose: number[][];
    };
    const y = (a: number, b: number) => ((pose[a]?.[1] ?? 0) + (pose[b]?.[1] ?? 0)) / 2;
    expect(item.top).toBeLessThan(y(25, 26));
    expect(item.top + (item.rows.length - 1) * outline.step).toBeGreaterThan(y(27, 28));
    for (const row of item.rows) {
      const [a, b, c, d] = row;
      expect(a).toBeLessThan(b);
      expect(b).toBeLessThanOrEqual(c);
      expect(c).toBeLessThan(d);
      expect(d).toBeLessThan(outline.unit);
    }
  });
});
