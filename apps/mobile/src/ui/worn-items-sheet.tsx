import { wornSheetState } from "@nuno/lookbook";
import { planWishPicked, WISH_FAILED, wishPickedLabel, wishPickedMessage, wornRowStatus } from "@nuno/wishlist";
import { useEffect, useRef, useState } from "react";
import { Image, Pressable, StyleSheet, View, type ImageSourcePropType } from "react-native";
import { canUseWishlist, loadWishedSampleKeys, onWishlistChange, wishSamples } from "../composition/wishlist";
import { CHERRY } from "./garment-card";
import { HeartIcon } from "./line-icon";
import { OverlaySheet } from "./overlay-sheet";
import { Text } from "./text";

/** 입은 옷 시트의 한 줄 */
export interface WornSheetRow {
  key: string;
  name: string;
  /** 체크 상자 이름에 쓰는 긴 이름. 없으면 name */
  fullName?: string;
  categoryLabel: string;
  image: ImageSourcePropType | null;
  inCloset: boolean;
  /** 이 휴대폰에서 고를 수 없는 까닭. 있으면 체크 상자를 그리지 않는다 */
  unavailable?: string;
  /** 기본 제공 옷이면 그 키(w01). 「찜 N」 은 이 키가 있는 줄만 센다 */
  sampleKey?: string;
}

/** 찜이 열렸을 때 시트가 읽는 찜한 기본 제공 옷 키. 닫혔으면 null 이고 「찜 N」 을 그리지 않는다 */
function useSheetWishes(visible: boolean): [Set<string> | null, (next: Set<string>) => void] {
  const [wished, setWishedKeys] = useState<Set<string> | null>(null);
  useEffect(() => {
    if (!visible) return;
    let live = true;
    const read = async () => {
      const on = await canUseWishlist();
      const keys = on ? await loadWishedSampleKeys() : null;
      if (live) setWishedKeys(keys);
    };
    void read();
    const off = onWishlistChange(() => void read());
    return () => {
      live = false;
      off();
    };
  }, [visible]);
  return [wished, setWishedKeys];
}

interface WornItemsSheetProps {
  visible: boolean;
  rows: readonly WornSheetRow[];
  picked: readonly string[];
  onPick: (keys: string[]) => void;
  /** 「옷장에 담기」. 고른 줄이 없거나 모두 옷장에 있으면 부르지 않고 onNotice 로 알린다 */
  onKeep: () => void;
  /** 「트윈에 입혀 보기 N」. 고른 줄이 없으면 부르지 않는다 */
  onWear: () => void;
  onNotice: (message: string) => void;
  onClose: () => void;
  /** 옷 줄(체크 상자 밖)을 누르면 그 옷 상세를 연다. 고를 수 없는 줄은 누르지 않는다 */
  onOpen?: (key: string) => void;
  /** 열 수 있는 옷 줄 끝에 「›」 를 둔다 */
  showOpenMark?: boolean;
  /** 시트 제목. 없으면 「입은 옷 N벌」 */
  title?: string;
  /** 옷 줄 위 구역 제목. 게시물의 「게시자가 등록한 옷 N」 */
  section?: string;
}

/**
 * 룩의 입은 옷 시트: 옷마다 체크 상자, 그림, 종류, 이름, 「찜함」, 「옷장에 있음」.
 * 아래 「찜 N」(찜이 열렸을 때만), 「옷장에 담기」, 「트윈에 입혀 보기」. 옷 줄을 누르면 그 옷 상세가 열린다.
 * 「찜 N」 은 고른 기본 제공 옷만 센다. 찜은 옷장 「담은 옷」 과 다른 목록이라 옷장은 그대로다.
 */
export function WornItemsSheet(props: WornItemsSheetProps) {
  const { rows, picked, onPick, onNotice } = props;
  const choosable = rows.filter((row) => !row.unavailable).map((row) => row.key);
  const allPicked = choosable.length > 0 && picked.length === choosable.length;
  const missing = rows.filter((row) => picked.includes(row.key) && !row.inCloset).length;
  const state = wornSheetState(picked.length, missing);
  const [wished, setWishedKeys] = useSheetWishes(props.visible);
  const wishing = useRef(false);
  const pickedSamples = rows.flatMap((row) =>
    picked.includes(row.key) && row.sampleKey && !row.unavailable ? [row.sampleKey] : [],
  );

  const wish = async () => {
    if (!wished || wishing.current) return;
    const plan = planWishPicked(pickedSamples, wished);
    if (plan.kind === "notice") {
      onNotice(plan.message);
      return;
    }
    wishing.current = true;
    try {
      const added = await wishSamples(plan.keys);
      if (added === null) {
        onNotice(WISH_FAILED);
        return;
      }
      setWishedKeys(new Set([...wished, ...plan.keys]));
      onNotice(wishPickedMessage(added));
    } finally {
      wishing.current = false;
    }
  };

  const keep = () => {
    if (picked.length === 0) onNotice("담을 옷을 먼저 골라 주세요");
    else if (missing === 0) onNotice("고른 옷은 이미 옷장에 있어요");
    else props.onKeep();
  };
  const wear = () => {
    if (picked.length === 0) onNotice("입혀 볼 옷을 먼저 골라 주세요");
    else props.onWear();
  };

  return (
    <OverlaySheet
      visible={props.visible}
      title={props.title ?? `입은 옷 ${rows.length}벌`}
      onClose={props.onClose}
      headerAction={
        <Pressable
          role="button"
          hitSlop={10}
          onPress={() => onPick(allPicked ? [] : choosable)}
          style={styles.pickAll}
        >
          <Text style={styles.pickAllLabel}>{allPicked ? "전체 선택 해제" : "전체 선택"}</Text>
        </Pressable>
      }
    >
      {props.section ? <Text style={styles.section}>{props.section}</Text> : null}
      {rows.map((row) => {
        const on = picked.includes(row.key);
        const opens = props.onOpen !== undefined && !row.unavailable;
        return (
          <View key={row.key} style={styles.row}>
            {row.unavailable ? (
              <View style={styles.boxSpace} />
            ) : (
              <Pressable
                role="checkbox"
                aria-checked={on}
                aria-label={`${row.fullName ?? row.name} 고르기`}
                onPress={() =>
                  onPick(on ? picked.filter((key) => key !== row.key) : [...picked, row.key])
                }
                style={[styles.box, on && styles.boxOn]}
              >
                {on ? <Text style={styles.boxMark}>✓</Text> : null}
              </Pressable>
            )}
            <Pressable
              role={opens ? "button" : undefined}
              aria-label={opens ? `${row.fullName ?? row.name} 상세 보기` : undefined}
              disabled={!opens}
              onPress={() => props.onOpen?.(row.key)}
              style={styles.rowBody}
            >
              <View style={styles.rowPhoto}>
                {row.image ? (
                  <Image source={row.image} resizeMode="contain" style={styles.fill} />
                ) : null}
              </View>
              <View style={styles.rowText}>
                <Text style={styles.muted}>{row.categoryLabel}</Text>
                <Text style={styles.itemName} numberOfLines={1}>
                  {row.name}
                </Text>
                {row.unavailable ? <Text style={styles.muted}>{row.unavailable}</Text> : null}
                {(() => {
                  if (row.unavailable) return null;
                  const status = wornRowStatus(
                    Boolean(wished && row.sampleKey && wished.has(row.sampleKey)),
                    row.inCloset,
                  );
                  return status ? <Text style={styles.inCloset}>{status}</Text> : null;
                })()}
              </View>
              {opens && props.showOpenMark ? (
                <Text aria-hidden style={styles.openMark}>
                  ›
                </Text>
              ) : null}
            </Pressable>
          </View>
        );
      })}
      {state.line ? <Text style={styles.line}>{state.line}</Text> : null}
      <View style={styles.sheetButtons}>
        {wished ? (
          <Pressable role="button" onPress={() => void wish()} style={styles.wish}>
            <View style={styles.wishInner}>
              <HeartIcon color="#151314" size={18} hole="#F1EFED" />
              <Text numberOfLines={1} style={styles.halfLabel}>
                {wishPickedLabel(pickedSamples.length)}
              </Text>
            </View>
          </Pressable>
        ) : null}
        <Pressable
          role="button"
          onPress={keep}
          style={[styles.half, state.closet.active ? styles.outline : styles.idle]}
        >
          <Text style={[styles.halfLabel, !state.closet.active && styles.idleLabel]}>
            {state.closet.label}
          </Text>
        </Pressable>
        <Pressable
          role="button"
          onPress={wear}
          style={[styles.half, state.wear.active ? styles.cherry : styles.idle]}
        >
          <Text style={[styles.halfLabel, state.wear.active ? styles.white : styles.idleLabel]}>
            {state.wear.label}
          </Text>
        </Pressable>
      </View>
    </OverlaySheet>
  );
}

const styles = StyleSheet.create({
  fill: { width: "100%", height: "100%" },
  muted: { fontSize: 12, color: "#5F5C56" },
  itemName: { fontSize: 13, fontWeight: "600", color: "#151314" },
  pickAll: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: "#F4F3F1",
  },
  pickAllLabel: { fontSize: 12, color: "#151314" },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  box: {
    width: 22,
    height: 22,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: "#C9C6C0",
  },
  boxSpace: { width: 22 },
  boxOn: { borderColor: CHERRY, backgroundColor: CHERRY },
  boxMark: { color: "#fff", fontSize: 13, fontWeight: "800" },
  rowBody: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10 },
  rowPhoto: { width: 52, height: 52, padding: 4, borderRadius: 8, backgroundColor: "#F4F3F1" },
  rowText: { flex: 1, gap: 2 },
  openMark: { fontSize: 22, lineHeight: 24, color: "#9A968F", paddingHorizontal: 4 },
  inCloset: { fontSize: 12, fontWeight: "700", color: CHERRY },
  line: { fontSize: 13, color: "#5F5C56" },
  section: { fontSize: 14, fontWeight: "700", color: "#151314" },
  sheetButtons: { flexDirection: "row", gap: 8 },
  half: { flex: 1, alignItems: "center", paddingVertical: 13, borderRadius: 12 },
  outline: { borderWidth: 1.5, borderColor: "#151314", backgroundColor: "#fff" },
  cherry: { backgroundColor: CHERRY },
  idle: { backgroundColor: "#E7E6E3" },
  wish: { alignItems: "center", paddingVertical: 13, paddingHorizontal: 14, borderRadius: 12, backgroundColor: "#F1EFED" },
  wishInner: { flexDirection: "row", alignItems: "center", gap: 4 },
  halfLabel: { fontSize: 14, fontWeight: "700", color: "#151314" },
  white: { color: "#fff" },
  idleLabel: { color: "#5F5C56" },
});
