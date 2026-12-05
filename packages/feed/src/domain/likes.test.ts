import { describe, expect, it } from "vitest";
import { likeOnDoubleTap, toggleLike } from "./likes";

describe("좋아요", () => {
  it("하트를 누르면 켜고 끄며 수가 하나씩 오르내린다", () => {
    expect(toggleLike({ liked: false, likeCount: 963 })).toEqual({ liked: true, likeCount: 964 });
    expect(toggleLike({ liked: true, likeCount: 964 })).toEqual({ liked: false, likeCount: 963 });
  });

  it("수는 0 아래로 내려가지 않는다", () => {
    expect(toggleLike({ liked: true, likeCount: 0 })).toEqual({ liked: false, likeCount: 0 });
  });

  it("두 번 누르기는 켜기만 한다", () => {
    expect(likeOnDoubleTap({ liked: false, likeCount: 2 })).toEqual({ liked: true, likeCount: 3 });
    const on = { liked: true, likeCount: 3 };
    expect(likeOnDoubleTap(on)).toEqual(on);
  });
});
