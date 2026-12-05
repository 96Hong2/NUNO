import { describe, expect, it } from "vitest";
import {
  generatedByNote,
  providerChosenMessage,
  providerDisplayName,
  providerOptionDetail,
  providerRowValue,
  providerSelectable,
  type TestProviderOption,
} from "./provider-choice";

const option = (patch: Partial<TestProviderOption>): TestProviderOption => ({
  configId: "c",
  provider: "openai",
  label: "OpenAI GPT-Image",
  priceUsd: 0.09,
  availability: "ready",
  releaseAllowed: true,
  isDefault: false,
  selected: false,
  ...patch,
});

describe("설정 「생성 공급사」", () => {
  it("시트 줄에 한 장 값(원)과 키 있음, API 키 미등록을 적는다", () => {
    expect(providerOptionDetail(option({}))).toBe("한 장 약 126원, API 키 등록됨");
    expect(providerOptionDetail(option({ availability: "key_missing", priceUsd: 0.045 }))).toBe(
      "한 장 약 63원, API 키 미등록",
    );
  });

  it("출시 설정에서 막는 공급사(Gemini)는 개발 시험 전용이라고 적는다", () => {
    expect(
      providerOptionDetail(option({ provider: "gemini", releaseAllowed: false, priceUsd: 0.039 })),
    ).toBe("한 장 약 55원, API 키 등록됨, 개발 시험 전용");
  });

  it("키가 없는 공급사는 고를 수 없다", () => {
    expect(providerSelectable(option({ availability: "key_missing" }))).toBe(false);
    expect(providerSelectable(option({}))).toBe(true);
  });

  it("줄 오른쪽에는 고른 공급사 이름, 가짜 공급사는 「개발 서버 가짜 공급사」 다", () => {
    expect(
      providerRowValue([option({}), option({ provider: "fake", label: "fake", selected: true })]),
    ).toBe("개발 서버 가짜 공급사");
    expect(providerDisplayName("fake", "fake")).toBe("개발 서버 가짜 공급사");
    expect(providerRowValue(null)).toBe("");
  });

  it("완성 룩 아래에 생성 공급사를 적고, 공급사를 모르거나 가짜 공급사면 적지 않는다", () => {
    expect(generatedByNote("seedream", "BytePlus Seedream")).toBe("생성 공급사: BytePlus Seedream");
    expect(generatedByNote(null, null)).toBeNull();
    expect(generatedByNote("fake", "fake")).toBeNull();
  });

  it("공급사를 고른 뒤 알림은 「다음 완성 룩부터 ○○로 만들어요」 다", () => {
    expect(providerChosenMessage("Google Gemini")).toBe(
      "다음 완성 룩부터 Google Gemini로 만들어요",
    );
  });
});
