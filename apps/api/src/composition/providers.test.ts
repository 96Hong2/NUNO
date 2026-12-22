import { describe, expect, it } from "vitest";
import { openRealProvider, realProviderChoice } from "./providers.ts";

// worker 는 작업을 받은 공급사 설정 줄의 (공급사, 모델)로 어댑터를 연다. 목록에 없는 모델이면 열지 않는다.
describe("실제 공급사 열기", () => {
  const env = { OPENAI_API_KEY: "sk-test" };

  it("목록에 있는 두 모델은 열고, 목록에 없는 모델은 열지 않는다", () => {
    expect(openRealProvider(env, "openai", "gpt-image-2.5-sunburst")?.name).toBe("openai");
    expect(openRealProvider(env, "openai", "gpt-image-2.6-sunburst")?.name).toBe("openai");
    expect(openRealProvider(env, "openai", "gpt-image-1")).toBeNull();
  });

  it("무대 그림을 함께 보내는 지시문은 그 줄로 받은 작업만 쓴다", () => {
    const layout = realProviderChoice(env, "openai", "gpt-image-2.5-sunburst+layout");
    expect(layout).toMatchObject({ model: "gpt-image-2.5-sunburst+layout", layoutPrompt: true });
    expect(layout.provider?.name).toBe("openai");
    for (const model of ["gpt-image-2.5-sunburst", "gpt-image-2.6-sunburst"]) {
      expect(realProviderChoice(env, "openai", model)).toMatchObject({ layoutPrompt: false });
    }
  });

  it("무대 그림을 함께 보내는 줄은 공급사에 실제 모델 이름을 보낸다", async () => {
    const sent: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (_url, init) => {
      sent.push((JSON.parse(init?.body as string) as { model: string }).model);
      return Promise.resolve(Response.json({ error: { code: "moderation_blocked" } }, { status: 400 }));
    };
    try {
      const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]);
      const provider = openRealProvider(env, "openai", "gpt-image-2.5-sunburst+layout");
      await provider?.generate(
        { twinImage: jpeg, garmentImages: [jpeg], prompt: "p", layoutImage: jpeg },
        new AbortController().signal,
      );
    } finally {
      globalThis.fetch = original;
    }
    expect(sent).toEqual(["gpt-image-2.5-sunburst"]);
  });

  it("키가 없으면 목록에 있는 모델도 열지 않는다", () => {
    expect(openRealProvider({}, "openai", "gpt-image-2.5-sunburst")).toBeNull();
  });
});
