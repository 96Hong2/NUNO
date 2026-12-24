import {
  isWorn,
  outfitTitle,
  RECENT_OUTFITS_EMPTY,
  RECOMMENDED_LOOKS,
  refKey,
  sameOutfit,
  samplePiece,
  type Outfit,
  type OutfitCategory,
  type RecentOutfit,
} from "@nuno/outfit";
import { GARMENT_CATEGORIES } from "@nuno/wardrobe";
import { useState, type ComponentRef, type ReactNode, type RefObject } from "react";
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { lookPhotoOf, type CatalogItem } from "./coordi-catalog";
import { pressedState } from "./pressed-state";
import { STAGE_PINK } from "./stage-config";
import { Text } from "./text";

export type StripTab = "recent" | "reco";
/** 코디 무대 시트 높이 단계: 기본(분류 칩과 옷 한 줄), 옷 고르기(본문 절반), 목록 전체 */
export type SheetSnap = "peek" | "half" | "full";

const INK = "#171517";
const SUB = "#5F5C58";
const MUTED = "#8A8682";
const NEUTRAL = "#F1EFED";
const BRAND = "#B82043";
const STEP_OFF = "#BDB9B5";
const COLUMNS = 4;
const GAP = 8;
/** 기본 상태 옷 카드 한 줄의 카드 크기 */
const ROW_CARD = 76;
/** 「추천 코디」 카드 폭과 그림 높이 */
const STRIP_CARD = { width: 132, height: 64 } as const;

interface GarmentSheetProps {
  snap: SheetSnap;
  twinKey: string;
  outfit: Outfit;
  catalog: readonly CatalogItem[];
  catalogMap: ReadonlyMap<string, CatalogItem>;
  recents: readonly RecentOutfit[];
  category: OutfitCategory;
  onCategory: (category: OutfitCategory) => void;
  favoriteOnly: boolean;
  onFavoriteOnly: (on: boolean) => void;
  canUndo: boolean;
  canRedo: boolean;
  onStep: (direction: "undo" | "redo") => void;
  /** 코디 묶음(추천 코디, 최근 입혀 본 코디)을 보일지. 옷 고르기 상태에서 추천 창이 닫혀 있을 때만 보인다 */
  showStrip: boolean;
  tab: StripTab;
  onTab: (tab: StripTab) => void;
  onWear: (item: CatalogItem) => void;
  onDetail: (item: CatalogItem) => void;
  onAdd: () => void;
  onPickOutfit: (outfit: Outfit, title: string) => void;
  /** 옷 목록 위에 끼우는 추천 결과 */
  suggestion?: ReactNode;
  /** 추천 결과 높이가 정해지면 부른다. 옷 고르기 시트가 추천 칸을 다 보이게 높이를 맞춘다 */
  onSuggestionHeight?: (height: number) => void;
  /** 옷 목록 ScrollView. 추천 칸을 열 때 맨 위로 올린다 */
  listRef?: RefObject<ComponentRef<typeof ScrollView> | null>;
}

/** 12px 체크 선. 분류 칩 글자 뒤와 고른 카드 오른쪽 위 원에 쓴다 */
function Check({ color, testID }: { color: string; testID?: string }) {
  return (
    <View testID={testID} aria-hidden style={styles.checkBox}>
      <View style={[styles.checkStroke, { borderColor: color }]} />
    </View>
  );
}

/** 고른 카드 오른쪽 위 체리 원과 흰 체크 */
function SelectedMark() {
  return (
    <View testID="selected-mark" aria-hidden style={styles.selectedMark}>
      <Check color="#fff" />
    </View>
  );
}

/** 「↶」, 「↷」 24px 선 아이콘. 위쪽 화살촉에서 오른쪽으로 돌아 내려오는 굽은 화살이고, 다시 하기는 좌우를 뒤집는다 */
function StepIcon({ redo, color }: { redo: boolean; color: string }) {
  return (
    <View aria-hidden style={[styles.stepIcon, redo && styles.mirror]}>
      <View style={[styles.stepArc, { borderColor: color }]} />
      <View style={[styles.stepHead, { borderColor: color }]} />
    </View>
  );
}

/** 옷 카드 한 칸. 입은 옷은 체리 2px 테두리와 체크 하나만 붙는다 */
function GarmentCell({
  item,
  worn,
  size,
  onWear,
  onDetail,
}: {
  item: CatalogItem;
  worn: boolean;
  size: object;
  onWear: () => void;
  onDetail?: () => void;
}) {
  return (
    <View style={size}>
      <Pressable
        role="button"
        {...pressedState(worn)}
        aria-label={item.name}
        onPress={onWear}
        style={styles.photo}
      >
        <Image source={item.thumb} resizeMode="contain" style={styles.thumb} />
        {worn ? <View pointerEvents="none" style={styles.photoOn} /> : null}
        {worn ? <SelectedMark /> : null}
      </Pressable>
      {onDetail ? (
        <Pressable
          role="button"
          aria-label={`${item.name} 상세 보기`}
          onPress={onDetail}
          style={styles.info}
        >
          <View style={styles.infoCircle}>
            <Text style={styles.infoLabel}>i</Text>
          </View>
        </Pressable>
      ) : null}
    </View>
  );
}

/** 「추천 코디」 와 「최근 입혀 본 코디」 줄의 작은 카드. 지금 입은 코디면 체리 테두리와 체크 */
function StripCard({
  title,
  wearing,
  twinKey,
  outfit,
  catalog,
  onPress,
}: {
  title: string;
  wearing: boolean;
  twinKey: string;
  outfit: Outfit;
  catalog: ReadonlyMap<string, CatalogItem>;
  onPress: () => void;
}) {
  const photo = lookPhotoOf(twinKey, outfit);
  const items = outfit
    .map((piece) => catalog.get(refKey(piece.ref)))
    .filter((item): item is CatalogItem => Boolean(item))
    .slice(0, 4);
  return (
    <Pressable
      role="button"
      {...pressedState(wearing)}
      aria-label={`${title} 코디`}
      onPress={onPress}
      style={styles.stripCard}
    >
      <View style={styles.stripPhoto}>
        {photo ? (
          <Image source={photo} resizeMode="cover" style={styles.stripImage} />
        ) : (
          <View style={styles.stripThumbs}>
            {items.map((item) => (
              <Image
                key={item.key}
                source={item.thumb}
                resizeMode="contain"
                style={styles.stripThumb}
              />
            ))}
          </View>
        )}
        {wearing ? <View pointerEvents="none" style={styles.photoOn} /> : null}
        {wearing ? <SelectedMark /> : null}
      </View>
      <Text style={styles.stripTitle} numberOfLines={1}>
        {title}
      </Text>
    </Pressable>
  );
}

/**
 * 코디 무대 아래 옷 시트. 기본 상태는 분류 칩과 옷 카드 가로 한 줄만 보인다.
 * 옷 고르기와 목록 전체 상태는 「전체, 즐겨찾기」 와 「↶ ↷」 줄이 붙고, 그 아래로 코디 묶음, 추천 결과, 4열 격자가 넘어간다.
 */
export function CoordiGarmentSheet(props: GarmentSheetProps) {
  const { snap, outfit, catalog, catalogMap, recents, category, favoriteOnly, twinKey } = props;
  const [gridWidth, setGridWidth] = useState(0);
  const nameOf = (piece: Outfit[number]) => catalogMap.get(refKey(piece.ref))?.shortName ?? "";
  const looks = (RECOMMENDED_LOOKS[twinKey] ?? []).map((look) => look.items.map(samplePiece));
  const tab = props.tab;
  const strip = tab === "recent" ? recents.map((item) => item.outfit) : looks;
  const peek = snap === "peek";
  const shown = catalog.filter(
    (item) => item.category === category && (!favoriteOnly || item.favorite),
  );
  // 지금 입은 옷은 「옷 추가」 바로 뒤 칸으로 올린다.
  const items = [
    ...shown.filter((item) => isWorn(outfit, item.ref)),
    ...shown.filter((item) => !isWorn(outfit, item.ref)),
  ];
  const cellSize = gridWidth > 0 ? (gridWidth - GAP * (COLUMNS - 1)) / COLUMNS : 0;
  const cell = peek
    ? styles.rowCell
    : cellSize > 0
      ? { width: cellSize, height: cellSize }
      : styles.cellFallback;
  const onGridLayout = (event: LayoutChangeEvent) =>
    setGridWidth(Math.floor(event.nativeEvent.layout.width));

  const addCell = (
    <Pressable
      role="button"
      aria-label="옷장에 옷 추가"
      onPress={props.onAdd}
      style={[cell, styles.addCell]}
    >
      <Text style={styles.addPlus}>+</Text>
      <Text style={styles.addLabel}>옷 추가</Text>
    </Pressable>
  );
  const cells = items.map((item) => (
    <GarmentCell
      key={item.key}
      item={item}
      worn={isWorn(outfit, item.ref)}
      size={cell}
      onWear={() => props.onWear(item)}
      onDetail={item.sample || peek ? undefined : () => props.onDetail(item)}
    />
  ));

  return (
    <View style={styles.wrap}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipScroll}
        contentContainerStyle={styles.chips}
      >
        <View role="group" aria-label="옷 종류" style={styles.chipRow}>
          {GARMENT_CATEGORIES.map((chip) => {
            const on = chip.key === category;
            const worn = outfit.some((piece) => piece.category === chip.key);
            return (
              <Pressable
                key={chip.key}
                role="button"
                {...pressedState(on)}
                aria-label={worn ? `${chip.label}, 입은 옷 있음` : chip.label}
                onPress={() => props.onCategory(chip.key)}
                style={[styles.chip, on && styles.chipOn]}
              >
                <Text style={[styles.chipLabel, on && styles.chipLabelOn]}>{chip.label}</Text>
                {worn ? <Check testID="worn-check" color={on ? "#fff" : INK} /> : null}
              </Pressable>
            );
          })}
        </View>
      </ScrollView>

      {peek ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.rowScroll}
          contentContainerStyle={styles.rowContent}
        >
          <View role="list" aria-label="옷 목록" style={styles.row}>
            {addCell}
            {cells}
          </View>
        </ScrollView>
      ) : (
        <>
          <View style={styles.filterRow}>
            {[
              { on: !favoriteOnly, label: "전체", value: false },
              { on: favoriteOnly, label: "즐겨찾기", value: true },
            ].map((filter) => (
              <Pressable
                key={filter.label}
                role="button"
                {...pressedState(filter.on)}
                onPress={() => props.onFavoriteOnly(filter.value)}
                style={styles.toggle}
              >
                <Text style={[styles.toggleLabel, filter.on && styles.toggleLabelOn]}>
                  {filter.label}
                </Text>
                <View style={[styles.underline, filter.on && styles.underlineOn]} />
              </Pressable>
            ))}
            <View style={styles.flex} />
            <Pressable
              role="button"
              aria-label="이전 코디"
              aria-disabled={!props.canUndo}
              onPress={() => props.onStep("undo")}
              style={styles.stepButton}
            >
              <StepIcon redo={false} color={props.canUndo ? INK : STEP_OFF} />
            </Pressable>
            <Pressable
              role="button"
              aria-label="다음 코디"
              aria-disabled={!props.canRedo}
              onPress={() => props.onStep("redo")}
              style={styles.stepButton}
            >
              <StepIcon redo color={props.canRedo ? INK : STEP_OFF} />
            </Pressable>
          </View>

          <ScrollView ref={props.listRef} contentContainerStyle={styles.body}>
            {props.showStrip ? (
              <View style={styles.stripBlock}>
                <View style={styles.tabs}>
                  <Pressable
                    role="button"
                    {...pressedState(tab === "reco")}
                    onPress={() => props.onTab("reco")}
                  >
                    <Text style={[styles.tab, tab === "reco" && styles.tabOn]}>추천 코디</Text>
                  </Pressable>
                  <Pressable
                    role="button"
                    {...pressedState(tab === "recent")}
                    onPress={() => props.onTab("recent")}
                  >
                    <Text style={[styles.tab, tab === "recent" && styles.tabOn]}>
                      최근 입혀 본 코디
                    </Text>
                  </Pressable>
                </View>
                {tab === "recent" && recents.length === 0 ? (
                  <Text style={styles.stripEmpty}>{RECENT_OUTFITS_EMPTY}</Text>
                ) : null}
                <View role="list" aria-label={tab === "recent" ? "최근 입혀 본 코디" : "추천 코디"}>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={styles.bleed}
                    contentContainerStyle={styles.strip}
                  >
                    {strip.map((item, index) => {
                      const title = outfitTitle(item, nameOf);
                      return (
                        <StripCard
                          key={tab === "recent" ? (recents[index]?.id ?? index) : index}
                          title={title}
                          wearing={sameOutfit(item, outfit)}
                          twinKey={twinKey}
                          outfit={item}
                          catalog={catalogMap}
                          onPress={() => props.onPickOutfit(item, title)}
                        />
                      );
                    })}
                  </ScrollView>
                </View>
              </View>
            ) : null}

            {props.suggestion ? (
              <View
                onLayout={(event) =>
                  props.onSuggestionHeight?.(Math.ceil(event.nativeEvent.layout.height))
                }
              >
                {props.suggestion}
              </View>
            ) : null}

            {favoriteOnly && shown.length === 0 ? (
              <Text style={styles.empty}>즐겨찾기한 옷 가운데 이 종류가 없어요</Text>
            ) : null}
            <View role="list" aria-label="옷 목록" style={styles.grid} onLayout={onGridLayout}>
              {addCell}
              {cells}
            </View>
          </ScrollView>
        </>
      )}
    </View>
  );
}

// 크기는 개선 시안 v3 코디 무대(01_coordi): 칩 높이 36, 글자 탭 줄 44, 기본 상태 옷 카드 76, 격자 4열.
const styles = StyleSheet.create({
  wrap: { flex: 1 },
  flex: { flex: 1 },
  bleed: { marginHorizontal: -16, flexGrow: 0 },
  chipScroll: { flexGrow: 0, flexShrink: 0 },
  chips: { paddingHorizontal: 16 },
  chipRow: { flexDirection: "row", gap: 8 },
  chip: {
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: NEUTRAL,
  },
  chipOn: { backgroundColor: INK },
  chipLabel: { fontSize: 14, lineHeight: 20, fontWeight: "500", color: INK },
  chipLabelOn: { color: "#fff" },
  checkBox: { width: 12, height: 12, alignItems: "center", justifyContent: "center" },
  checkStroke: {
    width: 8,
    height: 4.5,
    marginTop: -2,
    borderLeftWidth: 1.75,
    borderBottomWidth: 1.75,
    transform: [{ rotate: "-45deg" }],
  },
  rowScroll: { flexGrow: 0, flexShrink: 0, marginTop: 12 },
  rowContent: { paddingHorizontal: 16 },
  row: { flexDirection: "row", gap: GAP },
  rowCell: { width: ROW_CARD, height: ROW_CARD },
  filterRow: {
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 20,
    paddingLeft: 16,
    paddingRight: 4,
  },
  toggle: { height: 44, justifyContent: "center" },
  toggleLabel: { fontSize: 15, lineHeight: 20, fontWeight: "500", color: MUTED },
  toggleLabelOn: { fontWeight: "700", color: INK },
  underline: { position: "absolute", left: 0, right: 0, bottom: 6, height: 2, borderRadius: 1 },
  underlineOn: { backgroundColor: INK },
  stepButton: {
    width: 44,
    height: 44,
    marginLeft: -20,
    alignItems: "center",
    justifyContent: "center",
  },
  stepIcon: { width: 24, height: 24 },
  mirror: { transform: [{ scaleX: -1 }] },
  stepArc: {
    position: "absolute",
    left: 6,
    top: 6,
    width: 13,
    height: 12,
    borderTopWidth: 1.75,
    borderRightWidth: 1.75,
    borderBottomWidth: 1.75,
    borderTopRightRadius: 6,
    borderBottomRightRadius: 6,
  },
  stepHead: {
    position: "absolute",
    left: 6.5,
    top: 3.6,
    width: 6.5,
    height: 6.5,
    borderLeftWidth: 1.75,
    borderBottomWidth: 1.75,
    transform: [{ rotate: "45deg" }],
  },
  // 하단 탭의 피팅룸 얼굴이 시트 위로 솟은 만큼 아래를 비워 마지막 줄이 얼굴에 가리지 않게 한다.
  body: { paddingHorizontal: 16, paddingBottom: 40 },
  stripBlock: { marginBottom: 12 },
  tabs: { height: 32, flexDirection: "row", alignItems: "center", gap: 16 },
  tab: { fontSize: 17, lineHeight: 24, fontWeight: "500", color: MUTED },
  tabOn: { color: INK, fontWeight: "700" },
  strip: { gap: 8, paddingHorizontal: 16, paddingTop: 8 },
  stripCard: { width: STRIP_CARD.width, gap: 4 },
  stripPhoto: {
    width: STRIP_CARD.width,
    height: STRIP_CARD.height,
    overflow: "hidden",
    borderRadius: 10,
    backgroundColor: STAGE_PINK,
  },
  // 착장 사진은 얼굴과 윗옷이 보이게 세로 32% 자리를 가운데로 잘라 보인다.
  stripImage: { position: "absolute", left: 0, top: -24, width: STRIP_CARD.width, height: 176 },
  stripThumbs: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    backgroundColor: NEUTRAL,
  },
  stripThumb: { width: 30, height: 52 },
  stripTitle: { fontSize: 12, lineHeight: 16, color: INK },
  empty: { marginBottom: 8, fontSize: 13, color: SUB },
  stripEmpty: { paddingVertical: 12, fontSize: 13, color: SUB },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: GAP },
  cellFallback: { width: "22%", aspectRatio: 1 },
  addCell: {
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    borderRadius: 10,
    backgroundColor: NEUTRAL,
  },
  addPlus: { fontSize: 22, lineHeight: 24, color: SUB },
  addLabel: { fontSize: 12, lineHeight: 16, fontWeight: "500", color: SUB },
  photo: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderRadius: 10,
    backgroundColor: NEUTRAL,
  },
  // 테두리를 안쪽에 덧그려 고른 카드와 안 고른 카드의 그림 크기가 같다.
  photoOn: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: BRAND,
  },
  thumb: { width: "84%", height: "84%" },
  selectedMark: {
    position: "absolute",
    top: 5,
    right: 5,
    width: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: BRAND,
  },
  // (i) 는 누르는 영역 32x32 를 카드 오른쪽 아래 모서리에 붙인다. 보이는 원은 20 이다.
  info: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  infoCircle: {
    width: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: "#fff",
  },
  infoLabel: { fontSize: 12, fontWeight: "600", color: SUB },
});
