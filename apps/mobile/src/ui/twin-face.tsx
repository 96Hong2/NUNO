import type { PresetTwinKey } from "@nuno/twin";
import { Image, StyleSheet, View } from "react-native";
import { TWIN_ASSETS } from "./twin-assets";

/**
 * 프리셋 트윈 얼굴 원. 기본 사진을 키워 얼굴이 원 가운데 오게 자른다(「내 트윈」 시트와 같은 비율).
 */
export function TwinFace({ twinKey, size }: { twinKey: PresetTwinKey; size: number }) {
  return (
    <View style={[styles.face, { width: size, height: size, borderRadius: size / 2 }]}>
      <Image
        source={TWIN_ASSETS[twinKey].base}
        style={{
          width: size * 3.2,
          height: size * 4.3,
          marginLeft: -size * 1.1,
          marginTop: -size * 0.25,
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  face: { overflow: "hidden", backgroundColor: "#F2F1EF" },
});
