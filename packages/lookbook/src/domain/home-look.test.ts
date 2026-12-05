import { describe, expect, it } from "vitest";
import { homeLookFirst, homeLookKey, resolveHomeLook, type SavedHomeLook } from "./home-look";

interface Row {
  key: string;
  name: string;
}
const keyOf = (row: Row) => row.key;
const rows = (...keys: string[]): Row[] => keys.map((key, index) => ({ key, name: `${key}${index}` }));

describe("homeLookKey", () => {
  it("서버 완성 룩은 결과 ID, 기기 저장 룩은 룩 키로 정한다", () => {
    expect(homeLookKey({ kind: "server", resultId: "R1" })).toBe("r:R1");
    expect(homeLookKey({ kind: "device", key: "device:L1" })).toBe("device:L1");
  });
});

describe("homeLookFirst", () => {
  it("홈 화면 룩 하나만 맨 앞으로 옮기고 나머지 순서는 지킨다", () => {
    const moved = homeLookFirst(rows("a", "b", "c", "d"), keyOf, "c");
    expect(moved.map(keyOf)).toEqual(["c", "a", "b", "d"]);
  });

  it("같은 키 줄이 둘이면 첫 줄만 옮긴다", () => {
    const moved = homeLookFirst(rows("a", "r:1", "b", "r:1"), keyOf, "r:1");
    expect(moved.map((row) => row.name)).toEqual(["r:11", "a0", "b2", "r:13"]);
  });

  it("없거나 이미 맨 앞이거나 고르지 않았으면 순서가 그대로이고 새 목록을 준다", () => {
    const list = rows("a", "b");
    for (const key of ["z", "a", null]) {
      const moved = homeLookFirst(list, keyOf, key);
      expect(moved.map(keyOf)).toEqual(["a", "b"]);
      expect(moved).not.toBe(list);
    }
  });
});

describe("resolveHomeLook", () => {
  const saved = (lookKey: string, repTwin = "harin"): SavedHomeLook => ({
    lookKey,
    repTwin,
    cutoutPath: null,
  });
  const list = rows("device:L1", "r:R1", "r:R2");

  it("고르지 않았으면 none 이다", () => {
    expect(resolveHomeLook(null, list, keyOf, "harin", true)).toEqual({ state: "none" });
  });

  it("목록에 있으면 그 룩이다", () => {
    expect(resolveHomeLook(saved("r:R2"), list, keyOf, "harin", true)).toEqual({
      state: "found",
      look: list[2],
    });
  });

  it("서버 룩을 다 읽었는데 없으면 풀린다", () => {
    expect(resolveHomeLook(saved("r:R9"), list, keyOf, "harin", true)).toEqual({
      state: "released",
    });
  });

  it("대표 트윈이 고른 때와 다르면 목록에 있어도 풀린다", () => {
    expect(resolveHomeLook(saved("r:R1", "serin"), list, keyOf, "harin", true)).toEqual({
      state: "released",
    });
  });

  it("서버 룩을 읽지 못했으면 서버 룩 키는 지키고, 기기 룩 키는 목록에 없을 때 풀린다", () => {
    expect(resolveHomeLook(saved("r:R9"), list, keyOf, "harin", false)).toEqual({
      state: "unread",
    });
    expect(resolveHomeLook(saved("device:L9"), list, keyOf, "harin", false)).toEqual({
      state: "released",
    });
    expect(resolveHomeLook(saved("r:R1"), list, keyOf, "harin", false)).toEqual({
      state: "found",
      look: list[1],
    });
  });
});
