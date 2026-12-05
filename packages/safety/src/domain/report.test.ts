import { describe, expect, it } from "vitest";
import {
  chooseReportReason,
  EMPTY_REPORT_DRAFT,
  REPORT_REASONS,
  reportOutcomeMessage,
  reportOutcomeOf,
  reportPayload,
  SEEN_URL_MAX,
  showsSeenUrl,
} from "./report";

// 기대값은 plan_T8 설계 결정 17(사유 코드 여덟)과 PRD 「신고하기」 시트, 로드맵 T9 DoD 의 알림 문구다.
describe("「신고하기」 시트", () => {
  it("사유는 서버 코드 여덟이고 겹치지 않는다. 첫 사유가 기본으로 골라져 있다", () => {
    expect(REPORT_REASONS.map((option) => option.reason)).toEqual([
      "child_safety",
      "impersonation",
      "identity_theft",
      "personal_info",
      "seen_outside",
      "sexual",
      "rights_infringement",
      "other",
    ]);
    expect(new Set(REPORT_REASONS.map((option) => option.label)).size).toBe(8);
    expect(EMPTY_REPORT_DRAFT).toEqual({ reason: "child_safety", seenUrl: "" });
  });

  it("「앱 밖에서 봤어요」 에서만 주소 칸이 보이고, 다른 사유로 바꾸면 적은 주소를 비운다", () => {
    const outside = chooseReportReason(EMPTY_REPORT_DRAFT, "seen_outside");
    expect(showsSeenUrl(outside)).toBe(true);
    expect(showsSeenUrl(EMPTY_REPORT_DRAFT)).toBe(false);
    const typed = { ...outside, seenUrl: "https://example.com/a" };
    expect(chooseReportReason(typed, "seen_outside")).toBe(typed);
    expect(chooseReportReason(typed, "other")).toEqual({ reason: "other", seenUrl: "" });
  });

  it("주소는 「앱 밖에서 봤어요」 에서만 보내고, 공백만 있으면 보내지 않으며 상한을 넘지 않는다", () => {
    expect(reportPayload({ reason: "seen_outside", seenUrl: "  https://example.com/a " })).toEqual({
      reason: "seen_outside",
      seenUrl: "https://example.com/a",
    });
    expect(reportPayload({ reason: "seen_outside", seenUrl: "   " })).toEqual({
      reason: "seen_outside",
      seenUrl: null,
    });
    expect(reportPayload({ reason: "sexual", seenUrl: "https://example.com" })).toEqual({
      reason: "sexual",
      seenUrl: null,
    });
    const long = reportPayload({ reason: "seen_outside", seenUrl: "a".repeat(SEEN_URL_MAX + 10) });
    expect(long.seenUrl?.length).toBe(SEEN_URL_MAX);
  });

  it("보낸 뒤 알림은 성공, 이미 신고함, 그 밖의 실패 셋이다", () => {
    expect(reportOutcomeMessage(reportOutcomeOf(true, null))).toBe(
      "신고를 보냈어요. 사람이 확인해요",
    );
    expect(reportOutcomeMessage(reportOutcomeOf(false, "already_reported"))).toBe(
      "이미 신고한 게시물이에요",
    );
    expect(reportOutcomeOf(false, "not_found")).toBe("failed");
    expect(reportOutcomeOf(false, null)).toBe("failed");
  });

  it("댓글을 다시 신고하면 「이미 신고한 댓글이에요」 이고, 보낸 알림은 대상과 상관없이 같다", () => {
    expect(reportOutcomeMessage("already_reported", "comment")).toBe("이미 신고한 댓글이에요");
    expect(reportOutcomeMessage("sent", "comment")).toBe("신고를 보냈어요. 사람이 확인해요");
  });
});
