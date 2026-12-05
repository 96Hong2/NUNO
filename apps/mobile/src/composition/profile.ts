import { toKstDateString } from "@nuno/clock";
import {
  checkNickname,
  finishOnboarding,
  markTourSeen,
  readProfile,
  readProfileDetails,
  resetTourSeen,
  saveBirthDate,
  saveNickname,
  saveProfileEditWithNickname,
  saveStyleTags,
  type NicknameCheck,
  type NicknameSave,
  type ProfileDetails,
  type ProfileEdit,
  type ProfileState,
} from "@nuno/profile";
import { hasApiServer } from "../adapters/api-client";
import { fakeNicknameAvailability, serverNickname } from "../adapters/nickname-availability";
import type { SocialProvider } from "../adapters/social-signup";
import { systemClock } from "../adapters/system-clock";
import {
  sendInitialAccountVisibility,
  sessionToken,
  signInWithSocialAccount,
  type SocialSignInOutcome,
} from "./account";
import { getDeviceDb } from "./device-db";
import { recordUsage } from "./usage";

/** 오늘 한국 날짜 `YYYY-MM-DD`. 생년월일 칸의 끝 날짜로 쓴다. */
export function todayKst(): string {
  return toKstDateString(systemClock.now());
}

export async function loadProfile(): Promise<ProfileState> {
  const { db } = await getDeviceDb();
  return readProfile(db);
}

export type { SocialProvider };

// 간편 가입 버튼을 눌렀는지는 이 실행 동안만 기억한다. 닉네임을 저장하기 전에 앱을 다시 열면 가입 화면부터 다시 본다.
let signedUp = false;
// 간편 가입으로 들어간 서버 계정에 이미 있던 닉네임. 닉네임 화면 칸을 처음 채울 때 쓴다.
let serverNicknameOnSignup: string | null = null;

/** 온보딩 단계를 정할 때 넘기는 간편 가입 여부. */
export function isSignedUp(): boolean {
  return signedUp;
}

/**
 * 「카카오로 시작하기」, 「Google로 시작하기」. 서버 주소가 있는 빌드는 서버 계정으로 로그인하고,
 * 그 계정에 닉네임이 있으면 기억해 둔다. 서버 주소가 없는 빌드는 서버 계정 없이 다음 화면으로 간다.
 * 로그인하지 못하면 결과만 돌려주고 간편 가입 화면에 머문다.
 */
export async function startSocialSignup(provider: SocialProvider): Promise<SocialSignInOutcome> {
  serverNicknameOnSignup = null;
  if (!hasApiServer()) {
    signedUp = true;
    return "signedIn";
  }
  const outcome = await signInWithSocialAccount(provider);
  if (outcome !== "signedIn" && outcome !== "deletionCancelled") return outcome;
  const token = await sessionToken();
  // 닉네임을 읽지 못해도 가입은 이어 간다. 칸이 비어 있을 뿐이다.
  serverNicknameOnSignup = token
    ? await serverNickname(token)
        .read()
        .catch(() => null)
    : null;
  signedUp = true;
  return outcome;
}

/** 닉네임 화면 칸의 처음 값. 다시 가입한 서버 계정이면 그 계정의 닉네임이다. */
export function signupNickname(): string {
  return serverNicknameOnSignup ?? "";
}

/** 닉네임 화면 「‹」 와 설정 「앱 초기화」: 간편 가입 기억을 비워 간편 가입 화면부터 다시 본다. */
export function cancelSocialSignup(): void {
  signedUp = false;
  serverNicknameOnSignup = null;
}

/** 로그인한 서버 계정의 닉네임 주소. 서버 주소가 없거나 로그인 전이면 null 이다. */
async function openServerNickname() {
  if (!hasApiServer()) return null;
  const token = await sessionToken();
  return token ? serverNickname(token) : null;
}

/** 닉네임 화면 「중복 확인」. 로그인 전이면 기기 안 가짜 목록으로 본다. */
export async function checkNicknameAvailability(value: string): Promise<NicknameCheck> {
  return checkNickname((await openServerNickname()) ?? fakeNicknameAvailability, value);
}

/** 닉네임 화면 「다음」: 서버 계정 닉네임과 마이 프로필 이름으로 저장한다. */
export async function submitNickname(value: string): Promise<NicknameSave> {
  const { db } = await getDeviceDb();
  return saveNickname(db, await openServerNickname(), value);
}

export async function submitBirthDate(value: string): Promise<void> {
  const { db } = await getDeviceDb();
  await saveBirthDate(db, value, todayKst());
  recordUsage({ name: "birth_date_entered", props: {} });
  // 간편 가입 뒤 생년월일을 넣는 순간 계정 공개 범위의 첫 값을 보낸다. 실패해도 서버 빈 값은 닫힌 채다.
  void sendInitialAccountVisibility(value, todayKst()).catch(() => undefined);
}

/** 스타일 단계 「건너뛰기」: 태그 없이 온보딩을 끝낸다. 「다음」 과 「나중에 고를게요」 는 옷 고르기 단계로 간다. */
export async function finishStyleStep(): Promise<void> {
  const { db } = await getDeviceDb();
  await finishOnboarding(db);
}

/** 스타일 단계 「다음」 과 마이 「내 해시태그」 의 「저장」: 태그만 저장한다. 온보딩은 완성 룩 단계에서 끝난다. */
export async function saveStyleChoice(tags: readonly string[]): Promise<void> {
  const { db } = await getDeviceDb();
  await saveStyleTags(db, tags);
}

/** 처음 둘러보기를 끝까지 넘기거나 닫았을 때. */
export async function completeTour(): Promise<void> {
  const { db } = await getDeviceDb();
  await markTourSeen(db);
}

/** 설정 「사용법 다시 보기」: 본 표시를 지운다. 홈이 보이면 처음 둘러보기가 다시 열린다. */
export async function replayTour(): Promise<void> {
  const { db } = await getDeviceDb();
  await resetTourSeen(db);
}

/** 「프로필 편집」 시트가 여는 소개와 프로필 링크. */
export async function loadProfileDetails(): Promise<ProfileDetails> {
  const { db } = await getDeviceDb();
  return readProfileDetails(db);
}

/** 「프로필 편집」 의 「저장」. 이름을 바꾸면 서버 계정 닉네임도 바꾼다. */
export async function submitProfileEdit(edit: ProfileEdit): Promise<NicknameSave> {
  const { db } = await getDeviceDb();
  return saveProfileEditWithNickname(db, await openServerNickname(), edit);
}
