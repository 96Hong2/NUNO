import { StyleSheet, View } from "react-native";
import type { BookLook } from "../composition/lookbook";
import { STAGE_PINK } from "./coordi-stage";
import { ServerPhoto } from "./server-photo";
import { LookImage } from "./look-image";

/**
 * 룩북의 룩 그림. 기기 견본 룩은 기존 룩 그림, 서버 완성 룩은 서명 주소 사진이다.
 * 서명 주소 기한이 지나 사진이 열리지 않으면 onError, 열리면 onLoad 를 부른다.
 */
export function BookLookImage({
  look,
  label,
  onLoad,
  onError,
}: {
  look: BookLook;
  label?: string;
  onLoad?: () => void;
  onError?: () => void;
}) {
  if (look.kind === "device") return <LookImage look={look.look} label={label} />;
  return (
    <View role="img" aria-label={label} style={styles.frame}>
      <ServerPhoto
        uri={look.look.imageUrl}
        resizeMode="contain"
        style={styles.fill}
        onLoad={onLoad}
        onError={onError}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1, overflow: "hidden", backgroundColor: STAGE_PINK },
  fill: { width: "100%", height: "100%" },
});
