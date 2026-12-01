import { presetTwin, type PresetTwinKey, type TwinParams } from "@nuno/twin";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState, type ComponentType } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View, type ColorValue } from "react-native";
import { loadCurrentTwin, loadTwinParams } from "../../../src/composition/twin";
import { useAppToast } from "../../../src/ui/app-toast";
import { BodyIcon, EyeIcon, FaceShapeIcon } from "../../../src/ui/line-icon";
import { TwinFigure } from "../../../src/ui/twin-figure";

const INK = "#151314";
const SUB = "#5F5C56";
const CARD = "#F6F5F3";

type EditTab = "shape" | "eye" | "body";

// 무대 아래 둥근 버튼. 「메이크업」, 「헤어」 는 1차 출시에 두지 않는다.
const QUICK: readonly {
  tab: EditTab;
  label: string;
  Icon: ComponentType<{ color: ColorValue }>;
}[] = [
  { tab: "shape", label: "얼굴형", Icon: FaceShapeIcon },
  { tab: "eye", label: "눈", Icon: EyeIcon },
  { tab: "body", label: "체형", Icon: BodyIcon },
];

interface Loaded {
  twinKey: PresetTwinKey;
  params: TwinParams;
}

/**
 * 피팅룸 「트윈」 칸. 꾸민 트윈을 기본 차림(회색 크롭 민소매와 쇼츠)으로 보인다.
 * 「코디」 에서 입힌 옷은 여기 그리지 않는다. 트윈이 하나라 「대표 트윈이에요」 만 보인다.
 */
export default function TwinScreen() {
  const router = useRouter();
  const toast = useAppToast();
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useFocusEffect(
    useCallback(() => {
      let live = true;
      void (async () => {
        const twinKey = await loadCurrentTwin();
        const params = await loadTwinParams(twinKey);
        if (live) setLoaded({ twinKey, params });
      })();
      return () => {
        live = false;
      };
    }, []),
  );

  const open = (tab: EditTab) => {
    if (tab === "body") router.push("/twin/body");
    else router.push({ pathname: "/twin/edit", params: { tab } });
  };

  // 화면 읽기 프로그램용 칸 제목. 피팅룸 칸마다 본문 첫 제목이 칸 이름이다.
  const heading = (
    <Text role="heading" aria-level={2} style={styles.hiddenHeading}>
      트윈
    </Text>
  );
  if (!loaded) return <View style={styles.screen}>{heading}</View>;
  const name = presetTwin(loaded.twinKey).name;
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {heading}
      <View style={styles.stage}>
        <TwinFigure
          twinKey={loaded.twinKey}
          params={loaded.params}
          testID="twin-cell-figure"
          style={StyleSheet.absoluteFill}
        />
        <Pressable
          role="button"
          aria-label="꾸미기 열기"
          onPress={() => router.push("/twin/edit")}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.nameChip} pointerEvents="none">
          <Text style={styles.name}>{`${name} ${loaded.params.heightCm}cm`}</Text>
        </View>
      </View>
      <View style={styles.quickRow}>
        {QUICK.map(({ tab, label, Icon }) => (
          <Pressable key={tab} role="button" onPress={() => open(tab)} style={styles.quick}>
            <View style={styles.quickCircle}>
              <Icon color={INK} />
            </View>
            <Text style={styles.quickLabel}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.actions}>
        <Pressable
          role="button"
          onPress={() => toast.show("이미 대표 트윈이에요")}
          style={[styles.action, styles.repButton]}
        >
          <Text style={styles.repLabel}>대표 트윈이에요</Text>
        </Pressable>
        <Pressable
          role="button"
          onPress={() => router.push("/twin/edit")}
          style={[styles.action, styles.editButton]}
        >
          <Text style={styles.editLabel}>트윈 꾸미기</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },
  hiddenHeading: { position: "absolute", width: 1, height: 1, opacity: 0, overflow: "hidden" },
  content: { paddingTop: 4, paddingHorizontal: 16, paddingBottom: 24 },
  stage: { height: 330, borderRadius: 20, overflow: "hidden" },
  nameChip: {
    position: "absolute",
    left: 12,
    top: 12,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: "rgba(252,252,252,0.86)",
  },
  name: { fontSize: 15, fontWeight: "700", color: INK },
  quickRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 14,
    paddingHorizontal: 2,
  },
  quick: { flex: 1, minWidth: 0, alignItems: "center", gap: 6 },
  quickCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: CARD,
  },
  quickLabel: { fontSize: 12, fontWeight: "600", color: INK },
  actions: { flexDirection: "row", gap: 8, marginTop: 14 },
  action: { height: 48, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  repButton: { flex: 1.15, minWidth: 0, backgroundColor: CARD },
  repLabel: { fontSize: 14, fontWeight: "700", color: SUB },
  editButton: { flex: 1, minWidth: 0, backgroundColor: INK },
  editLabel: { fontSize: 16, fontWeight: "700", color: "#fff" },
});
