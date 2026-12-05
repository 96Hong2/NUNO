import type { TestProviderOption } from "@nuno/generation";
import { apiRequest } from "../adapters/api-client";
import { canDevSignIn, sessionToken } from "./account";

// 설정 「시험 도구」 의 「생성 공급사」. 개발 서버(NUNO_DEV_ROUTES=1)의 /v1/dev 주소만 부른다.
// 고른 값은 서버가 사용자마다 두고, 그 사용자의 다음 「이대로 입히기」 접수부터 쓴다.

/** 「생성 공급사」 줄을 보일지. 시험 계정 로그인을 보이는 빌드(웹 개발 빌드, 기기 시험 빌드)와 같다 */
export function canChooseTestProvider(): boolean {
  return canDevSignIn();
}

/** 고를 수 있는 공급사 목록. 로그인 전이거나 서버에 닿지 못하면 null 이다 */
export async function loadTestProviders(): Promise<TestProviderOption[] | null> {
  const token = await sessionToken();
  if (!token) return null;
  const result = await apiRequest<{ providers: TestProviderOption[] }>("/v1/dev/providers", { token });
  return result.ok ? result.data.providers : null;
}

export async function chooseTestProvider(configId: string): Promise<boolean> {
  const token = await sessionToken();
  if (!token) return false;
  const result = await apiRequest("/v1/dev/provider-choice", {
    method: "PUT",
    token,
    body: { configId },
  });
  return result.ok;
}
