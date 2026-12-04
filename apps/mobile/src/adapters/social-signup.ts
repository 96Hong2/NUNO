export type SocialProvider = "kakao" | "google";

/**
 * 가짜 간편 가입. 카카오와 Google SDK 를 부르지 않고 바로 성공을 돌려준다. 서버 계정도 만들지 않는다.
 * 실제 로그인을 붙일 때 이 함수만 바꾼다.
 */
export function fakeSocialSignup(provider: SocialProvider): Promise<{ provider: SocialProvider }> {
  return Promise.resolve({ provider });
}
