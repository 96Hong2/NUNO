import { fixedClock } from "@nuno/clock/testing";
import { describe, expect, it } from "vitest";
import {
  deletionNoticeRows,
  deletionRecordState,
  deletionRequestNotice,
  isDeletionFinished,
  isSignedIn,
  parseDeletionRecord,
  provisionalDeletionRecord,
  serializeDeletionRecord,
  signInNotice,
} from "./account-deletion";

// 기대값은 plan_T8 의 「계정 삭제」 화면 줄과 「계정 삭제가 끝났어요」 시트 조건이다.
// 서버 신청은 기한을 신청 7일 뒤로 적고, 기한 시각부터는 다시 로그인해도 취소되지 않는다.

const REQUESTED_AT = "2026-12-01T03:00:00.000Z";
const DUE_AT = "2026-12-08T03:00:00.000Z";
const MARKER = 4242;
const record = { requestedAt: REQUESTED_AT, dueAt: DUE_AT, installMarker: MARKER, confirmed: true };

describe("deletionNoticeRows", () => {
  it("유상 잔액과 보관 기간이 있으면 줄 넷을 이 순서로 보인다", () => {
    expect(deletionNoticeRows(1200, 30)).toEqual([
      { key: "looks", label: "완성 룩과 룩북", badge: "모두 삭제" },
      { key: "uploads", label: "완성 룩을 만들 때 올린 옷 사진", badge: "모두 삭제" },
      { key: "paidGold", label: "충전한 골드 1,200", badge: "환불 신청 가능" },
      {
        key: "provider",
        label: "AI 업체에 보낸 기록",
        badge: "보낸 날부터 30일 뒤 업체가 삭제해요",
      },
    ]);
  });

  it("유상 잔액이 0 이하이거나 모르면 「충전한 골드 N」 줄이 없다", () => {
    for (const balance of [0, -4, null]) {
      expect(deletionNoticeRows(balance, 30).map((row) => row.key)).toEqual([
        "looks",
        "uploads",
        "provider",
      ]);
    }
    expect(deletionNoticeRows(1, 30).map((row) => row.label)).toContain("충전한 골드 1");
  });

  it("열린 공유 링크가 있으면 골드 줄 다음, AI 업체 줄 앞에 「공유 링크 N개」 를 둔다", () => {
    const rows = deletionNoticeRows(1200, 30, 2);
    expect(rows.map((row) => row.key)).toEqual([
      "looks",
      "uploads",
      "paidGold",
      "shareLinks",
      "provider",
    ]);
    expect(rows[3]).toEqual({
      key: "shareLinks",
      label: "공유 링크 2개",
      badge: "바로 공유 종료돼요",
    });
  });

  it("열린 공유 링크가 0개이거나 읽지 못하면 「공유 링크」 줄이 없다", () => {
    for (const links of [0, null]) {
      expect(deletionNoticeRows(1200, 30, links).map((row) => row.key)).not.toContain("shareLinks");
    }
  });

  it("보관 기간을 모르면 「AI 업체에 보낸 기록」 줄이 없다", () => {
    expect(deletionNoticeRows(50, null).map((row) => row.key)).toEqual([
      "looks",
      "uploads",
      "paidGold",
    ]);
  });
});

describe("계정 삭제 신청 기록", () => {
  it("적은 기록을 그대로 다시 읽는다", () => {
    expect(parseDeletionRecord(serializeDeletionRecord(record))).toEqual(record);
  });

  it("없거나 깨졌거나 시각이 아닌 기록은 없는 것으로 본다", () => {
    for (const text of [
      null,
      "",
      "{",
      "null",
      "[]",
      JSON.stringify({ requestedAt: REQUESTED_AT }),
      JSON.stringify({ requestedAt: REQUESTED_AT, dueAt: "다음 주" }),
      JSON.stringify({ requestedAt: 1, dueAt: DUE_AT }),
      // 설치 표지가 없는 기록은 어느 설치가 적었는지 알 수 없다.
      JSON.stringify({ requestedAt: REQUESTED_AT, dueAt: DUE_AT, confirmed: true }),
      JSON.stringify({ ...record, installMarker: "4242" }),
      JSON.stringify({ ...record, confirmed: undefined }),
    ]) {
      expect(parseDeletionRecord(text)).toBeNull();
    }
  });

  it("기한 1밀리초 전에는 끝나지 않았고, 기한 시각부터 끝났다", () => {
    const due = Date.parse(DUE_AT);
    expect(isDeletionFinished(record, fixedClock(new Date(due - 1)).now())).toBe(false);
    expect(isDeletionFinished(record, fixedClock(new Date(due)).now())).toBe(true);
    expect(isDeletionFinished(record, fixedClock(new Date(due + 60_000)).now())).toBe(true);
  });

  it("신청 직후는 끝나지 않았다", () => {
    expect(isDeletionFinished(record, fixedClock(new Date(REQUESTED_AT)).now())).toBe(false);
  });
});

describe("로그인 결과 알림", () => {
  it("삭제 기한 안에 다시 로그인하면 이어 가며 「계정 삭제를 취소했어요」 를 띄운다", () => {
    expect(isSignedIn("deletionCancelled")).toBe(true);
    expect(signInNotice("deletionCancelled")).toBe("계정 삭제를 취소했어요");
  });

  it("기한이 지난 계정은 이어 가지 않고 「삭제된 계정이에요」 를 띄운다", () => {
    expect(isSignedIn("accountDeleted")).toBe(false);
    expect(signInNotice("accountDeleted")).toBe("삭제된 계정이에요");
  });

  it("그냥 로그인하면 알림이 없고, 실패하면 이어 가지 않는다", () => {
    expect(isSignedIn("signedIn")).toBe(true);
    expect(signInNotice("signedIn")).toBeNull();
    expect(isSignedIn("failed")).toBe(false);
  });
});

describe("앱을 열 때 신청 기록 판정", () => {
  const at = (iso: string, offsetMs = 0) => fixedClock(new Date(Date.parse(iso) + offsetMs)).now();
  const text = serializeDeletionRecord(record);

  it("같은 설치가 적은 기록은 기한 전에는 waiting, 기한부터 finished 다", () => {
    expect(deletionRecordState(text, MARKER, at(DUE_AT, -1))).toBe("waiting");
    expect(deletionRecordState(text, MARKER, at(DUE_AT))).toBe("finished");
  });

  it("다른 설치가 적었거나 깨진 기록은 기한이 지나도 discard 다", () => {
    expect(deletionRecordState(text, MARKER + 1, at(DUE_AT, 60_000))).toBe("discard");
    expect(deletionRecordState("{", MARKER, at(DUE_AT, 60_000))).toBe("discard");
  });

  it("기록이 없으면 none 이다", () => {
    expect(deletionRecordState(null, MARKER, at(DUE_AT))).toBe("none");
  });

  it("신청을 보내기 전 임시 기록은 지금 + 7일을 기한으로 적고 서버 응답 전으로 표시한다", () => {
    const now = at(REQUESTED_AT);
    expect(provisionalDeletionRecord(now, MARKER)).toEqual({
      requestedAt: REQUESTED_AT,
      dueAt: DUE_AT,
      installMarker: MARKER,
      confirmed: false,
    });
  });
});

describe("계정 삭제 신청 결과 알림", () => {
  it("성공, 토큰 거절(401), 그 밖의 실패를 서로 다른 문구로 알린다", () => {
    expect(deletionRequestNotice("requested")).toBe("계정 삭제를 신청했어요");
    expect(deletionRequestNotice("signedOut")).toBe(
      "로그아웃됐어요. 계정 삭제 신청이 이미 접수됐을 수 있어요",
    );
    expect(deletionRequestNotice("failed")).toBe(
      "계정 삭제를 신청하지 못했어요. 잠시 후 다시 시도해 주세요",
    );
  });
});
