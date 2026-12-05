import { describe, expect, it } from "vitest";
import {
  POST_SAVED,
  POST_UNSAVED,
  SAVE_FAILED,
  SAVED_EMPTY,
  SAVED_POSTS_CLOSED,
  savedCountLabel,
  savedTabLabel,
  toggleSave,
  TRIED_EMPTY,
  TRIED_REWORN,
} from "./saves";

describe("게시물 저장", () => {
  it("북마크를 누르면 켜고 끄며 수가 하나씩 오르내린다", () => {
    expect(toggleSave({ saved: false, saveCount: 7 })).toEqual({ saved: true, saveCount: 8 });
    expect(toggleSave({ saved: true, saveCount: 8 })).toEqual({ saved: false, saveCount: 7 });
  });

  it("수가 0 일 때 끄면 0 에 머문다", () => {
    expect(toggleSave({ saved: true, saveCount: 0 })).toEqual({ saved: false, saveCount: 0 });
  });

  it("탭 글자는 수를 모르면 이름만, 알면 이름과 천 단위 쉼표 수다", () => {
    expect(savedTabLabel("liked", null)).toBe("좋아요");
    expect(savedTabLabel("saved", 0)).toBe("저장 0");
    expect(savedTabLabel("tried", 12)).toBe("입혀 본 코디 12");
    expect(savedTabLabel("liked", 1234)).toBe("좋아요 1,234");
    expect(savedCountLabel(3)).toBe("3개");
    expect(savedCountLabel(1234)).toBe("1,234개");
  });

  it("알림과 빈 상태 글은 와이어프레임 문구다", () => {
    expect(POST_SAVED).toBe("게시물을 저장했어요. 마이의 「게시물 저장」에서 볼 수 있어요");
    expect(POST_UNSAVED).toBe("게시물 저장을 취소했어요");
    expect(SAVED_EMPTY).toBe("아직 없어요");
    expect(TRIED_EMPTY).toBe("「입혀 보기」로 입힌 코디가 여기에 모여요");
    expect(TRIED_REWORN).toBe("입혀 본 코디를 다시 담았어요");
    expect(SAVE_FAILED).toBe("게시물을 저장하지 못했어요. 다시 시도해 주세요");
    expect(SAVED_POSTS_CLOSED).toBe("지금은 게시물 저장을 볼 수 없어요");
  });
});
