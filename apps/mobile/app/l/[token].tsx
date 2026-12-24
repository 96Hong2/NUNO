import { EMPTY_REPORT_DRAFT, reportOutcomeMessage, type ReportDraft } from "@nuno/safety";
import {
  SHARE_DEAD_BODY,
  SHARE_DEAD_TITLE,
  SHARE_SIGNED_OUT_BODY,
  SHARE_SIGNED_OUT_TITLE,
} from "@nuno/share";
import { GARMENT_CATEGORIES } from "@nuno/wardrobe";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import {
  blockShareLinkOwner,
  sendShareLinkReport,
  UNNAMED_USER,
} from "../../src/composition/safety";
import { loadSharedLook, type SharedLookLoad } from "../../src/composition/share";
import { useAppToast } from "../../src/ui/app-toast";
import { STAGE_PINK } from "../../src/ui/coordi-stage";
import { ConfirmSheet } from "../../src/ui/generate-sheets";
import { OverlayFooter, OverlayHeader } from "../../src/ui/overlay-screen";
import { InitialAvatar } from "../../src/ui/initial-avatar";
import { ReportSheet } from "../../src/ui/report-sheet";
import { Spinner } from "../../src/ui/spinner";
import { ServerPhoto } from "../../src/ui/server-photo";
import { Text } from "../../src/ui/text";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#EDECEA";
/** 알림 띠를 아래 버튼 둘 위로 띄운다 */
const TOAST_OVER_FOOTER = { bottom: 136 };

type Load = { kind: "loading" } | SharedLookLoad;

// 앱 안 받는 화면: 로그인한 채 공유 링크 경로(/l/<토큰>)를 열면 뜬다.
// 룩 그림(서버 사본, 왼쪽 위 인공지능 생성 표시가 그림에 들어 있다), 제목, 입은 옷, 「NUNO 에서 나도 입어 보기」,
// 「이 콘텐츠 신고하기」 순서다. 신고한 뒤에는 「이 사용자 차단」 이 생긴다. 닫힌 링크는 「이 링크는 볼 수 없어요」 다.
// 로그인하지 않았으면 링크가 열려 있어도 볼 수 없어, 로그인 안내와 마이로 가는 버튼을 보인다.
// 주인 프로필이 열려 있으면(2차 출시) 제목 아래 만든 사람 줄 「프로필 보기 ›」 가 그 사람 프로필을 연다.
export default function SharedLookScreen() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const router = useRouter();
  const toast = useAppToast();
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [reportOpen, setReportOpen] = useState(false);
  const [draft, setDraft] = useState<ReportDraft>(EMPTY_REPORT_DRAFT);
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const [blocked, setBlocked] = useState(false);

  const reload = () => {
    setLoad({ kind: "loading" });
    void loadSharedLook(token).then(setLoad);
  };
  useEffect(reload, [token]);

  const close = () => (router.canGoBack() ? router.back() : router.replace("/home"));
  const goHome = () => {
    if (router.canDismiss()) router.dismissAll();
    router.navigate("/home");
  };
  // 로그인 자리는 마이에 있다
  const goMy = () => {
    if (router.canDismiss()) router.dismissAll();
    router.navigate("/my");
  };

  const openReport = () => {
    setDraft(EMPTY_REPORT_DRAFT);
    setReportOpen(true);
  };

  // 보냈거나 이미 신고했으면 시트를 닫고 「이 사용자 차단」 을 보인다. 보내지 못하면 시트를 둔 채 알린다.
  // 그 사이 링크가 닫혔으면(404) 다시 보내도 같으므로 시트를 닫고 닫힌 화면으로 바꾼다.
  const sendReport = async () => {
    if (reporting) return;
    setReporting(true);
    const outcome = await sendShareLinkReport(token, draft);
    setReporting(false);
    if (outcome === "failed") {
      toast.show(reportOutcomeMessage(outcome), undefined, TOAST_OVER_FOOTER);
      return;
    }
    setReportOpen(false);
    if (outcome === "closed") {
      setLoad({ kind: "closed" });
      return;
    }
    setReported(true);
    toast.show(
      reportOutcomeMessage(outcome),
      blocked ? [] : [{ label: "이 사용자 차단", onPress: () => setBlockOpen(true) }],
      TOAST_OVER_FOOTER,
    );
    // 바로 숨기는 사유인지는 서버가 정한다. 다시 읽어 서버가 숨겼으면 닫힌 화면으로 바꾼다.
    if (outcome === "sent") {
      void loadSharedLook(token).then((next) => {
        if (next.kind === "closed") setLoad(next);
      });
    }
  };

  const block = async () => {
    if (blocking) return;
    setBlocking(true);
    const outcome = await blockShareLinkOwner(token);
    setBlocking(false);
    if (outcome === "failed") {
      toast.show("차단하지 못했어요. 잠시 후 다시 시도해 주세요", undefined, TOAST_OVER_FOOTER);
      return;
    }
    setBlockOpen(false);
    if (outcome === "self") {
      toast.show("내 링크는 차단할 수 없어요", undefined, TOAST_OVER_FOOTER);
      return;
    }
    setBlocked(true);
    toast.show("차단했어요. 설정의 차단 목록에서 해제할 수 있어요", undefined, TOAST_OVER_FOOTER);
  };

  return (
    <View style={styles.screen}>
      <OverlayHeader onBack={close} backKind="close" />
      {load.kind === "loading" ? (
        <View style={styles.center}>
          <Spinner aria-label="룩을 불러오는 중" color={INK} />
        </View>
      ) : null}
      {load.kind === "failed" ? (
        <View style={styles.center}>
          <Text style={styles.deadTitle}>룩을 불러오지 못했어요</Text>
          <Pressable role="button" onPress={reload} style={styles.secondary}>
            <Text style={styles.secondaryLabel}>다시 불러오기</Text>
          </Pressable>
        </View>
      ) : null}
      {load.kind === "closed" ? (
        <View style={styles.center}>
          <Text style={styles.deadIcon}>🔗</Text>
          <Text role="heading" aria-level={1} style={styles.deadTitle}>
            {SHARE_DEAD_TITLE}
          </Text>
          <Text style={styles.deadBody}>{SHARE_DEAD_BODY}</Text>
          <Pressable role="button" onPress={goHome} style={styles.secondary}>
            <Text style={styles.secondaryLabel}>NUNO 둘러보기</Text>
          </Pressable>
        </View>
      ) : null}
      {load.kind === "signed_out" ? (
        <View style={styles.center}>
          <Text style={styles.deadIcon}>🔒</Text>
          <Text role="heading" aria-level={1} style={styles.deadTitle}>
            {SHARE_SIGNED_OUT_TITLE}
          </Text>
          <Text style={styles.deadBody}>{SHARE_SIGNED_OUT_BODY}</Text>
          <Pressable role="button" onPress={goMy} style={styles.secondary}>
            <Text style={styles.secondaryLabel}>로그인</Text>
          </Pressable>
        </View>
      ) : null}
      {load.kind === "ready" ? (
        <>
          <ScrollView contentContainerStyle={styles.body}>
            <View style={styles.photo}>
              <ServerPhoto
                role="img"
                aria-label="완성 룩 사진"
                uri={load.look.imageUrl}
                resizeMode="contain"
                style={styles.fill}
              />
            </View>
            <Text role="heading" aria-level={1} style={styles.title}>
              {load.look.title}
            </Text>
            {load.look.owner ? (
              <ShareOwnerRow
                name={load.look.owner.nickname ?? UNNAMED_USER}
                onOpen={() =>
                  router.push({
                    pathname: "/user/[userId]",
                    params: { userId: load.look.owner?.userId ?? "" },
                  })
                }
              />
            ) : null}
            <View role="list" aria-label="입은 옷" style={styles.worn}>
              {load.look.wornItems.map((item, index) => (
                <View
                  key={`${index}-${item.name}`}
                  role="listitem"
                  style={StyleSheet.flatten([styles.wornRow, index > 0 && styles.divider])}
                >
                  <Text style={styles.wornName} numberOfLines={1}>
                    {item.name}
                  </Text>
                  <Text style={styles.wornCategory}>
                    {GARMENT_CATEGORIES.find((option) => option.key === item.category)?.label ?? ""}
                  </Text>
                </View>
              ))}
            </View>
          </ScrollView>
          <OverlayFooter style={styles.footer}>
            <Pressable role="button" onPress={goHome} style={styles.primary}>
              <Text style={styles.primaryLabel}>NUNO 에서 나도 입어 보기</Text>
            </Pressable>
            <View style={styles.links}>
              <Pressable
                role="button"
                aria-label="이 콘텐츠 신고하기"
                onPress={openReport}
                style={styles.textButton}
              >
                <Text style={styles.textButtonLabel}>⚑ 이 콘텐츠 신고하기</Text>
              </Pressable>
              {reported ? (
                <Pressable
                  role="button"
                  disabled={blocked}
                  onPress={() => setBlockOpen(true)}
                  style={styles.textButton}
                >
                  <Text style={styles.textButtonLabel}>
                    {blocked ? "차단했어요" : "이 사용자 차단"}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </OverlayFooter>
        </>
      ) : null}
      <ReportSheet
        visible={reportOpen}
        draft={draft}
        busy={reporting}
        onChange={setDraft}
        onSend={() => void sendReport()}
        onClose={() => setReportOpen(false)}
      />
      <ConfirmSheet
        visible={blockOpen}
        title="이 사용자를 차단할까요?"
        body="서로의 게시물이 보이지 않아요"
        action="차단하기"
        busy={blocking}
        onConfirm={() => void block()}
        onClose={() => setBlockOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10, padding: 24 },
  deadIcon: { fontSize: 28 },
  deadTitle: { fontSize: 18, fontWeight: "700", color: INK, textAlign: "center" },
  deadBody: { fontSize: 14, lineHeight: 21, color: SUB, textAlign: "center" },
  body: { paddingHorizontal: 20, paddingBottom: 24 },
  photo: {
    width: "100%",
    aspectRatio: 3 / 4,
    overflow: "hidden",
    borderRadius: 16,
    backgroundColor: STAGE_PINK,
  },
  fill: { width: "100%", height: "100%" },
  title: { marginTop: 18, fontSize: 20, fontWeight: "700", color: INK },
  worn: { marginTop: 16, borderTopWidth: 1, borderBottomWidth: 1, borderColor: LINE },
  wornRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  divider: { borderTopWidth: 1, borderTopColor: LINE },
  wornName: { flex: 1, fontSize: 15, color: INK },
  wornCategory: { fontSize: 13, color: SUB },
  footer: { gap: 6, backgroundColor: "#fff" },
  primary: {
    alignItems: "center",
    justifyContent: "center",
    height: 52,
    borderRadius: 12,
    backgroundColor: INK,
  },
  primaryLabel: { color: "#fff", fontSize: 16, fontWeight: "600" },
  links: { flexDirection: "row", justifyContent: "center", gap: 16 },
  textButton: { paddingVertical: 10, paddingHorizontal: 4 },
  textButtonLabel: { fontSize: 13, fontWeight: "600", color: SUB },
  secondary: {
    marginTop: 8,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: "#F4F3F1",
  },
  secondaryLabel: { fontSize: 14, fontWeight: "700", color: INK },
});

/** 받는 화면 제목 아래 만든 사람 줄: 이름 첫 글자 원, 이름, 「프로필 보기 ›」 */
function ShareOwnerRow({ name, onOpen }: { name: string; onOpen: () => void }) {
  return (
    <Pressable
      role="button"
      aria-label={`${name} 프로필 보기`}
      onPress={onOpen}
      style={ownerStyles.row}
    >
      <InitialAvatar name={name} size={32} />
      <Text style={ownerStyles.name} numberOfLines={1}>
        {name}
      </Text>
      <Text style={ownerStyles.link}>프로필 보기 ›</Text>
    </Pressable>
  );
}

const ownerStyles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 12, paddingVertical: 4 },
  name: { flex: 1, fontSize: 15, fontWeight: "700", color: INK },
  link: { fontSize: 13, fontWeight: "600", color: SUB },
});
