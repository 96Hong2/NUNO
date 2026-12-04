import type { ReactNode } from "react";
import { Platform } from "react-native";
import { SafeAreaInsetsContext, type EdgeInsets } from "react-native-safe-area-context";

/** 웹 개발 빌드에서 아이폰 안전 영역을 흉내 낼 때 쓰는 기기 저장소 키. 값은 {"top":62,"bottom":34} 꼴이다 */
export const DEV_SAFE_AREA_KEY = "nuno.dev.safeArea";

function storedInsets(): EdgeInsets | null {
  if (!__DEV__ || Platform.OS !== "web" || typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(DEV_SAFE_AREA_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<EdgeInsets>;
    return { top: value.top ?? 0, bottom: value.bottom ?? 0, left: 0, right: 0 };
  } catch {
    return null;
  }
}

/**
 * 웹은 안전 영역이 늘 0 이라 머리 줄과 아래 고정 줄 자리를 아이폰처럼 볼 수 없다.
 * 웹 개발 빌드에서 저장소에 값이 있으면 그 값으로 안전 영역을 덮어 화면 시험이 아이폰 자리를 잰다.
 */
export function DevSafeArea({ children }: { children: ReactNode }) {
  const insets = storedInsets();
  if (!insets) return <>{children}</>;
  return <SafeAreaInsetsContext.Provider value={insets}>{children}</SafeAreaInsetsContext.Provider>;
}
