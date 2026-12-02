import { describe, expect, it } from "vitest";
import { hasSignableTime, RESULT_URL_TTL_SECONDS, signedUrlExpiry } from "./signed-url.ts";

// 기대값은 plan_T13 D3 과 코드 리뷰 반영(보관 기한 1초 안쪽은 지난 것으로 본다)에서 가져온다.
const at = new Date("2030-03-01T10:00:10.700Z");

describe("서명 주소 기한", () => {
  it("notAfter 가 없으면 지금에서 10분 뒤 초에서 끝난다", () => {
    expect(signedUrlExpiry(at)).toBe(Math.floor(at.getTime() / 1000) + RESULT_URL_TTL_SECONDS);
    expect(hasSignableTime(at)).toBe(true);
  });

  it("notAfter 가 10분보다 이르면 그 초에서 끝나고, 1초 넘게 남았으면 주소를 줄 수 있다", () => {
    const due = new Date("2030-03-01T10:00:12.200Z");
    expect(signedUrlExpiry(at, due)).toBe(Math.floor(due.getTime() / 1000));
    expect(hasSignableTime(at, due)).toBe(true);
  });

  it("보관 기한이 아직 오지 않았어도 끝 초까지 1초가 안 남으면 주소를 주지 않는다", () => {
    expect(hasSignableTime(at, new Date("2030-03-01T10:00:11.200Z"))).toBe(false);
    expect(hasSignableTime(at, new Date("2030-03-01T10:00:11.999Z"))).toBe(false);
    expect(hasSignableTime(at, new Date("2030-03-01T10:00:12.000Z"))).toBe(true);
  });
});
