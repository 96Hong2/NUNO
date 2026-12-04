import { toKstDateString } from "@nuno/clock";
import {
  checkNickname,
  finishOnboarding,
  markTourSeen,
  readProfile,
  readProfileDetails,
  saveBirthDate,
  saveDisplayName,
  saveProfileEdit,
  saveStyleTags,
  type NicknameCheck,
  type ProfileDetails,
  type ProfileEdit,
  type ProfileState,
} from "@nuno/profile";
import { fakeNicknameAvailability } from "../adapters/nickname-availability";
import { fakeSocialSignup, type SocialProvider } from "../adapters/social-signup";
import { systemClock } from "../adapters/system-clock";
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

/** 온보딩 단계를 정할 때 넘기는 간편 가입 여부. */
export function isSignedUp(): boolean {
  return signedUp;
}

/** 「카카오로 시작하기」, 「Google로 시작하기」. 가짜 어댑터라 언제나 성공한다. */
export async function startSocialSignup(provider: SocialProvider): Promise<void> {
  await fakeSocialSignup(provider);
  signedUp = true;
}

/** 닉네임 화면 「‹」 와 설정 「앱 초기화」: 간편 가입 기억을 비워 간편 가입 화면부터 다시 본다. */
export function cancelSocialSignup(): void {
  signedUp = false;
}

/** 닉네임 화면 「중복 확인」. */
export function checkNicknameAvailability(value: string): Promise<NicknameCheck> {
  return checkNickname(fakeNicknameAvailability, value);
}

/** 닉네임 화면 「다음」: 닉네임을 마이 프로필 이름으로 저장한다. */
export async function submitNickname(value: string): Promise<void> {
  const { db } = await getDeviceDb();
  await saveDisplayName(db, value);
}

export async function submitBirthDate(value: string): Promise<void> {
  const { db } = await getDeviceDb();
  await saveBirthDate(db, value, todayKst());
  recordUsage({ name: "birth_date_entered", props: {} });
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

/** 「프로필 편집」 시트가 여는 소개와 프로필 링크. */
export async function loadProfileDetails(): Promise<ProfileDetails> {
  const { db } = await getDeviceDb();
  return readProfileDetails(db);
}

/** 「프로필 편집」 의 「저장」. */
export async function submitProfileEdit(edit: ProfileEdit): Promise<void> {
  const { db } = await getDeviceDb();
  await saveProfileEdit(db, edit);
}
