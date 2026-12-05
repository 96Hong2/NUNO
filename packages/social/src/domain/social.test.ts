import { describe, expect, it } from "vitest";
import {
  emptyFollowText,
  followButtonLabel,
  followRowLine,
  formatFollowCount,
  splitWornItems,
  stepPage,
  toggleFollow,
  tryOnMessage,
} from "./social";

describe("formatFollowCount", () => {
  it("만 아래는 쉼표, 만부터는 소수 첫째 자리까지 버림한 「만」 이다", () => {
    expect(formatFollowCount(0)).toBe("0");
    expect(formatFollowCount(999)).toBe("999");
    expect(formatFollowCount(1_000)).toBe("1,000");
    expect(formatFollowCount(9_400)).toBe("9,400");
    expect(formatFollowCount(9_999)).toBe("9,999");
    expect(formatFollowCount(10_000)).toBe("1만");
    expect(formatFollowCount(42_000)).toBe("4.2만");
    expect(formatFollowCount(42_999)).toBe("4.2만");
    expect(formatFollowCount(99_950)).toBe("9.9만");
    expect(formatFollowCount(123_456_789)).toBe("12,345.6만");
  });
});

describe("stepPage", () => {
  it("끝에서 다음은 처음, 처음에서 앞은 끝이다", () => {
    expect(stepPage(0, 3, 1)).toBe(1);
    expect(stepPage(2, 3, 1)).toBe(0);
    expect(stepPage(0, 3, -1)).toBe(2);
    expect(stepPage(0, 1, 1)).toBe(0);
    expect(stepPage(0, 0, 1)).toBe(0);
  });
});

describe("팔로우 단추와 목록 줄", () => {
  it("누르면 글자와 팔로워 수가 함께 바뀐다", () => {
    expect(toggleFollow({ following: false, followerCount: 9 })).toEqual({ following: true, followerCount: 10 });
    expect(toggleFollow({ following: true, followerCount: 10 })).toEqual({ following: false, followerCount: 9 });
    expect(toggleFollow({ following: true, followerCount: 0 })).toEqual({ following: false, followerCount: 0 });
    expect(followButtonLabel(true)).toBe("팔로잉");
    expect(followButtonLabel(false)).toBe("팔로우");
  });

  it("나를 팔로우하는 사람 줄에만 「나를 팔로우해요」 가 붙는다", () => {
    expect(followRowLine({ followsMe: true, followerCount: 1_800 })).toBe("나를 팔로우해요. 팔로워 1,800명");
    expect(followRowLine({ followsMe: false, followerCount: 42_000 })).toBe("팔로워 4.2만명");
  });

  it("빈 목록 글은 검색 중이면 「찾는 이름이 없어요」 다", () => {
    expect(emptyFollowText("followers", true)).toBe("찾는 이름이 없어요");
    expect(emptyFollowText("followers", false)).toBe("아직 팔로워가 없어요");
    expect(emptyFollowText("following", false)).toBe("아직 팔로잉한 사람이 없어요");
  });
});

describe("트윈에 입혀 보기", () => {
  const sample = (key: string) => ({ id: `s:${key}`, name: key, category: "top", direct: false });
  const direct = { id: null, name: "직접 넣은 가방", category: "bag", direct: true };

  it("견본 옷 키만 고르고 직접 등록 옷 수를 센다", () => {
    expect(splitWornItems([sample("w21"), direct, sample("w05")])).toEqual({
      sampleKeys: ["w21", "w05"],
      directCount: 1,
    });
    expect(splitWornItems([direct, direct])).toEqual({ sampleKeys: [], directCount: 2 });
    expect(splitWornItems([])).toEqual({ sampleKeys: [], directCount: 0 });
  });

  it("직접 등록 옷을 뺀 수만큼 문구에 덧붙인다", () => {
    expect(tryOnMessage("리아", 0)).toBe("리아의 룩으로 바꿨어요");
    expect(tryOnMessage("리아", 1)).toBe("리아의 룩으로 바꿨어요. 직접 등록한 옷 1벌은 빼고 입혔어요");
    expect(tryOnMessage("리아", 3)).toBe("리아의 룩으로 바꿨어요. 직접 등록한 옷 3벌은 빼고 입혔어요");
  });
});
