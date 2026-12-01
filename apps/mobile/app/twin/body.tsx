import { presetTwin, type PresetTwinKey, type TwinParams } from "@nuno/twin";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { loadCurrentTwin, loadTwinParams } from "../../src/composition/twin";
import { BackIcon } from "../../src/ui/line-icon";
import { TwinFigure } from "../../src/ui/twin-figure";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#E7E6E3";

interface Loaded {
  twinKey: PresetTwinKey;
  params: TwinParams;
}

/**
 * 체형 편집. 「트윈」 칸 「체형」 버튼과 「트윈 꾸미기」 의 「체형」 탭이 연다.
 * 지금은 저장한 체형으로 트윈을 보인다. 「체형 고르기」, 「어깨 폭」, 「직접 늘려 맞추기」 는 이 화면에 더한다.
 */
export default function TwinBodyScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      const twinKey = await loadCurrentTwin();
      const params = await loadTwinParams(twinKey);
      if (live) setLoaded({ twinKey, params });
    })();
    return () => {
      live = false;
    };
  }, []);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/fitting/twin"));
  const name = loaded ? presetTwin(loaded.twinKey).name : null;

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Pressable role="button" aria-label="뒤로" onPress={back} style={styles.headerIcon}>
          <BackIcon color={INK} />
        </Pressable>
        <Text role="heading" aria-level={1} style={styles.title} numberOfLines={1}>
          {name ? `${name} 체형` : "체형"}
        </Text>
        <View style={styles.headerIcon} />
      </View>
      <View style={styles.stage}>
        {loaded ? (
          <TwinFigure
            twinKey={loaded.twinKey}
            params={loaded.params}
            testID="twin-body-figure"
            style={StyleSheet.absoluteFill}
          />
        ) : null}
      </View>
      <Text style={[styles.note, { paddingBottom: 16 + insets.bottom }]}>
        체형은 옷 핏을 미리 보는 데만 써요. 다른 사람에게 숫자를 보여 주지 않아요.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },
  header: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: LINE,
  },
  headerIcon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, textAlign: "center", fontSize: 16, fontWeight: "700", color: INK },
  stage: { flex: 1, minHeight: 0, overflow: "hidden" },
  note: { paddingTop: 12, paddingHorizontal: 16, fontSize: 13, lineHeight: 19, color: SUB },
});
