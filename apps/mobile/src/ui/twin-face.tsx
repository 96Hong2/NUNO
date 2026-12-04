import type { PresetTwinKey } from "@nuno/twin";
import { Image, StyleSheet, View } from "react-native";
import { twinAssetsFor } from "./twin-assets";
import { useTwinHairs } from "./use-twin-hairs";

/**
 * 프리셋 트윈 얼굴 원. 그 트윈의 저장한 헤어 칸 사진을 키워 얼굴이 원 가운데 오게 자른다.
 * 「내 트윈」 시트와 같은 비율이다.
 */
export function TwinFace({ twinKey, size }: { twinKey: PresetTwinKey; size: number }) {
  const twinHairs = useTwinHairs();
  return (
    <View style={[styles.face, { width: size, height: size, borderRadius: size / 2 }]}>
      <Image
        source={twinAssetsFor(twinKey, twinHairs[twinKey]).base}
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
