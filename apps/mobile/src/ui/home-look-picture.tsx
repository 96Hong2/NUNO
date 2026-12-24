import { HOME_LOOK_BADGE } from "@nuno/lookbook";
import { samplePiece, type SampleGarmentKey } from "@nuno/outfit";
import type { PresetTwinKey } from "@nuno/twin";
import { useMemo } from "react";
import {
  Image,
  StyleSheet,
  View,
  type ImageSourcePropType,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import type { ChosenHomeLook } from "../composition/lookbook";
import { buildCatalog } from "./coordi-catalog";
import { CoordiStage } from "./coordi-stage";
import { CHERRY } from "./garment-card";
import { HomeIcon } from "./line-icon";
import { PhotoEdgeFill } from "./photo-edge-fill";
import { ONBOARDING_LOOK_PHOTOS } from "./sample-assets";
import { ServerPhoto } from "./server-photo";
import { Text } from "./text";

/**
 * 홈 화면 룩 그림. 오린 그림이 있으면 그것을 흰 바탕에, 없으면 원본(서명 주소 사진, 착장 사진)을 그린다.
 * fit 이 contain 이면 상자 안에 비율 그대로 넣고(홈 무대), cover 면 칸을 채운다(카드).
 * contain 으로 원본을 그릴 때는 사진 끝 줄을 늘려 뒤에 깔아, 사진 상자 바깥도 사진 배경으로 채운다.
 * 서명 주소 기한이 지나 원본이 열리지 않으면 onError 를 부른다.
 */
export function HomeLookPicture({
  chosen,
  label,
  fit,
  style,
  onError,
}: {
  chosen: ChosenHomeLook;
  label: string;
  fit: "contain" | "cover";
  style?: StyleProp<ViewStyle>;
  onError?: () => void;
}) {
  const catalog = useMemo(() => new Map(buildCatalog([]).map((item) => [item.key, item])), []);
  const look = chosen.look;
  let picture = null;
  let backdrop: ImageSourcePropType | null = null;
  if (chosen.cutoutUri) {
    picture = <Image source={{ uri: chosen.cutoutUri }} resizeMode="contain" style={styles.fill} />;
  } else if (look?.kind === "server") {
    backdrop = { uri: look.look.imageUrl };
    picture = (
      <ServerPhoto
        uri={look.look.imageUrl}
        resizeMode={fit}
        style={styles.fill}
        onError={onError}
      />
    );
  } else if (look?.kind === "device") {
    const photo = look.look.photoKey ? ONBOARDING_LOOK_PHOTOS[look.look.photoKey] : undefined;
    backdrop = photo ?? null;
    picture = photo ? (
      <Image source={photo} resizeMode={fit} style={styles.fill} />
    ) : (
      <CoordiStage
        thumbnail
        twinKey={look.look.twinKey as PresetTwinKey}
        outfit={look.look.items.map((item) => samplePiece(item.sampleKey as SampleGarmentKey))}
        catalog={catalog}
      />
    );
  }
  return (
    <View role="img" aria-label={label} style={[styles.frame, style]}>
      {fit === "contain" && backdrop ? (
        <PhotoEdgeFill testID="home-look-backdrop" source={backdrop} />
      ) : null}
      {picture}
    </View>
  );
}

/**
 * 「홈 화면」 배지. tile 은 목록 보기 칸 왼쪽 위의 글자 배지,
 * page 는 룩북 크게 보기 쪽수 알약 옆의 집 아이콘 배지다.
 */
export function HomeLookBadge({ variant }: { variant: "tile" | "page" }) {
  return (
    <View
      testID="home-look-badge"
      style={[badge.base, variant === "tile" ? badge.tile : badge.page]}
    >
      {variant === "page" ? (
        <View style={badge.icon}>
          <HomeIcon color="#fff" />
        </View>
      ) : null}
      <Text style={[badge.label, variant === "page" && badge.labelPage]}>{HOME_LOOK_BADGE}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: "hidden", backgroundColor: "#fff" },
  fill: { width: "100%", height: "100%" },
});

const badge = StyleSheet.create({
  base: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: CHERRY,
  },
  tile: {
    position: "absolute",
    left: 6,
    top: 6,
    height: 20,
    paddingHorizontal: 7,
    borderRadius: 10,
  },
  page: { height: 24, paddingLeft: 4, paddingRight: 9, borderRadius: 12, gap: 1 },
  // 24 칸 집 아이콘을 16 으로 줄인다
  icon: {
    width: 16,
    height: 16,
    alignItems: "center",
    justifyContent: "center",
    transform: [{ scale: 0.66 }],
  },
  label: { color: "#fff", fontSize: 11, fontWeight: "700" },
  labelPage: { fontSize: 12 },
});
