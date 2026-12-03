import {
  SHARE_LINKS_EMPTY_BODY,
  SHARE_LINKS_EMPTY_TITLE,
  SHARE_LINKS_NOTE,
  shareOpenCountLabel,
} from "@nuno/share";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  copyShareLink,
  loadMyShareLinks,
  revokedCard,
  revokeMyShareLink,
  type MyShareLink,
} from "../src/composition/share";
import { useAppToast } from "../src/ui/app-toast";
import { STAGE_PINK } from "../src/ui/coordi-stage";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#EDECEA";
const SURFACE = "#F4F3F1";

type Load = { kind: "loading" } | { kind: "ready"; links: MyShareLink[] } | { kind: "failed" };

// 「설정」 의 「내 공유 링크」. 열린 카드에는 「링크 복사」 와 「공유 중지」 가 있다.
// 「공유 중지」 는 확인 시트 없이 바로 닫는다. 닫힌 카드는 흐리게 「공유 종료」, 만료가 있던 옛 링크가 지났으면 「만료됨」 배지다.
// 카드의 입은 옷은 한 줄에 하나씩 보이고, 만료일은 보이지 않는다.
// 화면에 돌아올 때마다 다시 읽어 조회 수를 새로 보인다.
export default function ShareLinksScreen() {
  const router = useRouter();
  const toast = useAppToast();
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [busy, setBusy] = useState<string | null>(null);

  const reload = useCallback(() => {
    void loadMyShareLinks().then((links) =>
      setLoad(links ? { kind: "ready", links } : { kind: "failed" }),
    );
  }, []);
  useFocusEffect(reload);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/settings"));

  const revoke = async (link: MyShareLink) => {
    if (busy) return;
    setBusy(link.linkId);
    const done = await revokeMyShareLink(link.linkId);
    setBusy(null);
    if (!done) {
      toast.show("공유를 중지하지 못했어요. 잠시 후 다시 시도해 주세요");
      return;
    }
    setLoad((current) =>
      current.kind === "ready"
        ? {
            kind: "ready",
            links: current.links.map((row) =>
              row.linkId === link.linkId ? revokedCard(row) : row,
            ),
          }
        : current,
    );
    toast.show("공유를 중지했어요");
  };

  const copy = async (link: MyShareLink) => {
    toast.show((await copyShareLink(link.url)) ? "링크를 복사했어요" : "링크를 복사하지 못했어요");
  };

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <Pressable role="button" aria-label="뒤로" hitSlop={12} onPress={back} style={styles.side}>
          <Text style={styles.backIcon}>‹</Text>
        </Pressable>
        <Text role="heading" aria-level={1} style={styles.headerTitle}>
          내 공유 링크
        </Text>
        <View style={styles.side} />
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.note}>{SHARE_LINKS_NOTE}</Text>
        {load.kind === "loading" ? (
          <ActivityIndicator aria-label="공유 링크를 불러오는 중" color={INK} />
        ) : null}
        {load.kind === "failed" ? (
          <View style={styles.missing}>
            <Text style={styles.missingText}>공유 링크를 불러오지 못했어요</Text>
            <Pressable role="button" onPress={reload} style={styles.retry}>
              <Text style={styles.retryLabel}>다시 불러오기</Text>
            </Pressable>
          </View>
        ) : null}
        {load.kind === "ready" && load.links.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>{SHARE_LINKS_EMPTY_TITLE}</Text>
            <Text style={styles.emptyBody}>{SHARE_LINKS_EMPTY_BODY}</Text>
          </View>
        ) : null}
        {load.kind === "ready" && load.links.length > 0 ? (
          <View role="list" aria-label="내 공유 링크" style={styles.list}>
            {load.links.map((link) => (
              <LinkCard
                key={link.linkId}
                link={link}
                busy={busy === link.linkId}
                onCopy={() => void copy(link)}
                onRevoke={() => void revoke(link)}
              />
            ))}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

function LinkCard({
  link,
  busy,
  onCopy,
  onRevoke,
}: {
  link: MyShareLink;
  busy: boolean;
  onCopy: () => void;
  onRevoke: () => void;
}) {
  const open = link.state === "open";
  return (
    <View role="listitem" style={StyleSheet.flatten([styles.card, !open && styles.closed])}>
      <View style={styles.thumb}>
        {link.imageUrl ? (
          <Image
            role="img"
            aria-label="완성 룩 사진"
            source={{ uri: link.imageUrl }}
            resizeMode="cover"
            style={styles.fill}
          />
        ) : null}
      </View>
      <View style={styles.cardText}>
        <Text style={styles.title} numberOfLines={1}>
          {link.title}
        </Text>
        {link.wornLines.length > 0 ? (
          <View aria-label="입은 옷" style={styles.worn}>
            {link.wornLines.map((line, index) => (
              <Text key={`${index}-${line}`} style={styles.wornLine} numberOfLines={1}>
                {line}
              </Text>
            ))}
          </View>
        ) : null}
        <Text style={styles.sub}>{link.dates}</Text>
        <Text style={styles.sub}>{shareOpenCountLabel(link.openCount)}</Text>
        {open ? (
          <View style={styles.actions}>
            <Pressable role="button" onPress={onCopy} style={styles.action}>
              <Text style={styles.actionLabel}>링크 복사</Text>
            </Pressable>
            <Pressable
              role="button"
              disabled={busy}
              onPress={onRevoke}
              style={StyleSheet.flatten([styles.action, busy && styles.busy])}
            >
              <Text style={styles.actionLabel}>공유 중지</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.badge}>
            <Text style={styles.badgeLabel}>
              {link.state === "revoked" ? "공유 종료" : "만료됨"}
            </Text>
          </View>
        )}
      </View>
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
  body: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 40, gap: 14 },
  note: { fontSize: 13, lineHeight: 20, color: SUB },
  list: { gap: 12 },
  card: {
    flexDirection: "row",
    gap: 14,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: LINE,
  },
  closed: { opacity: 0.5 },
  thumb: {
    width: 72,
    height: 96,
    overflow: "hidden",
    borderRadius: 10,
    backgroundColor: STAGE_PINK,
  },
  fill: { width: "100%", height: "100%" },
  cardText: { flex: 1, gap: 4, paddingTop: 2 },
  title: { fontSize: 16, fontWeight: "700", color: INK },
  sub: { fontSize: 13, lineHeight: 18, color: SUB },
  worn: { gap: 0 },
  wornLine: { fontSize: 13, lineHeight: 18, color: INK },
  actions: { flexDirection: "row", gap: 8, marginTop: 6 },
  action: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#D9D6D0",
  },
  actionLabel: { fontSize: 13, fontWeight: "600", color: INK },
  busy: { opacity: 0.5 },
  badge: {
    alignSelf: "flex-start",
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: SURFACE,
  },
  badgeLabel: { fontSize: 12, fontWeight: "700", color: SUB },
  empty: { alignItems: "center", gap: 6, marginTop: 48 },
  emptyTitle: { fontSize: 15, fontWeight: "700", color: INK },
  emptyBody: { fontSize: 13, lineHeight: 19, color: SUB, textAlign: "center" },
  missing: { gap: 12, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: LINE },
  missingText: { fontSize: 15, lineHeight: 21, fontWeight: "700", color: INK },
  retry: {
    alignSelf: "flex-start",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: SURFACE,
  },
  retryLabel: { fontSize: 14, fontWeight: "700", color: INK },
});
