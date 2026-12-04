import { describe, expect, it } from "vitest";
import { nextOnboardingStep, type ProfileState } from "./onboarding";

const fresh: ProfileState = {
  birthDate: null,
  displayName: null,
  styleTags: [],
  onboardingDone: false,
  tourSeen: false,
};

describe("nextOnboardingStep", () => {
  it("새 설치는 간편 가입, 닉네임, 생년월일, 트윈 순서로 간다", () => {
    expect(nextOnboardingStep(fresh)).toBe("signup");
    expect(nextOnboardingStep(fresh, true)).toBe("nickname");
    expect(nextOnboardingStep({ ...fresh, displayName: "은홍2" }, true)).toBe("birthDate");
    expect(nextOnboardingStep({ ...fresh, displayName: "은홍2" })).toBe("birthDate");
    expect(nextOnboardingStep({ ...fresh, displayName: "은홍2", birthDate: "2002-03-14" })).toBe(
      "twin",
    );
  });

  it("닉네임 없이 온보딩을 마친 기존 설치는 가입 화면 없이 바로 홈이다", () => {
    expect(nextOnboardingStep({ ...fresh, birthDate: "2002-03-14", onboardingDone: true })).toBe(
      "done",
    );
    expect(nextOnboardingStep({ ...fresh, onboardingDone: true })).toBe("done");
  });

  it("생년월일까지 넣고 온보딩 중인 기존 설치는 가입 화면 없이 트윈 고르기로 간다", () => {
    expect(nextOnboardingStep({ ...fresh, birthDate: "2002-03-14" })).toBe("twin");
  });
});
