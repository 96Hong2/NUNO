import { Platform, Switch as NativeSwitch, type SwitchProps } from "react-native";

/** 켜고 끄는 스위치. react-native 의 Switch 가 아이폰에 넘기지 않는 aria-label 을 이름으로 넘긴다 */
export function Switch(props: SwitchProps) {
  const name = props["aria-label"];
  return (
    <NativeSwitch
      {...props}
      {...(Platform.OS !== "web" && name ? { accessibilityLabel: name } : null)}
    />
  );
}
