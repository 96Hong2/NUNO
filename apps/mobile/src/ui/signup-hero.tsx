import { useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import { LOOK_PHOTOS } from "./sample-assets";

/**
 * 간편 가입 화면 위쪽에 겹쳐 놓는 트윈 룩 사진. 왼쪽, 가운데(맨 앞), 오른쪽 순서다.
 * 가운데는 실사 트윈, 양옆은 인형 트윈이고 모자 없이 머리가 잘 보이는 룩을 고른다. 트윈 그림을 바꾸면 이 키만 고친다.
 */
export const SIGNUP_HERO_LOOKS = ["noel-co", "yuna-p06", "moa-co"] as const;

const RATIO = 900 / 1205;

/**
 * 트윈이 옷을 입은 룩 사진 석 장을 부채꼴로 겹친 카드. 앱이 무엇을 하는지 첫 화면에서 보여 준다.
 * 남은 높이에 맞춰 가운데 카드 크기를 정하고, 양옆 카드는 0.78 배로 6도 기울여 뒤에 둔다.
 */
export function SignupHero() {
  const [area, setArea] = useState({ width: 0, height: 0 });
  const centerWidth = Math.max(0, Math.min(area.width * 0.52, area.height * 0.9 * RATIO));
  const sideWidth = centerWidth * 0.78;
  const shift = centerWidth * 0.5;
  const [left, center, right] = SIGNUP_HERO_LOOKS.map((key) => LOOK_PHOTOS[key]);
  return (
    <View aria-hidden style={styles.area} onLayout={(event) => setArea(event.nativeEvent.layout)}>
      {centerWidth > 0 ? (
        <>
          <Card
            source={left}
            width={sideWidth}
            style={{ transform: [{ translateX: -shift }, { rotate: "-6deg" }] }}
          />
          <Card
            source={right}
            width={sideWidth}
            style={{ transform: [{ translateX: shift }, { rotate: "6deg" }] }}
          />
          <Card source={center} width={centerWidth} />
        </>
      ) : null}
    </View>
  );
}

function Card({
  source,
  width,
  style,
}: {
  source: (typeof LOOK_PHOTOS)[string];
  width: number;
  style?: { transform: ({ translateX: number } | { rotate: string })[] };
}) {
  return (
    <View style={[styles.card, { width, height: width / RATIO }, style]}>
      {source ? <Image source={source} resizeMode="cover" style={styles.fill} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  area: { flex: 1, alignItems: "center", justifyContent: "center" },
  card: {
    position: "absolute",
    overflow: "hidden",
    borderRadius: 14,
    borderWidth: 3,
    borderColor: "#FFFFFF",
    backgroundColor: "#CDB9BA",
    boxShadow: "0 8px 24px rgba(23, 21, 23, 0.14)",
  },
  fill: { width: "100%", height: "100%" },
});
