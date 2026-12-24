import { HOME_LOOK_CHANGE, HOME_LOOK_DEFAULT_TITLE, HOME_LOOK_LABEL } from "@nuno/lookbook";
import { isPresetTwinKey, presetTwin } from "@nuno/twin";
import { Pressable, StyleSheet, View } from "react-native";
import type { HomeLookView } from "../composition/lookbook";
import { CHERRY } from "./garment-card";
import { HomeLookPicture } from "./home-look-picture";
import { HomeIcon } from "./line-icon";
import { COLOR, SPACE } from "./theme";
import { TwinOutfitPhoto } from "./twin-outfit-photo";
import { Text } from "./text";

/** 카드와 시트에 보일 홈 화면 룩 제목. 서버에 닿지 못해 룩을 모르면 「홈 화면 룩」 이다 */
export function homeLookTitle(home: HomeLookView): string {
  if (!home.chosen) return HOME_LOOK_DEFAULT_TITLE;
  return home.chosen.look?.title ?? HOME_LOOK_LABEL;
}

/**
 * 피팅룸 「룩북」 칸 맨 위 「홈 화면 룩」 카드. 왼쪽 흰 사진 칸, 오른쪽 「홈 화면 룩」 알약, 제목, 트윈 이름, 「다른 룩으로 바꾸기」.
 * 고르지 않았으면 대표 트윈의 기본 코디다. 사진을 누르면 onOpen, 단추를 누르면 onChange 다.
 */
export function HomeLookCard({
  home,
  onOpen,
  onChange,
  onExpired,
}: {
  home: HomeLookView;
  onOpen: () => void;
  onChange: () => void;
  onExpired: () => void;
}) {
  const chosen = home.chosen;
  const twinKey = chosen ? chosen.twinKey : home.rep;
  const twinName = twinKey && isPresetTwinKey(twinKey) ? presetTwin(twinKey).name : null;
  const title = homeLookTitle(home);
  return (
    <View testID="home-look-card" style={styles.card}>
      <Pressable
        role="button"
        aria-label="홈 화면 룩 크게 보기"
        onPress={onOpen}
        style={styles.photo}
      >
        {chosen ? (
          <HomeLookPicture
            chosen={chosen}
            label={`${HOME_LOOK_LABEL}, ${title}`}
            fit="cover"
            style={styles.fill}
            onError={onExpired}
          />
        ) : (
          <TwinOutfitPhoto
            twinKey={home.rep}
            look={home.repLook}
            label={`${HOME_LOOK_LABEL}, ${HOME_LOOK_DEFAULT_TITLE}`}
            style={styles.fill}
          />
        )}
      </Pressable>
      <View style={styles.text}>
        <View style={styles.pill}>
          <View style={styles.pillIcon}>
            <HomeIcon color={CHERRY} />
          </View>
          <Text style={styles.pillLabel}>{HOME_LOOK_LABEL}</Text>
        </View>
        <Text numberOfLines={2} style={styles.title}>
          {title}
        </Text>
        {twinName ? <Text style={styles.twin}>{twinName}</Text> : null}
        <Pressable role="button" onPress={onChange} style={styles.change}>
          <Text style={styles.changeLabel}>{HOME_LOOK_CHANGE}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    gap: 14,
    marginHorizontal: SPACE.gutter,
    marginTop: SPACE.s4,
    marginBottom: 14,
    padding: SPACE.s12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#EDEAE7",
    backgroundColor: "#fff",
  },
  photo: {
    width: 104,
    height: 138,
    borderRadius: 12,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#EDEAE7",
    backgroundColor: "#fff",
  },
  fill: { width: "100%", height: "100%" },
  text: { flex: 1, minWidth: 0, alignItems: "flex-start", gap: SPACE.s4, paddingVertical: 2 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    height: 24,
    paddingLeft: 5,
    paddingRight: 9,
    borderRadius: 12,
    backgroundColor: "#F7E9EC",
  },
  pillIcon: {
    width: 16,
    height: 16,
    alignItems: "center",
    justifyContent: "center",
    transform: [{ scale: 0.6 }],
  },
  pillLabel: { fontSize: 12, fontWeight: "700", color: CHERRY },
  title: { marginTop: SPACE.s4, fontSize: 15, lineHeight: 21, fontWeight: "700", color: COLOR.ink },
  twin: { fontSize: 13, color: COLOR.muted },
  change: {
    marginTop: "auto",
    height: 36,
    paddingHorizontal: 14,
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: COLOR.neutral,
  },
  changeLabel: { fontSize: 13, fontWeight: "600", color: COLOR.ink },
});
