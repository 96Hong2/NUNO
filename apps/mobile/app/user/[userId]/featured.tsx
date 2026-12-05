import { TWIN_LOOK_SUBTITLE, twinLookHeader } from "@nuno/feed";
import { EMPTY_REPORT_DRAFT, reportOutcomeMessage, type ReportDraft } from "@nuno/safety";
import { lookTitleFromNames } from "@nuno/lookbook";
import {
  FOLLOW_FAILED,
  featuredHeader,
  toggleFollow,
  TRY_ON_DIRECT_ONLY,
  UNVIEWABLE_PROFILE,
  type FollowState,
} from "@nuno/social";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { sendResultReport } from "../../../src/composition/safety";
import {
  loadUserProfile,
  setFollowing,
  tryOnPublicLook,
  type PublicLook,
  type UserProfile,
} from "../../../src/composition/social";
import { toastAboveFooter, useAppToast } from "../../../src/ui/app-toast";
import { FollowButton } from "../../../src/ui/follow-button";
import { InitialAvatar } from "../../../src/ui/initial-avatar";
import { OverlayFooter, OverlayHeader } from "../../../src/ui/overlay-screen";
import { OverlaySheet } from "../../../src/ui/overlay-sheet";
import { PhotoPager } from "../../../src/ui/photo-pager";
import { usePublicWornSheet } from "../../../src/ui/public-worn-sheet";
import { ReportSheet } from "../../../src/ui/report-sheet";
import { COLOR, SPACE } from "../../../src/ui/theme";
import { useSafeAreaInsets } from "react-native-safe-area-context";

// 남의 대표 룩만 넘겨 보는 화면(2차 출시). 머리 줄 「<이름>의 대표 룩」, 작성자 줄(「대표 룩 n / N」, 「팔로우」),
// 사진(「AI 생성」, 「n / N」, 점 표시, 「이전 대표 룩」, 「다음 대표 룩」, 「입은 옷 N」), 룩 제목, 작은 사진 줄,
// 아래 고정 「트윈에 입혀 보기」. 넓은 단추는 코디 전체를 그 룩으로 바꾸고 「코디」 무대에 「되돌리기」 를 남긴다.
// result=<결과 ID> 로 열면 탐색 「트윈 룩」 한 장 보기다. 머리 줄 「<이름>의 룩」, 작성자 줄 「트윈이 입은 룩」 이고
// 쪽 번호, 점, 작은 사진 줄이 없다. 그 결과가 대표 룩이나 공개 룩북 룩에 있을 때만 열린다(대표 룩이 없어도 된다).
export default function FeaturedLookViewer() {
  const params = useLocalSearchParams<{ userId: string; i?: string; result?: string }>();
  const one = params.result;
  const router = useRouter();
  const toast = useAppToast();
  const insets = useSafeAreaInsets();
  const width = useWindowDimensions().width;
  const worn = usePublicWornSheet();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "closed" | "failed">("loading");
  const [index, setIndex] = useState(() => Math.max(0, Number.parseInt(params.i ?? "0", 10) || 0));
  const [follow, setFollow] = useState<FollowState | null>(null);
  const [followBusy, setFollowBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [draft, setDraft] = useState<ReportDraft>(EMPTY_REPORT_DRAFT);
  const [reporting, setReporting] = useState(false);
  const [trying, setTrying] = useState(false);
  const toastOffset = { bottom: toastAboveFooter(insets.bottom) };

  useFocusEffect(
    useCallback(() => {
      let live = true;
      void loadUserProfile(params.userId).then((next) => {
        if (!live) return;
        if (next.kind === "ready" && viewLooks(next.profile, one).length > 0) {
          setProfile(next.profile);
          setFollow({ following: next.profile.following, followerCount: next.profile.followerCount });
          setIndex((current) => Math.min(current, viewLooks(next.profile, one).length - 1));
          setState("ready");
        } else if (next.kind === "failed") setState("failed");
        else if (next.kind === "me") router.replace("/my");
        else setState("closed");
      });
      return () => {
        live = false;
      };
    }, [params.userId, router, one]),
  );

  const close = () => (router.canGoBack() ? router.back() : router.replace("/home"));
  const looks = profile ? viewLooks(profile, one) : [];
  const look = looks[index];
  const title = look ? lookTitleFromNames(look.wornItems.map((item) => item.name)) : "";
  const photoHeight = Math.round((width * 4) / 3);

  const pressFollow = async () => {
    if (!follow || followBusy) return;
    const before = follow;
    const next = toggleFollow(before);
    setFollow(next);
    setFollowBusy(true);
    const ok = await setFollowing(params.userId, next.following);
    setFollowBusy(false);
    if (!ok) {
      setFollow(before);
      toast.show(FOLLOW_FAILED, undefined, toastOffset);
    }
  };

  const tryOn = async () => {
    if (!look || !profile || trying) return;
    setTrying(true);
    try {
      const outcome = await tryOnPublicLook(profile.name, look.wornItems);
      if (outcome === "direct_only") {
        toast.show(TRY_ON_DIRECT_ONLY, undefined, toastOffset);
        return;
      }
      // 알림과 「되돌리기」 는 코디 무대가 무대 아래 자리에 띄운다.
      if (router.canDismiss()) router.dismissAll();
      router.navigate("/fitting/coordi");
    } catch {
      toast.show("트윈에 입히지 못했어요. 다시 눌러 주세요", undefined, toastOffset);
    } finally {
      setTrying(false);
    }
  };

  const sendReport = async () => {
    if (!look || reporting) return;
    setReporting(true);
    const outcome = await sendResultReport(look.resultId, draft);
    setReporting(false);
    if (outcome === "failed") {
      toast.show(reportOutcomeMessage(outcome), undefined, toastOffset);
      return;
    }
    setReportOpen(false);
    toast.show(reportOutcomeMessage(outcome), undefined, toastOffset);
  };

  return (
    <View style={styles.screen}>
      <OverlayHeader
        title={profile ? (one ? twinLookHeader(profile.name) : featuredHeader(profile.name)) : undefined}
        onBack={close}
        right={
          profile ? (
            <Pressable
              role="button"
              aria-label="더 보기"
              onPress={() => setMenuOpen(true)}
              style={styles.more}
            >
              <Text style={styles.moreGlyph}>⋯</Text>
            </Pressable>
          ) : null
        }
      />
      {state === "loading" ? (
        <View style={styles.center}>
          <ActivityIndicator aria-label="대표 룩을 불러오는 중" color={COLOR.ink} />
        </View>
      ) : null}
      {state === "closed" || state === "failed" ? (
        <View style={styles.center}>
          <Text style={styles.deadTitle}>
            {state === "closed" ? UNVIEWABLE_PROFILE : "대표 룩을 불러오지 못했어요"}
          </Text>
        </View>
      ) : null}
      {profile && look && follow ? (
        <>
          <ScrollView testID="featured-viewer" contentContainerStyle={styles.body}>
            <View style={styles.author}>
              <Pressable
                role="button"
                aria-label={`${profile.name} 프로필 보기`}
                onPress={() => router.push({ pathname: "/user/[userId]", params: { userId: params.userId } })}
                style={styles.authorMain}
              >
                <InitialAvatar name={profile.name} size={40} />
                <View>
                  <Text style={styles.authorName}>{profile.name}</Text>
                  <Text style={styles.authorCount}>
                    {one ? TWIN_LOOK_SUBTITLE : `대표 룩 ${index + 1} / ${looks.length}`}
                  </Text>
                </View>
              </Pressable>
              <FollowButton
                following={follow.following}
                variant="outline"
                busy={followBusy}
                onPress={() => void pressFollow()}
              />
            </View>
            <PhotoPager
              count={looks.length}
              index={index}
              width={width}
              height={photoHeight}
              onIndex={setIndex}
              label={one ? "트윈 룩 사진" : "대표 룩 사진"}
              pageBadge={!one}
              prevLabel="이전 대표 룩"
              nextLabel="다음 대표 룩"
              renderPage={(page) => {
                const item = looks[page];
                if (!item) return null;
                return (
                  <Pressable
                    role="button"
                    aria-label="입은 옷 보기"
                    onPress={() => worn.open(item.wornItems)}
                    style={styles.fill}
                  >
                    <Image source={{ uri: item.imageUrl }} resizeMode="cover" style={styles.fill} />
                  </Pressable>
                );
              }}
              overlay={
                <>
                  <View style={styles.aiBadge} pointerEvents="none">
                    <Text style={styles.aiLabel}>AI 생성</Text>
                  </View>
                  {looks.length > 1 ? (
                    <View style={styles.dots} pointerEvents="none">
                      {looks.map((item, page) => (
                        <View key={item.resultId} style={[styles.dot, page === index && styles.dotOn]} />
                      ))}
                    </View>
                  ) : null}
                  <Pressable
                    role="button"
                    aria-label={`입은 옷 ${look.wornItems.length}벌 보기`}
                    onPress={() => worn.open(look.wornItems)}
                    style={styles.wornPill}
                  >
                    <Text style={styles.wornLabel}>입은 옷 {look.wornItems.length}</Text>
                  </Pressable>
                </>
              }
            />
            <Text role="heading" aria-level={2} style={styles.title}>
              {title}
            </Text>
            <Text style={styles.hint}>사진을 누르면 입은 옷이 나와요</Text>
            {looks.length > 1 ? (
              <View style={styles.thumbs}>
                {looks.map((item, page) => (
                  <Pressable
                    key={item.resultId}
                    role="button"
                    aria-label={`대표 룩 ${page + 1} 보기`}
                    aria-selected={page === index}
                    onPress={() => setIndex(page)}
                    style={[styles.thumb, page === index && styles.thumbOn]}
                  >
                    <Image source={{ uri: item.imageUrl }} resizeMode="cover" style={styles.fill} />
                    <View style={styles.thumbAiBadge} pointerEvents="none">
                      <Text style={styles.thumbAiLabel}>AI 생성</Text>
                    </View>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </ScrollView>
          <OverlayFooter style={styles.footer}>
            <Pressable
              role="button"
              disabled={trying}
              onPress={() => void tryOn()}
              style={styles.primary}
            >
              <Text style={styles.primaryLabel}>트윈에 입혀 보기</Text>
            </Pressable>
          </OverlayFooter>
        </>
      ) : null}
      <OverlaySheet visible={menuOpen} title="더 보기" onClose={() => setMenuOpen(false)}>
        <Pressable
          role="button"
          onPress={() => {
            setMenuOpen(false);
            setDraft(EMPTY_REPORT_DRAFT);
            setReportOpen(true);
          }}
          style={styles.menuRow}
        >
          <Text style={styles.menuLabel}>이 콘텐츠 신고하기</Text>
        </Pressable>
      </OverlaySheet>
      <ReportSheet
        visible={reportOpen}
        draft={draft}
        busy={reporting}
        onChange={setDraft}
        onSend={() => void sendReport()}
        onClose={() => setReportOpen(false)}
      />
      {worn.sheet}
    </View>
  );
}

/** 넘겨 볼 룩: 한 장 보기면 그 결과 하나(대표 룩, 공개 룩북 룩 순으로 찾음), 아니면 대표 룩 모두 */
function viewLooks(profile: UserProfile, result: string | undefined): PublicLook[] {
  if (!result) return profile.featured;
  const found =
    profile.featured.find((look) => look.resultId === result) ??
    profile.lookbooks.flatMap((book) => book.looks).find((look) => look.resultId === result);
  return found ? [found] : [];
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLOR.canvas },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  deadTitle: { fontSize: 18, fontWeight: "700", color: COLOR.ink, textAlign: "center" },
  more: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  moreGlyph: { fontSize: 22, color: COLOR.ink, fontWeight: "700" },
  body: { paddingBottom: 24 },
  author: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACE.gutter,
    paddingVertical: 10,
  },
  authorMain: { flexDirection: "row", alignItems: "center", gap: 10 },
  authorName: { fontSize: 15, fontWeight: "700", color: COLOR.ink },
  authorCount: { fontSize: 13, color: COLOR.sub },
  fill: { width: "100%", height: "100%", backgroundColor: COLOR.stage },
  aiBadge: {
    position: "absolute",
    top: 12,
    left: 12,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    backgroundColor: "rgba(21,19,20,0.6)",
  },
  aiLabel: { color: "#fff", fontSize: 11, fontWeight: "700" },
  dots: { position: "absolute", top: 18, left: 0, right: 0, flexDirection: "row", justifyContent: "center", gap: 4 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.6)" },
  dotOn: { width: 18, backgroundColor: "#fff" },
  wornPill: {
    position: "absolute",
    left: 12,
    bottom: 12,
    paddingHorizontal: 14,
    height: 36,
    borderRadius: 18,
    justifyContent: "center",
    backgroundColor: "#fff",
  },
  wornLabel: { fontSize: 14, fontWeight: "700", color: COLOR.ink },
  title: { marginTop: 14, paddingHorizontal: SPACE.gutter, fontSize: 18, fontWeight: "700", color: COLOR.ink },
  hint: { marginTop: 4, paddingHorizontal: SPACE.gutter, fontSize: 13, color: COLOR.sub },
  thumbs: { flexDirection: "row", gap: 8, marginTop: 12, paddingHorizontal: SPACE.gutter },
  thumb: {
    width: 52,
    aspectRatio: 3 / 4,
    borderRadius: 8,
    overflow: "hidden",
    borderWidth: 2,
    borderColor: "transparent",
  },
  thumbOn: { borderColor: COLOR.ink },
  thumbAiBadge: {
    position: "absolute",
    top: 3,
    left: 3,
    paddingHorizontal: 3,
    paddingVertical: 1,
    borderRadius: 5,
    backgroundColor: "rgba(21,19,20,0.6)",
  },
  thumbAiLabel: { color: "#fff", fontSize: 8, fontWeight: "700" },
  footer: { backgroundColor: COLOR.canvas },
  primary: { height: 52, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: COLOR.ink },
  primaryLabel: { color: "#fff", fontSize: 16, fontWeight: "700" },
  menuRow: { paddingVertical: 14 },
  menuLabel: { fontSize: 16, fontWeight: "600", color: COLOR.ink },
});
