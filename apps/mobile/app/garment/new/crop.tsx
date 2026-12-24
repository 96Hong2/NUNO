import { faceStillVisible, type BrushStroke, type Rect } from "@nuno/wardrobe";
import { Redirect, Stack, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import {
  clearDraft,
  currentDraft,
  markDraftStep,
  updateDraft,
  type GarmentDraft,
} from "../../../src/composition/wardrobe";
import { useAppToast } from "../../../src/ui/app-toast";
import { EditSurface } from "../../../src/ui/edit-surface";
import { FlowScreen, PrimaryButton } from "../../../src/ui/flow-screen";
import { CHERRY } from "../../../src/ui/garment-card";
import { pressedState } from "../../../src/ui/pressed-state";
import { Text } from "../../../src/ui/text";

const COVER_RADIUS = 0.04;

/**
 * 처음 네모: 얼굴 아래부터 사진 끝까지. 얼굴이 없으면 전체.
 * 손보던 옷을 다시 열었거나 2 / 4 에서 돌아왔으면 초안에 남은 자르기 영역을 그대로 보인다.
 */
function startCrop(current: GarmentDraft | null): Rect {
  const saved = current?.edits.crop;
  if (saved && !(saved.x === 0 && saved.y === 0 && saved.width === 1 && saved.height === 1))
    return saved;
  const face = current?.photo.face;
  if (!face) return { x: 0, y: 0, width: 1, height: 1 };
  const top = Math.min(0.9, face.y + face.height + 0.02);
  return { x: 0.08, y: top, width: 0.84, height: Math.min(1 - top, 0.6) };
}

/** 초안에 이미 들어간 가리기 획. 이 화면에서 다시 보이고, 넘길 때 새 획과 함께 한 번만 남긴다 */
const savedCovers = (current: GarmentDraft | null): BrushStroke[] =>
  current?.edits.strokes.filter((stroke) => stroke.mode === "cover") ?? [];

// 사람이 든 사진: 「옷만 보이도록 잘라 주세요」. 얼굴이 네모 안에 보이면 넘어가지 못한다.
// 「붓으로 가리기」 로 얼굴이나 이름표를 칠하면 그 자리는 옷 그림에서 지워진다.
export default function CropScreen() {
  const router = useRouter();
  const toast = useAppToast();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const draft = currentDraft();
  const [crop, setCrop] = useState<Rect>(() => startCrop(draft));
  const [covers, setCovers] = useState<BrushStroke[]>(() => savedCovers(draft));
  const [covering, setCovering] = useState(false);
  const [touching, setTouching] = useState(false);

  const leaving = useRef(false);
  // 이 화면은 첫 단계라 닫히면 넣던 옷을 그만둔 것이다. 초안 행과 초안 폴더도 지운다.
  // 담기를 마쳐 단계 화면을 모두 닫을 때는 초안이 이미 비어 있어 아무 일도 하지 않는다.
  useEffect(() => () => clearDraft(), []);
  useFocusEffect(
    useCallback(() => {
      leaving.current = false;
      markDraftStep("crop");
      // 2 / 4 에서 자르기 영역을 바꾸고 돌아왔으면 그 값을 보인다. 넘길 때 옛 네모로 덮지 않게 하려고서다.
      const current = currentDraft();
      setCrop(startCrop(current));
      setCovers(savedCovers(current));
    }, []),
  );

  if (!draft) return <Redirect href="/fitting/closet" />;
  const faceVisible = faceStillVisible(
    crop,
    draft.photo.face,
    covers,
    draft.photo.height / Math.max(1, draft.photo.width),
  );

  const proceed = () => {
    if (faceVisible) {
      toast.show("얼굴이 보이지 않게 자르기 영역을 옮기거나 붓으로 가려 주세요");
      return;
    }
    if (leaving.current) return;
    leaving.current = true;
    // 가리기 획은 이 화면의 covers 가 모두 들고 있다. 2 / 4 에서 그은 지우기와 복원 획만 초안에서 가져온다.
    const trims = draft.edits.strokes.filter((stroke) => stroke.mode !== "cover");
    updateDraft({ edits: { ...draft.edits, crop, strokes: [...trims, ...covers] } });
    router.push({ pathname: "/garment/new/cutout", params: { from: from ?? "mine" } });
  };

  return (
    <FlowScreen
      title="옷만 보이도록 잘라 주세요"
      sub="사진에 사람이 보여요. 얼굴과 몸은 보내기 전에 가려요. 옷만 남도록 자르기 영역을 맞춰 주세요."
      onBack={() => router.back()}
      scrollEnabled={!touching}
      footer={
        <>
          <PrimaryButton label="이대로 자르기" onPress={proceed} />
          <Pressable
            role="button"
            {...pressedState(covering)}
            onPress={() => setCovering(!covering)}
            style={styles.cover}
          >
            <Text style={styles.coverLabel}>
              {covering ? "자르기 영역 맞추기" : "붓으로 가리기"}
            </Text>
          </Pressable>
        </>
      }
    >
      {/* 이 화면은 늘 자르기나 가리기 붓을 쓴다. 옆으로 밀어 뒤로 가는 몸짓이 획을 끊지 않게 끈다. 뒤로는 안전 영역 아래로 내린 ‹ 로 간다. */}
      <Stack.Screen options={{ gestureEnabled: false }} />
      <EditSurface
        imageUri={draft.photo.originalUri}
        aspect={draft.photo.width / Math.max(1, draft.photo.height)}
        mode={covering ? "cover" : "crop"}
        brushRadius={COVER_RADIUS}
        crop={crop}
        onStroke={(stroke) => setCovers([...covers, stroke])}
        marks={covers}
        onCropChange={setCrop}
        onTouchingChange={setTouching}
        dark
      >
        {faceVisible ? (
          <View pointerEvents="none" style={styles.badge}>
            <Text style={styles.badgeLabel}>얼굴이 보여요</Text>
          </View>
        ) : null}
      </EditSurface>
      <View style={styles.info}>
        <Text style={styles.infoText}>
          ⓘ 이름표나 주소가 보이면 붓으로 칠해 가려 주세요. 가린 부분은 서버로 보내지 않아요.
        </Text>
      </View>
    </FlowScreen>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: "absolute",
    left: 12,
    top: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: "#FBE3E8",
  },
  badgeLabel: { fontSize: 13, fontWeight: "700", color: CHERRY },
  info: { padding: 14, borderRadius: 14, backgroundColor: "#F2F1EF" },
  infoText: { fontSize: 13, lineHeight: 19, color: "#5F5C56" },
  cover: { alignItems: "center", paddingVertical: 10 },
  coverLabel: { fontSize: 15, fontWeight: "600", color: "#151314" },
});
