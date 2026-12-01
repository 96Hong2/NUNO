import type { ReactNode } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { FullWindowOverlay } from "react-native-screens";

/**
 * 맨 앞 알림을 그리는 층. RN Modal 은 앱 화면 위에 따로 창을 띄워, 앱 화면 안에 그린 알림을 가린다.
 * iOS 는 FullWindowOverlay 로 Modal 창보다 위 창에 그린다. 알림 밖 자리는 누름을 아래로 넘긴다.
 * Android 는 FullWindowOverlay 가 없어 앱 화면 안에 그린다(Modal 이 열려 있으면 가려진다).
 */
export function ToastLayer({ children }: { children: ReactNode }) {
  if (Platform.OS === "ios") return <FullWindowOverlay>{children}</FullWindowOverlay>;
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {children}
    </View>
  );
}
