import { describe, expect, it } from "vitest";
import { PROVIDER_CATALOG } from "./provider-catalog.ts";
import { MAX_UPLOADS_PER_JOB } from "./upload-check.ts";

// 시도 시작은 설정 줄의 예약 원가만큼 하루 예산을 잡고, 끝나면 그 예약을 풀고 청구액을 확정 합에 더한다.
// 청구액이 예약보다 크면 예산 상한 판정을 지난 뒤 확정 합이 상한을 넘을 수 있다.
describe("공급사 예약 원가", () => {
  // FASHN 은 옷 한 벌마다 청구하고, 나머지는 옷 수와 상관없이 한 장 값이다.
  it.each(PROVIDER_CATALOG.map((entry) => [entry.provider, entry] as const))(
    "%s: 한 번 부르기의 가장 큰 청구액보다 작지 않다",
    (_name, entry) => {
      const garments = entry.provider === "fashn" ? MAX_UPLOADS_PER_JOB : 1;
      expect(entry.priceUsd).toBeGreaterThanOrEqual(entry.chargeUsd * garments);
    },
  );
});
