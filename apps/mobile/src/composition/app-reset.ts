import { deleteDeviceRecords, sessionToken, signOut } from "./account";
import { leaveChallenge } from "./challenge";
import { forgetOutfitMemory } from "./outfit";
import { cancelSocialSignup } from "./profile";
import { twinStorageReset } from "./twin";
import { forgetGarmentMemory } from "./wardrobe";

// 설정 「앱 초기화」. 시험할 때 이 휴대폰을 새로 설치한 상태로 되돌린다.

/**
 * 「앱 초기화」 를 보일지. 개발 빌드와 EXPO_PUBLIC_DEV_SIGN_IN=1 로 구운 기기 시험 빌드에서만 보인다.
 * 출시 빌드에서 사용자가 옷장을 한 번에 지우는 길을 만들지 않는다.
 */
export function canResetApp(): boolean {
  return __DEV__ || process.env.EXPO_PUBLIC_DEV_SIGN_IN === "1";
}

/**
 * 서버 계정과 서버 룩북은 지우지 않는다. 로그인돼 있으면 먼저 서버 로그아웃을 시도하고, 닿지 못해도 기기 쪽은 지운다.
 * 지우는 목록은 「이 휴대폰에서도 삭제」 와 같은 함수로 맞추고, 실행 동안의 기억(간편 가입, 되돌리기 기록,
 * 무대 트윈, 옷 초안, 옷장 칸 상한, 챌린지 참여)도 비운 뒤 그 값을 듣는 화면이 다시 읽게 한다.
 */
export async function resetApp(): Promise<boolean> {
  if (await sessionToken()) {
    try {
      await signOut();
    } catch {
      // 서버에 닿지 못해도 기기 쪽 초기화는 이어 간다.
    }
  }
  await deleteDeviceRecords();
  cancelSocialSignup();
  forgetOutfitMemory();
  forgetGarmentMemory();
  twinStorageReset();
  leaveChallenge();
  return true;
}
