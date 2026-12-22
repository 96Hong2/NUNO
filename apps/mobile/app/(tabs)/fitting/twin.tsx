import {
  PRESET_TWINS,
  presetTwin,
  TWIN_EDIT_PARTS,
  type PresetTwinKey,
  type TwinEditPartKey,
  type TwinParams,
} from "@nuno/twin";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState, type ComponentType } from "react";
import { Pressable, ScrollView, StyleSheet, View, type ColorValue } from "react-native";
import { MARKET_CARD_BODY, MARKET_CARD_BUTTON, MARKET_TITLE } from "@nuno/market";
import { canOpenTwinMarket } from "../../../src/composition/market";
import { loadCurrentTwin, loadTwinParams, switchTwin } from "../../../src/composition/twin";
import { useAppToast } from "../../../src/ui/app-toast";
import { withObject } from "../../../src/ui/korean-particle";
import { BodyIcon, EyeIcon, FaceShapeIcon } from "../../../src/ui/line-icon";
import { TwinFace } from "../../../src/ui/twin-face";
import { TwinFigure } from "../../../src/ui/twin-figure";
import { Text } from "../../../src/ui/text";

const INK = "#151314";
const SUB = "#5F5C56";
const CARD = "#F6F5F3";
const ACCENT = "#B8233F";

// 무대 아래 부위 버튼의 아이콘. 「기본 모습」 은 버튼을 두지 않는다.
const PART_ICONS: Partial<Record<TwinEditPartKey, ComponentType<{ color: ColorValue }>>> = {
  face: FaceShapeIcon,
  eyes: EyeIcon,
  body: BodyIcon,
};

interface Viewing {
  twinKey: PresetTwinKey;
  params: TwinParams;
}

/**
 * 피팅룸 「트윈」 칸. 트윈 여섯 얼굴 목록에서 고른 트윈을 꾸민 값 그대로 기본 차림으로 보인다.
 * 얼굴을 눌러 보는 트윈은 화면 상태라 대표 트윈은 그대로다. 「대표로 설정」 을 눌러야 대표 트윈이 바뀐다.
 */
export default function TwinScreen() {
  const router = useRouter();
  const toast = useAppToast();
  const [rep, setRep] = useState<PresetTwinKey | null>(null);
  // 사용자가 얼굴을 눌러 고른 트윈. 고르지 않았으면 대표 트윈을 본다.
  const [picked, setPicked] = useState<PresetTwinKey | null>(null);
  const [viewing, setViewing] = useState<Viewing | null>(null);
  const [setting, setSetting] = useState(false);
  // 「트윈 마켓」 카드. 스위치가 꺼졌거나 읽지 못하면 숨긴다(1차 출시 화면과 같다).
  const [marketOn, setMarketOn] = useState(false);

  // 얼굴을 빠르게 이어 눌러도 마지막에 고른 트윈의 값만 그린다.
  const showSeq = useRef(0);
  const show = useCallback(async (twinKey: PresetTwinKey) => {
    const seq = ++showSeq.current;
    const params = await loadTwinParams(twinKey);
    if (seq === showSeq.current) setViewing({ twinKey, params });
  }, []);

  // 화면에 돌아올 때마다 대표 트윈과 보던 트윈의 꾸민 값을 다시 읽는다(꾸미기에서 저장한 값을 그린다).
  useFocusEffect(
    useCallback(() => {
      let live = true;
      void (async () => {
        void canOpenTwinMarket().then((on) => {
          if (live) setMarketOn(on);
        });
        const current = await loadCurrentTwin();
        if (!live) return;
        setRep(current);
        await show(picked ?? current);
      })();
      return () => {
        live = false;
      };
    }, [picked, show]),
  );

  const makeRep = async () => {
    if (!viewing || setting) return;
    setSetting(true);
    try {
      await switchTwin(viewing.twinKey);
      setRep(viewing.twinKey);
      toast.show(`${withObject(presetTwin(viewing.twinKey).name)} 대표 트윈으로 설정했어요`);
    } finally {
      setSetting(false);
    }
  };

  const open = (part: TwinEditPartKey) => {
    if (!viewing) return;
    const twin = viewing.twinKey;
    if (part === "body") router.push({ pathname: "/twin/body", params: { twin } });
    else router.push({ pathname: "/twin/edit", params: { twin, tab: part } });
  };
  const edit = () => {
    if (viewing) router.push({ pathname: "/twin/edit", params: { twin: viewing.twinKey } });
  };

  // 화면 읽기 프로그램용 칸 제목. 피팅룸 칸마다 본문 첫 제목이 칸 이름이다.
  const heading = (
    <Text role="heading" aria-level={2} style={styles.hiddenHeading}>
      트윈
    </Text>
  );
  if (!viewing || !rep) return <View style={styles.screen}>{heading}</View>;
  const name = presetTwin(viewing.twinKey).name;
  const isRep = viewing.twinKey === rep;
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {heading}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.listBox}
        contentContainerStyle={styles.list}
      >
        <View role="radiogroup" aria-label="트윈 목록" style={styles.listInner}>
          {PRESET_TWINS.map((twin) => {
            const on = twin.key === viewing.twinKey;
            const repFace = twin.key === rep;
            return (
              <Pressable
                key={twin.key}
                role="radio"
                aria-checked={on}
                aria-label={repFace ? `${twin.name}, 대표` : twin.name}
                onPress={() => setPicked(twin.key)}
                style={styles.item}
              >
                <View style={[styles.ring, on && styles.ringOn]}>
                  <TwinFace twinKey={twin.key} size={FACE} />
                  {repFace ? (
                    <View style={styles.repBadge} pointerEvents="none">
                      <Text style={styles.repBadgeText}>대표</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={[styles.itemName, on && styles.itemNameOn]}>{twin.name}</Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
      <View style={styles.stage}>
        <TwinFigure
          twinKey={viewing.twinKey}
          params={viewing.params}
          testID="twin-cell-figure"
          style={StyleSheet.absoluteFill}
        />
        <Pressable
          role="button"
          aria-label="꾸미기 열기"
          onPress={edit}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.nameChip} pointerEvents="none">
          <Text style={styles.name}>{`${name} ${viewing.params.heightCm}cm`}</Text>
        </View>
      </View>
      <View style={styles.quickRow}>
        {TWIN_EDIT_PARTS.map(({ key, label }) => {
          const Icon = PART_ICONS[key];
          if (!Icon) return null;
          return (
            <Pressable key={key} role="button" onPress={() => open(key)} style={styles.quick}>
              <View style={styles.quickCircle}>
                <Icon color={INK} />
              </View>
              <Text style={styles.quickLabel}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.actions}>
        {isRep ? (
          <View
            role="button"
            aria-disabled
            aria-label="대표 트윈"
            style={[styles.action, styles.repButton, styles.repButtonOff]}
          >
            <Text style={styles.repLabelOff}>대표 트윈</Text>
          </View>
        ) : (
          <Pressable
            role="button"
            disabled={setting}
            onPress={() => void makeRep()}
            style={[styles.action, styles.repButton]}
          >
            <Text style={styles.repLabel}>대표로 설정</Text>
          </Pressable>
        )}
        <Pressable role="button" onPress={edit} style={[styles.action, styles.editButton]}>
          <Text style={styles.editLabel}>트윈 꾸미기</Text>
        </Pressable>
      </View>
      {marketOn ? (
        <View style={styles.market}>
          <View style={styles.marketText}>
            <Text role="heading" aria-level={3} style={styles.marketTitle}>
              {MARKET_TITLE}
            </Text>
            <Text style={styles.marketBody}>{MARKET_CARD_BODY}</Text>
          </View>
          <Pressable
            role="button"
            onPress={() => router.push("/twin-market")}
            style={styles.marketButton}
          >
            <Text style={styles.marketButtonLabel}>{MARKET_CARD_BUTTON}</Text>
          </Pressable>
        </View>
      ) : null}
    </ScrollView>
  );
}

const FACE = 56;
const RING = FACE + 8;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },
  hiddenHeading: { position: "absolute", width: 1, height: 1, opacity: 0, overflow: "hidden" },
  content: { paddingTop: 8, paddingBottom: 24 },
  listBox: { flexGrow: 0 },
  list: { paddingHorizontal: 12 },
  listInner: { flexDirection: "row", gap: 4 },
  item: { alignItems: "center", gap: 4, width: RING + 4 },
  ring: {
    width: RING,
    height: RING,
    borderRadius: RING / 2,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "transparent",
  },
  ringOn: { borderColor: ACCENT },
  repBadge: {
    position: "absolute",
    bottom: -4,
    alignSelf: "center",
    height: 18,
    paddingHorizontal: 7,
    borderRadius: 9,
    justifyContent: "center",
    backgroundColor: INK,
  },
  repBadgeText: { fontSize: 11, fontWeight: "700", color: "#fff" },
  itemName: { marginTop: 2, fontSize: 13, fontWeight: "500", color: SUB },
  itemNameOn: { fontWeight: "700", color: INK },
  stage: { height: 360, marginTop: 12, marginHorizontal: 16, borderRadius: 14, overflow: "hidden" },
  nameChip: {
    position: "absolute",
    left: 12,
    top: 12,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: "rgba(252,252,252,0.92)",
  },
  name: { fontSize: 15, fontWeight: "700", color: INK },
  quickRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 20,
    paddingHorizontal: 18,
  },
  quick: { flex: 1, minWidth: 0, alignItems: "center", gap: 6 },
  quickCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: CARD,
  },
  quickLabel: { fontSize: 13, fontWeight: "600", color: INK },
  actions: { flexDirection: "row", gap: 8, marginTop: 20, paddingHorizontal: 16 },
  action: {
    flex: 1,
    minWidth: 0,
    height: 50,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  repButton: { backgroundColor: CARD },
  repButtonOff: { opacity: 0.55 },
  repLabel: { fontSize: 16, fontWeight: "700", color: INK },
  repLabelOff: { fontSize: 16, fontWeight: "700", color: SUB },
  editButton: { backgroundColor: INK },
  editLabel: { fontSize: 16, fontWeight: "700", color: "#fff" },
  market: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 16,
    marginHorizontal: 16,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 14,
    backgroundColor: CARD,
  },
  marketText: { flex: 1, minWidth: 0, gap: 2 },
  marketTitle: { fontSize: 16, fontWeight: "700", color: INK },
  marketBody: { fontSize: 13, color: SUB },
  marketButton: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fff",
  },
  marketButtonLabel: { fontSize: 14, fontWeight: "700", color: INK },
});
