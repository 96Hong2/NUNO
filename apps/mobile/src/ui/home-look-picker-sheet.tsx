import { HOME_LOOK_DEFAULT_TITLE, HOME_LOOK_LABEL, HOME_LOOK_PICKER_GUIDE } from "@nuno/lookbook";
import type { ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { BookLook, HomeLookView } from "../composition/lookbook";
import { BookLookImage } from "./book-look-image";
import { CHERRY } from "./garment-card";
import { OverlaySheet } from "./overlay-sheet";
import { COLOR } from "./theme";
import { TwinOutfitPhoto } from "./twin-outfit-photo";
import { Text } from "./text";

/**
 * 「홈 화면 룩」 시트. 첫 칸 「기본 코디」 뒤에 「모든 룩」 3열 격자(홈 화면 룩이 1번째)다.
 * 지금 홈 화면 룩 칸은 체리색 테두리와 오른쪽 위 체크다. 칸을 누르면 onPick(룩, 기본 코디면 null)이다.
 */
export function HomeLookPickerSheet({
  visible,
  home,
  looks,
  currentKey,
  onPick,
  onClose,
}: {
  visible: boolean;
  home: HomeLookView;
  /** 홈 화면 룩을 맨 앞에 둔 「모든 룩」 */
  looks: readonly BookLook[];
  /** 지금 홈 화면 룩의 룩 키. 고르지 않았거나 그 룩이 목록에 없으면 null */
  currentKey: string | null;
  onPick: (look: BookLook | null) => void;
  onClose: () => void;
}) {
  const cell = (
    key: string,
    label: string,
    on: boolean,
    onPress: () => void,
    picture: ReactNode,
  ) => (
    <Pressable
      key={key}
      role="radio"
      aria-checked={on}
      aria-label={label}
      onPress={onPress}
      style={[styles.cell, on && styles.cellOn]}
    >
      {picture}
      {on ? (
        <View style={styles.check}>
          <Text style={styles.checkMark}>✓</Text>
        </View>
      ) : null}
    </Pressable>
  );

  return (
    <OverlaySheet visible={visible} title={HOME_LOOK_LABEL} onClose={onClose} maxHeight="90%">
      <Text style={styles.guide}>{HOME_LOOK_PICKER_GUIDE}</Text>
      <ScrollView style={styles.grid} contentContainerStyle={styles.gridBody}>
        {cell(
          "default",
          HOME_LOOK_DEFAULT_TITLE,
          // 서버를 읽지 못해 고른 룩이 목록에 없어도 「기본 코디」 는 고른 것이 아니다
          home.chosen === null,
          () => onPick(null),
          <View style={styles.defaultCell}>
            <TwinOutfitPhoto
              twinKey={home.rep}
              look={home.repLook}
              label={HOME_LOOK_DEFAULT_TITLE}
              style={styles.fill}
            />
            <Text style={styles.defaultLabel}>{HOME_LOOK_DEFAULT_TITLE}</Text>
          </View>,
        )}
        {looks.map((look) =>
          cell(
            look.key,
            look.title,
            look.key === currentKey,
            () => onPick(look),
            <BookLookImage look={look} />,
          ),
        )}
      </ScrollView>
    </OverlaySheet>
  );
}

const styles = StyleSheet.create({
  guide: { marginTop: -8, fontSize: 13, lineHeight: 18, color: COLOR.sub },
  grid: { maxHeight: 520 },
  gridBody: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingBottom: 8 },
  cell: {
    width: "31.5%",
    aspectRatio: 3 / 4,
    borderRadius: 12,
    overflow: "hidden",
    borderWidth: 2,
    borderColor: "transparent",
    backgroundColor: "#EEE",
  },
  cellOn: { borderColor: CHERRY },
  fill: { flex: 1 },
  defaultCell: { flex: 1, backgroundColor: "#fff" },
  // 그림 위에 얹으면 어두운 신발과 겹쳐 읽히지 않는다. 그림 아래 자기 줄을 둔다
  defaultLabel: {
    paddingVertical: 4,
    textAlign: "center",
    fontSize: 12,
    fontWeight: "700",
    color: COLOR.ink,
  },
  check: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: CHERRY,
  },
  checkMark: { color: "#fff", fontSize: 13, fontWeight: "800" },
});
