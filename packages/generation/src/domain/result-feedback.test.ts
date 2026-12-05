import { describe, expect, it } from "vitest";
import { resultFeedbackNote, resultFeedbackNoteCount } from "./result-feedback";

describe("「기타」 글", () => {
  it("「기타」 일 때만 앞뒤 공백을 걷은 글을 보내고, 공백뿐이면 보내지 않는다", () => {
    expect(resultFeedbackNote("other", "  가방이 달라요 ")).toBe("가방이 달라요");
    expect(resultFeedbackNote("other", "   ")).toBeNull();
    expect(resultFeedbackNote("wrong_garment", "가방이 달라요")).toBeNull();
    expect(resultFeedbackNote("inappropriate", "가방이 달라요")).toBeNull();
  });

  it("글자 수는 「n/200」 꼴이다", () => {
    expect(resultFeedbackNoteCount("")).toBe("0/200");
    expect(resultFeedbackNoteCount("가방이 달라요")).toBe("7/200");
  });
});
