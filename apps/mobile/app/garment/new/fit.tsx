import { slotOf } from "@nuno/outfit";
import type { PresetTwinKey } from "@nuno/twin";
import {
  CLOSET_LABELS,
  cleanMeasurementText,
  DEFAULT_PLACEMENT,
  MEASUREMENT_FIELDS,
  parseMeasurements,
  nudgeScale,
  nudgeY,
  scalePercent,
  SIZE_LABELS,
  type Placement,
} from "@nuno/wardrobe";
import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Image,
  PanResponder,
  Pressable,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from "react-native";
import { loadCurrentTwin } from "../../../src/composition/twin";
import { useImageAspect } from "../../../src/ui/coordi-stage";
import { useGarmentAlpha } from "../../../src/ui/garment-alpha";
import { garmentMesh } from "../../../src/ui/garment-mesh";
import { GarmentMeshPicture, GarmentPicture } from "../../../src/ui/garment-picture";
import {
  garmentFrame,
  garmentLegs,
  legFitCandidate,
  slotBox,
  type Landmarks,
} from "../../../src/ui/stage-layout";
import {
  clearDraft,
  currentDraft,
  loadGarment,
  markDraftStep,
  saveDraft,
  saveGarmentFit,
  updateDraft,
  type DraftForm,
} from "../../../src/composition/wardrobe";
import { useAppToast } from "../../../src/ui/app-toast";
import { useClosetSlotGuard } from "../../../src/ui/closet-slot-sheets";
import { FlowScreen, PrimaryButton } from "../../../src/ui/flow-screen";
import { pressedState } from "../../../src/ui/pressed-state";
import { twinAssetsFor } from "../../../src/ui/twin-assets";
import { useLeaveGuard } from "../../../src/ui/use-leave-guard";
import { useTwinHairs } from "../../../src/ui/use-twin-hairs";
import { Text } from "../../../src/ui/text";
import { TextInput } from "../../../src/ui/text-input";

const INK = "#151314";
const SUB = "#5F5C56";
const SURFACE = "#F6F5F3";
const LINE = "#E7E6E3";

/**
 * 끌기와 두 손가락 벌리기가 가리키는 값까지 「−」 「+」 「↑」 「↓」 와 같은 한 칸씩 옮긴다.
 * 한 칸 크기와 끝 값은 도메인 함수가 정하므로 화면은 그 함수를 되풀이해 부를 뿐이다.
 */
function stepToward(
  start: Placement,
  target: number,
  read: (placement: Placement) => number,
  nudge: (placement: Placement, direction: 1 | -1) => Placement,
): Placement {
  let current = start;
  for (let i = 0; i < 60; i += 1) {
    const moved = nudge(current, target > read(current) ? 1 : -1);
    if (Math.abs(read(moved) - target) >= Math.abs(read(current) - target)) break;
    current = moved;
  }
  return current;
}

/** 「치수 수정」 이 저장하는 값이 같은지 본다. 치수는 저장할 때처럼 숫자로 읽어 견준다. */
const sameFit = (a: DraftForm, b: DraftForm): boolean => {
  const fitOf = ({ sizeLabel, measurements, category, placement }: DraftForm) =>
    JSON.stringify([
      sizeLabel,
      parseMeasurements(measurements, category),
      placement.x,
      placement.y,
      placement.scale,
    ]);
  return fitOf(a) === fitOf(b);
};

const touchGap = (event: GestureResponderEvent): number | null => {
  const [a, b] = event.nativeEvent.touches;
  if (!a || !b) return null;
  return Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);
};

// 4 / 4 「트윈에 맞춰 보세요」: 지금 트윈 기본 사진 위에 옷을 놓고 크기와 위치를 맞춘다.
// 옷을 위아래로 끌어 옮기고 두 손가락으로 크기를 바꾼다. 「−」 「+」 「↑」 「↓」 는 정밀 조정용이다.
// 맞춘 값은 기준 상자 대비 비율로 저장해 코디 무대가 같은 자리에 놓는다.
// edit 에 옷 ID 를 주면 옷 상세 「수정」 으로 여는 「치수 수정」 이다. 단계 표시 없이 「저장」 으로 끝난다.
export default function FitScreen() {
  const twinHairs = useTwinHairs();
  const router = useRouter();
  const toast = useAppToast();
  const slots = useClosetSlotGuard();
  const { edit } = useLocalSearchParams<{ edit?: string }>();
  const draft = edit ? null : currentDraft();
  const [form, setForm] = useState<DraftForm | null>(draft?.form ?? null);
  // 「치수 수정」 을 열 때 읽은 값. 옷을 새로 넣는 중에는 초안이 남아 null 로 둔다.
  const [savedForm, setSavedForm] = useState<DraftForm | null>(null);
  const [source, setSource] = useState<{ cutoutUri: string } | null>(draft?.rendered ?? null);
  const [twin, setTwin] = useState<PresetTwinKey | null>(null);
  const [stage, setStage] = useState({ width: 0, height: 0 });
  const [sizesOpen, setSizesOpen] = useState(false);
  const saving = useRef(false);
  // 손짓 처리기는 한 번 만들고, 지금 값은 이 상자로 읽는다.
  const live = useRef<{
    placement: Placement;
    boxHeight: number;
    apply: (placement: Placement) => void;
  } | null>(null);
  const gesture = useRef<{ start: Placement; gap: number | null }>({
    start: DEFAULT_PLACEMENT,
    gap: null,
  });
  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event) => {
        if (!live.current) return;
        gesture.current = { start: live.current.placement, gap: touchGap(event) };
      },
      onPanResponderMove: (event, state) => {
        const now = live.current;
        if (!now || now.boxHeight <= 0) return;
        const { start } = gesture.current;
        const gap = touchGap(event);
        if (gap !== null) {
          if (gesture.current.gap === null) gesture.current = { start: now.placement, gap };
          const from = gesture.current;
          const scale = from.start.scale * (gap / Math.max(1, from.gap ?? gap));
          now.apply(stepToward(from.start, scale, (p) => p.scale, nudgeScale));
          return;
        }
        const y = start.y + state.dy / now.boxHeight;
        now.apply(stepToward(start, y, (p) => p.y, nudgeY));
      },
    }),
  ).current;

  useFocusEffect(
    useCallback(() => {
      if (!edit) markDraftStep("fit");
    }, [edit]),
  );

  useEffect(() => {
    void loadCurrentTwin().then(setTwin);
  }, []);

  useEffect(() => {
    if (!edit) return;
    void loadGarment(edit).then((garment) => {
      if (!garment) return;
      setSource({ cutoutUri: garment.cutoutUri });
      const saved: DraftForm = {
        category: garment.category,
        color: garment.color,
        seasons: garment.seasons,
        name: garment.name,
        nameEdited: true,
        closet: garment.closet,
        brand: garment.brand ?? "",
        price: garment.priceKrw ? String(garment.priceKrw) : "",
        link: garment.linkUrl ?? "",
        sizeLabel: garment.sizeLabel,
        measurements: Object.fromEntries(
          Object.entries(garment.measurements).map(([key, value]) => [key, String(value)]),
        ),
        placement: garment.placement ?? DEFAULT_PLACEMENT,
        // 저장한 착용 위치의 상자를 기준으로 맞춘다. 머리 상자로 맞춘 값이 목 상자에 들어가지 않게 한다.
        accessorySpot: garment.accessorySpot,
      };
      setForm(saved);
      setSavedForm(saved);
    });
  }, [edit]);

  const garmentAspect = useImageAspect(source?.cutoutUri);
  const formSlot = form ? slotOf(form.category, form.accessorySpot ?? undefined) : null;
  // 무대처럼 하의와 다리 액세서리는 그림 알파로 두 다리를 트윈 다리에 맞춰 보여 준다.
  const garmentAlpha = useGarmentAlpha(
    source?.cutoutUri ?? "",
    !!form && !!formSlot && !!source && legFitCandidate(form.category, formSlot),
  );

  const { leaveNow, sheet: leaveSheet } = useLeaveGuard({
    dirty: form !== null && savedForm !== null && !sameFit(savedForm, form),
    body: "바꾼 치수와 위치는 사라져요",
    stay: "계속 수정",
  });

  if (edit && (!form || !source)) return <View style={styles.loading} />;
  if (!form || !source) return <Redirect href="/fitting/closet" />;
  const rendered = source;

  const change = (patch: Partial<DraftForm>) => {
    const next = { ...form, ...patch };
    setForm(next);
    if (!edit) updateDraft({ form: next });
  };

  const saveFit = async () => {
    if (!edit || saving.current) return;
    saving.current = true;
    try {
      const measurements = parseMeasurements(form.measurements, form.category);
      await saveGarmentFit(edit, {
        sizeLabel: form.sizeLabel,
        measurements,
        placement: form.placement,
      });
      leaveNow(() => router.back());
      toast.show("치수를 수정했어요");
    } catch (caught) {
      saving.current = false;
      toast.show(caught instanceof Error ? caught.message : String(caught));
    }
  };

  const store = async () => {
    try {
      const saved = await saveDraft();
      clearDraft();
      // 단계 화면을 모두 닫고 마친 화면을 연다.
      if (router.canDismiss()) router.dismissAll();
      router.push({ pathname: "/garment/new/done", params: { id: saved.id } });
    } catch (caught) {
      saving.current = false;
      toast.show(caught instanceof Error ? caught.message : String(caught));
    }
  };

  const save = async () => {
    // 추가를 연타해도 한 번만 넣는다. 옷 ID 가 같아 기록도 한 벌만 남는다.
    if (saving.current) return;
    saving.current = true;
    // 옷장이 찼으면 초안을 둔 채 칸 시트를 연다. 칸을 추가하면 이 화면에서 단추를 다시 누른다.
    const stored = await slots.guard(1, store).catch(() => false);
    if (!stored) saving.current = false;
  };

  const filled = Object.keys(parseMeasurements(form.measurements, form.category)).length;
  const landmarks = twin ? (twinAssetsFor(twin, twinHairs[twin]).landmarks as Landmarks) : null;
  const photoAspect = landmarks ? landmarks.image.width / landmarks.image.height : 3 / 4;
  const onStageLayout = (event: LayoutChangeEvent) => setStage(event.nativeEvent.layout);
  // 무대 안에 트윈 사진을 맞춘 자리와 그 위 옷 자리(무대 픽셀)
  const photoWidth = Math.min(stage.width, stage.height * photoAspect);
  const photoHeight = photoWidth / photoAspect;
  const photoLeft = (stage.width - photoWidth) / 2;
  const photoTop = (stage.height - photoHeight) / 2;
  // 액세서리는 고른 착용 위치의 상자를 기준으로 놓는다. 착용 위치가 없으면 머리 상자다.
  const slot = slotOf(form.category, form.accessorySpot ?? undefined);
  const garmentBox = landmarks
    ? garmentFrame(
        form.category,
        slot,
        landmarks,
        { placement: form.placement },
        garmentAspect ?? null,
      )
    : null;
  const garmentLegFit =
    landmarks && twin
      ? garmentLegs(
          form.category,
          slot,
          landmarks,
          { placement: form.placement },
          garmentAspect ?? null,
          garmentAlpha,
          twinAssetsFor(twin, twinHairs[twin]).legs,
        )
      : null;
  const mesh = garmentBox && garmentLegFit ? garmentMesh(garmentBox, garmentLegFit) : null;
  live.current = {
    placement: form.placement,
    boxHeight: landmarks ? slotBox(form.category, slot, landmarks.pose).height * photoHeight : 0,
    apply: (placement) => change({ placement }),
  };

  return (
    <FlowScreen
      step={edit ? undefined : "4 / 4"}
      title={edit ? "치수 수정" : "트윈에 맞춰 보세요"}
      sub="치수는 입력하지 않아도 돼요. 입력하면 트윈에 더 정확하게 맞춰요"
      onBack={() => router.back()}
      overlay={leaveSheet}
      footer={
        edit ? (
          <PrimaryButton label="저장" onPress={() => void saveFit()} />
        ) : (
          <PrimaryButton
            label={`${CLOSET_LABELS[form.closet]}에 추가`}
            onPress={() => void save()}
          />
        )
      }
    >
      <View onLayout={onStageLayout} style={styles.stage}>
        {twin ? (
          <Image
            source={twinAssetsFor(twin, twinHairs[twin]).base}
            resizeMode="contain"
            style={[
              styles.abs,
              { left: photoLeft, top: photoTop, width: photoWidth, height: photoHeight },
            ]}
          />
        ) : null}
        {garmentBox ? (
          <View
            {...responder.panHandlers}
            style={[
              styles.abs,
              (garmentAspect === undefined || garmentAlpha === undefined) && styles.measuring,
              {
                left: photoLeft + garmentBox.x * photoWidth,
                top: photoTop + garmentBox.y * photoHeight,
                width: garmentBox.width * photoWidth,
                height: garmentBox.height * photoHeight,
              },
            ]}
          >
            {mesh ? (
              // 두 다리를 트윈 다리에 맞춘 옷은 옷 상자보다 조금 넓을 수 있다. 고르는 테두리는 옷 상자에 둔다.
              <View
                pointerEvents="none"
                style={[
                  styles.abs,
                  {
                    left: (mesh.bounds.x - garmentBox.x) * photoWidth,
                    top: (mesh.bounds.y - garmentBox.y) * photoHeight,
                    width: mesh.bounds.width * photoWidth,
                    height: mesh.bounds.height * photoHeight,
                  },
                ]}
              >
                <GarmentMeshPicture
                  label="맞춰 보는 옷"
                  placeholder
                  source={{ uri: rendered.cutoutUri }}
                  mesh={mesh}
                  width={mesh.bounds.width * photoWidth}
                  height={mesh.bounds.height * photoHeight}
                />
              </View>
            ) : (
              <GarmentPicture
                label="맞춰 보는 옷"
                source={{ uri: rendered.cutoutUri }}
                stretched={false}
              />
            )}
            <View pointerEvents="none" style={styles.selection} />
            {(["topLeft", "topRight", "bottomLeft", "bottomRight"] as const).map((corner) => (
              <View key={corner} pointerEvents="none" style={[styles.handle, styles[corner]]} />
            ))}
          </View>
        ) : null}
        <View pointerEvents="none" style={styles.badge}>
          <Text style={styles.badgeLabel}>{filled > 0 ? "치수로 맞춤" : "사진으로 계산"}</Text>
        </View>
      </View>

      <Text style={styles.hint}>옷을 끌어 옮기고 두 손가락으로 크기를 바꿔요</Text>
      <View style={styles.controls}>
        <View style={styles.controlGroup}>
          <Text style={styles.controlLabel}>크기</Text>
          <Step
            label="−"
            name="작게"
            onPress={() => change({ placement: nudgeScale(form.placement, -1) })}
          />
          <Text style={styles.percent}>{scalePercent(form.placement)}%</Text>
          <Step
            label="+"
            name="크게"
            onPress={() => change({ placement: nudgeScale(form.placement, 1) })}
          />
        </View>
        <View style={styles.controlGroup}>
          <Text style={[styles.controlLabel, styles.gap]}>위치</Text>
          <Step
            label="↑"
            name="위로"
            onPress={() => change({ placement: nudgeY(form.placement, -1) })}
          />
          <Step
            label="↓"
            name="아래로"
            onPress={() => change({ placement: nudgeY(form.placement, 1) })}
          />
        </View>
      </View>

      <View style={styles.section}>
        <View style={styles.labelRow}>
          <Text style={styles.label}>사이즈 표기</Text>
          <Text style={styles.labelNote}>선택</Text>
        </View>
        <View style={styles.wrap}>
          {SIZE_LABELS.map((size) => {
            const on = form.sizeLabel === size;
            return (
              <Pressable
                key={size}
                role="button"
                {...pressedState(on)}
                hitSlop={{ top: 4, bottom: 4 }}
                onPress={() => change({ sizeLabel: on ? null : size })}
                style={StyleSheet.flatten([styles.chip, on && styles.chipOn])}
              >
                <Text style={[styles.chipLabel, on && styles.chipLabelOn]}>{size}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.more}>
        <Pressable
          role="button"
          aria-label="치수로 더 정확하게 맞추기"
          aria-expanded={sizesOpen || Boolean(edit)}
          onPress={() => setSizesOpen(!sizesOpen)}
          style={styles.moreRow}
        >
          <Text style={styles.moreTitle}>치수로 더 정확하게 맞추기</Text>
          <Text style={styles.moreSub}>선택</Text>
          <Chevron up={sizesOpen || Boolean(edit)} />
        </Pressable>
        {sizesOpen || edit ? (
          <View style={styles.fields}>
            {MEASUREMENT_FIELDS[form.category].map((field) => (
              <View key={field.key} style={styles.field}>
                <Text style={styles.fieldLabel}>{field.label}</Text>
                <View style={styles.fieldRow}>
                  <TextInput
                    aria-label={field.label}
                    placeholder="입력"
                    placeholderTextColor="#A8A59F"
                    inputMode="decimal"
                    value={form.measurements[field.key] ?? ""}
                    onChangeText={(text) =>
                      change({
                        measurements: {
                          ...form.measurements,
                          [field.key]: cleanMeasurementText(text),
                        },
                      })
                    }
                    style={styles.fieldInput}
                  />
                  <Text style={styles.unit}>{field.unit}</Text>
                </View>
              </View>
            ))}
          </View>
        ) : null}
      </View>
      {slots.sheets}
    </FlowScreen>
  );
}

function Step({ label, name, onPress }: { label: string; name: string; onPress: () => void }) {
  return (
    <Pressable role="button" aria-label={name} onPress={onPress} style={styles.step}>
      <Text style={styles.stepLabel}>{label}</Text>
    </Pressable>
  );
}

/** 접힌 줄 오른쪽 20 칸 화살. 접혀 있으면 아래, 펼치면 위를 본다. */
function Chevron({ up }: { up: boolean }) {
  return (
    <View aria-hidden style={styles.chevronBox}>
      <View style={[styles.chevron, up ? styles.chevronUp : styles.chevronDown]} />
    </View>
  );
}

const HANDLE = 12;

const styles = StyleSheet.create({
  loading: { flex: 1, backgroundColor: "#FCFBFA" },
  stage: {
    width: "100%",
    height: 300,
    marginTop: 2,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: "#C8B9BB",
  },
  measuring: { opacity: 0 },
  abs: { position: "absolute" },
  // 옷 둘레 점선 선택 상자와 모서리 손잡이 넷
  selection: {
    ...StyleSheet.absoluteFill,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: "#fff",
  },
  handle: {
    position: "absolute",
    width: HANDLE,
    height: HANDLE,
    borderRadius: HANDLE / 2,
    borderWidth: 1,
    borderColor: "rgba(21,19,20,0.25)",
    backgroundColor: "#fff",
  },
  topLeft: { left: -HANDLE / 2, top: -HANDLE / 2 },
  topRight: { right: -HANDLE / 2, top: -HANDLE / 2 },
  bottomLeft: { left: -HANDLE / 2, bottom: -HANDLE / 2 },
  bottomRight: { right: -HANDLE / 2, bottom: -HANDLE / 2 },
  badge: {
    position: "absolute",
    left: 12,
    top: 12,
    height: 24,
    justifyContent: "center",
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: "rgba(21,19,20,0.8)",
  },
  badgeLabel: { color: "#fff", fontSize: 11, fontWeight: "600" },
  hint: { fontSize: 13, lineHeight: 20, fontWeight: "500", color: SUB },
  controls: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  controlGroup: { flexDirection: "row", alignItems: "center", gap: 8 },
  controlLabel: { fontSize: 14, fontWeight: "600", color: INK },
  gap: { marginRight: 10 },
  percent: { width: 56, textAlign: "center", fontSize: 15, fontWeight: "600", color: INK },
  step: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: SURFACE,
  },
  stepLabel: { fontSize: 18, color: INK },
  section: { gap: 8, marginTop: 2 },
  labelRow: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  label: { fontSize: 14, lineHeight: 20, fontWeight: "600", color: INK },
  labelNote: { fontSize: 12, lineHeight: 20, color: SUB },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    height: 36,
    justifyContent: "center",
    paddingHorizontal: 16,
    borderRadius: 18,
    backgroundColor: SURFACE,
  },
  chipOn: { backgroundColor: INK },
  chipLabel: { fontSize: 14, fontWeight: "500", color: INK },
  chipLabelOn: { color: "#fff", fontWeight: "600" },
  more: { marginTop: 2, borderTopWidth: 1, borderTopColor: LINE },
  moreRow: { height: 48, flexDirection: "row", alignItems: "center", gap: 8 },
  moreTitle: { fontSize: 15, fontWeight: "600", color: INK },
  moreSub: { flex: 1, fontSize: 12, color: SUB },
  chevronBox: { width: 20, height: 20, alignItems: "center", justifyContent: "center" },
  chevron: {
    width: 9,
    height: 9,
    borderRightWidth: 1.75,
    borderBottomWidth: 1.75,
    borderColor: SUB,
  },
  chevronDown: { marginTop: -4, transform: [{ rotate: "45deg" }] },
  chevronUp: { marginTop: 4, transform: [{ rotate: "-135deg" }] },
  fields: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 4 },
  field: {
    width: "48.8%",
    height: 64,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: SURFACE,
    gap: 2,
  },
  fieldLabel: { fontSize: 13, color: SUB },
  fieldRow: { flexDirection: "row", alignItems: "center" },
  // 웹 TextInput 은 기본 폭을 가진 채 줄지 않는다. 폭을 0 에서 늘려 「cm」 자리를 남긴다.
  fieldInput: { flex: 1, width: 0, minWidth: 0, fontSize: 17, fontWeight: "700", color: INK },
  unit: { flexShrink: 0, marginLeft: 4, fontSize: 14, color: SUB },
});
