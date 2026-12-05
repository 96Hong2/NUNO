import { describe, expect, it } from "vitest";
import {
  challengeHeadline,
  challengeJoinedText,
  challengeOptInLabel,
  challengeSlot,
} from "./challenge";

describe("챌린지 문구", () => {
  it("카드 첫 줄과 체크 줄", () => {
    expect(challengeHeadline("가을 레이어드")).toBe("이번 주 챌린지: 가을 레이어드");
    expect(challengeOptInLabel("가을 레이어드")).toBe("「가을 레이어드」 챌린지에 올리기");
  });

  it("참여한 사람 수는 세 자리마다 쉼표를 찍는다", () => {
    expect(challengeJoinedText(0)).toBe("아직 참여한 사람이 없어요");
    expect(challengeJoinedText(1)).toBe("1명이 입어봤어요");
    expect(challengeJoinedText(999)).toBe("999명이 입어봤어요");
    expect(challengeJoinedText(1000)).toBe("1,000명이 입어봤어요");
    expect(challengeJoinedText(2316)).toBe("2,316명이 입어봤어요");
    expect(challengeJoinedText(1234567)).toBe("1,234,567명이 입어봤어요");
  });
});

describe("챌린지 카드 자리", () => {
  it("넷째 카드 뒤, 넷보다 적으면 맨 뒤다", () => {
    expect(challengeSlot(0)).toBe(0);
    expect(challengeSlot(3)).toBe(3);
    expect(challengeSlot(4)).toBe(4);
    expect(challengeSlot(10)).toBe(4);
  });
});
