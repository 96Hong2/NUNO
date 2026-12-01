import {
  DEFAULT_SHARE_EXPIRY_DAYS,
  expiryLabel,
  SHARE_EXPIRY_DAYS,
  SHARE_LINK_NOTE,
  SHARE_SWITCH_OFF_NOTE,
  shareCreateResult,
  type ShareExpiryDays,
} from "@nuno/share";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import {
  canCreateShareLinks,
  createAndCopyShareLink,
  loadShareLook,
  newShareRequestId,
  type ShareLook,
} from "../../src/composition/share";
import { useAppToast } from "../../src/ui/app-toast";
import { AiBadge } from "../../src/ui/book-look-image";
import { STAGE_PINK } from "../../src/ui/coordi-stage";
import { ShareConfirmSheet } from "../../src/ui/share-confirm-sheet";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#E7E6E3";
const SURFACE = "#F6F5F3";

type Load = { kind: "loading" } | { kind: "ready"; look: ShareLook } | { kind: "missing" };

// 「공유 링크 만들기」: 룩 카드, 「링크 만료일」(기본 「7일」), 안내 글, 「링크 만들기」.
// 「링크 만들기」 는 「링크를 만들까요?」 시트를 연다. 시트를 열 때 만든 요청 ID 를 닫힐 때까지 다시 보낸다.
export default function ShareMakeScreen() {
  const { lookId } = useLocalSearchParams<{ lookId: string }>();
  const router = useRouter();
  const toast = useAppToast();
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [switchOn, setSwitchOn] = useState<boolean | null>(null);
  const [days, setDays] = useState<ShareExpiryDays>(DEFAULT_SHARE_EXPIRY_DAYS);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // 같은 틱의 연타도 한 번만 보낸다. 서버도 요청 ID 로 링크를 하나만 만든다.
  const sending = useRef(false);

  useEffect(() => {
    let alive = true;
    void loadShareLook(lookId).then(
      (look) => alive && setLoad(look ? { kind: "ready", look } : { kind: "missing" }),
    );
    void canCreateShareLinks().then((on) => alive && setSwitchOn(on));
    return () => {
      alive = false;
    };
  }, [lookId]);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/fitting/lookbook"));

  const openSheet = () => setRequestId(newShareRequestId());
  const closeSheet = () => {
    if (!sending.current) setRequestId(null);
  };

  const create = async () => {
    if (!requestId || sending.current) return;
    sending.current = true;
    setBusy(true);
    const outcome = await createAndCopyShareLink(lookId, days, requestId);
    sending.current = false;
    setBusy(false);
    const result = shareCreateResult(outcome, days);
    if (outcome === "switch_off") setSwitchOn(false);
    if (!result.closeSheet) {
      toast.show(result.message);
      return;
    }
    setRequestId(null);
    toast.show(result.message);
    if (outcome === "signed_out") {
      // 로그아웃된 기기에는 저장한 룩이 보이지 않는다. 로그인 자리가 있는 마이로 간다.
      if (router.canDismiss()) router.dismissAll();
      router.navigate("/my");
      return;
    }
    if (outcome !== "switch_off") back();
  };

  const canMake = load.kind === "ready" && switchOn === true;

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <Pressable role="button" aria-label="뒤로" hitSlop={12} onPress={back} style={styles.side}>
          <Text style={styles.backIcon}>‹</Text>
        </Pressable>
        <Text role="heading" aria-level={1} style={styles.headerTitle}>
          공유 링크 만들기
        </Text>
        <View style={styles.side} />
      </View>
      {load.kind === "missing" ? (
        <View style={styles.missing}>
          <Text style={styles.muted}>이 룩을 찾지 못했어요</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.body}>
          <View style={styles.card}>
            <View style={styles.photo}>
              {load.kind === "ready" ? (
                <Image
                  role="img"
                  aria-label="완성 룩 사진"
                  source={{ uri: load.look.imageUrl }}
                  resizeMode="cover"
                  style={styles.fill}
                />
              ) : null}
              <AiBadge />
            </View>
            <View style={styles.cardText}>
              <Text style={styles.lookTitle} numberOfLines={1}>
                {load.kind === "ready" ? load.look.title : ""}
              </Text>
              <Text style={styles.worn} numberOfLines={3}>
                {load.kind === "ready" ? load.look.wornNames.join(", ") : ""}
              </Text>
            </View>
          </View>

          <Text style={styles.section}>링크 만료일</Text>
          <View role="radiogroup" aria-label="링크 만료일" style={styles.segment}>
            {SHARE_EXPIRY_DAYS.map((option) => {
              const on = option === days;
              return (
                <Pressable
                  key={option}
                  role="radio"
                  aria-checked={on}
                  onPress={() => setDays(option)}
                  style={[styles.segmentItem, on && styles.segmentOn]}
                >
                  <Text style={[styles.segmentLabel, on && styles.segmentLabelOn]}>
                    {expiryLabel(option)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.note}>
            <Text style={styles.noteText}>{SHARE_LINK_NOTE}</Text>
          </View>
        </ScrollView>
      )}
      {load.kind === "missing" ? null : (
        <View style={styles.footer}>
          {switchOn === false ? <Text style={styles.off}>{SHARE_SWITCH_OFF_NOTE}</Text> : null}
          <Pressable
            role="button"
            disabled={!canMake}
            onPress={openSheet}
            style={[styles.primary, !canMake && styles.disabled]}
          >
            <Text style={styles.primaryLabel}>링크 만들기</Text>
          </Pressable>
        </View>
      )}
      <ShareConfirmSheet
        visible={requestId !== null}
        days={days}
        busy={busy}
        onCreate={() => void create()}
        onClose={closeSheet}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  side: { width: 40, alignItems: "flex-start" },
  backIcon: { fontSize: 28, color: INK },
  headerTitle: { flex: 1, textAlign: "center", fontSize: 17, fontWeight: "700", color: INK },
  body: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24 },
  card: {
    flexDirection: "row",
    gap: 14,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: LINE,
  },
  photo: {
    width: 96,
    height: 128,
    overflow: "hidden",
    borderRadius: 10,
    backgroundColor: STAGE_PINK,
  },
  fill: { width: "100%", height: "100%" },
  cardText: { flex: 1, gap: 6, paddingTop: 4 },
  lookTitle: { fontSize: 16, fontWeight: "700", color: INK },
  worn: { fontSize: 13, lineHeight: 19, color: SUB },
  section: { marginTop: 28, fontSize: 15, fontWeight: "700", color: INK },
  segment: {
    flexDirection: "row",
    marginTop: 10,
    padding: 4,
    gap: 4,
    borderRadius: 12,
    backgroundColor: SURFACE,
  },
  segmentItem: {
    flex: 1,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
  },
  segmentOn: { backgroundColor: "#fff", boxShadow: "0px 1px 3px rgba(21,19,20,0.12)" },
  segmentLabel: { fontSize: 15, fontWeight: "600", color: SUB },
  segmentLabelOn: { color: INK, fontWeight: "700" },
  note: { marginTop: 16, padding: 14, borderRadius: 12, backgroundColor: SURFACE },
  noteText: { fontSize: 13, lineHeight: 20, color: SUB },
  missing: { flex: 1, alignItems: "center", justifyContent: "center" },
  muted: { fontSize: 14, color: SUB },
  footer: { gap: 8, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16 },
  off: { fontSize: 13, color: SUB, textAlign: "center" },
  primary: {
    alignItems: "center",
    justifyContent: "center",
    height: 52,
    borderRadius: 12,
    backgroundColor: INK,
  },
  disabled: { opacity: 0.4 },
  primaryLabel: { color: "#fff", fontSize: 16, fontWeight: "600" },
});
