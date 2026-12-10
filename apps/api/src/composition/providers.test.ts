import { describe, expect, it } from "vitest";
import { openRealProvider } from "./providers.ts";

// worker 는 작업을 받은 공급사 설정 줄의 (공급사, 모델)로 어댑터를 연다. 목록에 없는 모델이면 열지 않는다.
describe("실제 공급사 열기", () => {
  const env = { OPENAI_API_KEY: "sk-test" };

  it("목록에 있는 두 모델은 열고, 목록에 없는 모델은 열지 않는다", () => {
    expect(openRealProvider(env, "openai", "gpt-image-2.5-sunburst")?.name).toBe("openai");
    expect(openRealProvider(env, "openai", "gpt-image-2.6-sunburst")?.name).toBe("openai");
    expect(openRealProvider(env, "openai", "gpt-image-1")).toBeNull();
  });

  it("키가 없으면 목록에 있는 모델도 열지 않는다", () => {
    expect(openRealProvider({}, "openai", "gpt-image-2.5-sunburst")).toBeNull();
  });
});
