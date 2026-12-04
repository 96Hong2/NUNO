/** 기기에 저장한 프로필 한 줄. */
export interface ProfileState {
  birthDate: string | null;
  displayName: string | null;
  styleTags: string[];
  onboardingDone: boolean;
  tourSeen: boolean;
}

/** 앱을 켰을 때 먼저 보일 자리. 루트 레이아웃과 첫 경로가 이 값 하나로 가른다. */
export type OnboardingStep = "signup" | "nickname" | "birthDate" | "twin" | "done";

/**
 * 간편 가입 → 닉네임 → 생년월일 → 트윈 순서로 정한다.
 * 가입을 마쳤다는 표시는 닉네임(display_name)이 저장됐는지로 본다. 간편 가입 버튼을 누른 것은 기기에 남기지 않고
 * signedUp 으로 받는다. 온보딩을 마쳤거나 생년월일을 이미 넣은 기존 설치는 가입 화면을 띄우지 않는다.
 */
export function nextOnboardingStep(profile: ProfileState, signedUp = false): OnboardingStep {
  if (profile.onboardingDone) return "done";
  if (profile.birthDate !== null) return "twin";
  if (profile.displayName === null) return signedUp ? "nickname" : "signup";
  return "birthDate";
}
