import { ActivityIndicator, Platform, View, type ActivityIndicatorProps } from "react-native";

/**
 * 진행 표시. 아이폰의 ActivityIndicator 는 aria-label 을 받지 않고 시스템 이름 「진행 중」 으로만 읽힌다.
 * 이름이 있으면 그 이름을 단 칸으로 감싸 무엇을 기다리는지 읽히게 한다.
 */
export function Spinner({ style, ...props }: ActivityIndicatorProps) {
  const name = props["aria-label"];
  if (Platform.OS === "web" || !name) return <ActivityIndicator {...props} style={style} />;
  return (
    <View accessible role="progressbar" aria-label={name} style={style}>
      <ActivityIndicator {...props} />
    </View>
  );
}
