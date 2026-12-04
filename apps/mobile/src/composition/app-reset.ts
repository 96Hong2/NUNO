import { deleteDeviceRecords, sessionToken, signOut } from "./account";
import { showTwinOnStage } from "./outfit";
import { cancelSocialSignup } from "./profile";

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
 * 지우는 목록은 「이 휴대폰에서도 삭제」 와 같은 함수로 맞추고, 실행 동안의 기억(간편 가입, 무대 트윈)도 비운다.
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
  showTwinOnStage(null);
  return true;
}
