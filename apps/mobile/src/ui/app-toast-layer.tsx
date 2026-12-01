import type { ReactNode } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { FullWindowOverlay } from "react-native-screens";

/**
 * 맨 앞 알림을 그리는 층. RN Modal 은 앱 화면 위에 따로 창을 띄워, 앱 화면 안에 그린 알림을 가린다.
 * iOS 는 FullWindowOverlay 로 창의 맨 위 subview 에 그린다. 알림 밖 자리는 누름을 아래로 넘긴다.
 * FullWindowOverlay 는 처음 붙을 때만 창 맨 위로 들어가고, 뒤에 뜬 Modal 은 그 위에 쌓인다.
 * 그래서 stamp(알림 번호와 열린 시트 수)가 바뀔 때마다 층을 새로 붙여 다시 맨 위로 올린다.
 * 층의 accessibilityViewIsModal 기본값이 켜져 있어, 끄지 않으면 VoiceOver 가 뒤 화면과 시트를 읽지 못한다.
 * Android 는 FullWindowOverlay 가 없어 앱 화면 안에 그린다(Modal 이 열려 있으면 가려진다).
 */
export function ToastLayer({ children, stamp }: { children: ReactNode; stamp: string }) {
  if (Platform.OS === "ios")
    return (
      <FullWindowOverlay key={stamp} unstable_accessibilityContainerViewIsModal={false}>
        {children}
      </FullWindowOverlay>
    );
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {children}
    </View>
  );
}
