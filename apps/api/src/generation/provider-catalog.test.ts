import { describe, expect, it } from "vitest";
import { catalogEntry, defaultCatalogEntry, PROVIDER_CATALOG } from "./provider-catalog.ts";
import { MAX_UPLOADS_PER_JOB } from "./upload-check.ts";

// 시도 시작은 설정 줄의 예약 원가만큼 하루 예산을 잡고, 끝나면 그 예약을 풀고 청구액을 확정 합에 더한다.
// 청구액이 예약보다 크면 예산 상한 판정을 지난 뒤 확정 합이 상한을 넘을 수 있다.
describe("공급사 예약 원가", () => {
  // FASHN 은 옷 한 벌마다 청구하고, 나머지는 옷 수와 상관없이 한 장 값이다.
  it.each(PROVIDER_CATALOG.map((entry) => [`${entry.provider} ${entry.model}`, entry] as const))(
    "%s: 한 번 부르기의 가장 큰 청구액보다 작지 않다",
    (_name, entry) => {
      const garments = entry.provider === "fashn" ? MAX_UPLOADS_PER_JOB : 1;
      expect(entry.priceUsd).toBeGreaterThanOrEqual(entry.chargeUsd * garments);
    },
  );
});

// 쓸 모델은 공급사 설정 줄의 (공급사, 모델)이 정하고, 같은 공급사 줄 가운데 첫 줄이 기본 모델이다.
describe("공급사 목록의 모델 줄", () => {
  it("GPT Image 기본 모델은 2.5 다", () => {
    expect(defaultCatalogEntry("openai")?.model).toBe("gpt-image-2.5-sunburst");
  });

  it("2.5 와 2.6 은 모델로 따로 찾고, 목록에 없는 모델은 찾지 않는다", () => {
    expect(catalogEntry("openai", "gpt-image-2.5-sunburst")?.label).toBe("OpenAI GPT-Image 2.5");
    expect(catalogEntry("openai", "gpt-image-2.6-sunburst")?.label).toBe("OpenAI GPT-Image 2.6");
    expect(catalogEntry("openai", "gpt-image-9")).toBeNull();
    expect(defaultCatalogEntry("fake")).toBeNull();
  });

  it("(공급사, 모델) 쌍이 겹치지 않는다", () => {
    const pairs = PROVIDER_CATALOG.map((entry) => `${entry.provider}/${entry.model}`);
    expect(new Set(pairs).size).toBe(pairs.length);
  });

  // 키 상태와 출시 판정은 공급사 이름 하나로 묶어 보인다(availabilityMap). 같은 공급사 줄끼리 어긋나면 안 된다.
  it("같은 공급사 줄은 키 환경 변수와 출시 사용 여부가 같다", () => {
    for (const entry of PROVIDER_CATALOG) {
      const first = defaultCatalogEntry(entry.provider);
      expect([entry.keyEnv, entry.releaseAllowed]).toEqual([first?.keyEnv, first?.releaseAllowed]);
    }
  });
});
