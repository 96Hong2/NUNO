import {
  CHALLENGE_CLOSED,
  challengeOptInLabel,
  composeNotes,
  NO_SERVER_LOOKS,
  parsePostTags,
  PICK_LOOK_FIRST,
  POST_BODY_MAX,
  POST_BODY_PLACEHOLDER,
  POST_COMPOSE_CLOSED,
  POST_LEAVE_NOTE,
  POST_LEAVE_TITLE,
  POST_TAGS_PLACEHOLDER,
  POST_TOO_MANY,
  POST_UPLOAD_FAILED,
  POST_UPLOADED,
  POST_UPLOADING,
  POST_VISIBILITIES,
  type PostVisibility,
} from "@nuno/feed";
import { LOOKBOOK_LOAD_FAILED } from "@nuno/lookbook";
import { useLocalSearchParams, usePreventRemove, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { joinedChallenge, loadCurrentChallenge, type JoinedChallenge } from "../../src/composition/challenge";
import { createPost, loadComposeSource, type ComposeSource } from "../../src/composition/feed";
import { toastAboveFooter, useAppToast } from "../../src/ui/app-toast";
import { CHERRY } from "../../src/ui/garment-card";
import { ConfirmSheet } from "../../src/ui/generate-sheets";
import { LoadFailed } from "../../src/ui/load-failed";
import { OverlayFooter, OverlayHeader } from "../../src/ui/overlay-screen";
import { Spinner } from "../../src/ui/spinner";
import { Switch } from "../../src/ui/switch";
import { COLOR, SPACE } from "../../src/ui/theme";
import { Text } from "../../src/ui/text";
import { ServerPhoto } from "../../src/ui/server-photo";
import { TextInput } from "../../src/ui/text-input";
import { KEYBOARD_SCROLL } from "../../src/ui/keyboard-scroll";

const GAP = 4;

/** 「올리기」 를 다시 눌러도 같은 요청 ID 를 보낸다. 화면을 새로 열면 새 값이다 */
const newRequestId = () => `post-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

// 게시물 올리기(2차 출시). 「사진 고르기」 에서 룩북에 저장한 완성 룩 한 장을 고르고, 「글 쓰기」 에서 글, 태그,
// 「협찬이에요」, 공개 범위를 정해 「올리기」 를 누른다. 1차 출시 범위, 스위치 꺼짐, 로그인 전에는 열리지 않는다.
// 이번 주 챌린지에 참여한 상태로 열면 공개 범위 아래 「「<제목>」 챌린지에 올리기」 줄이 켜진 채 보인다.
export default function PostComposeScreen() {
  const router = useRouter();
  const toast = useAppToast();
  const insets = useSafeAreaInsets();
  const width = useWindowDimensions().width;
  const params = useLocalSearchParams<{ look?: string }>();
  const [source, setSource] = useState<ComposeSource | null | undefined>(undefined);
  const [step, setStep] = useState<1 | 2>(1);
  const [picked, setPicked] = useState<string | null>(params.look ?? null);
  const [body, setBody] = useState("");
  const [tags, setTags] = useState("");
  const [sponsored, setSponsored] = useState(false);
  const [visibility, setVisibility] = useState<PostVisibility>("public");
  const [sending, setSending] = useState(false);
  // 참여한 챌린지가 이번 주 챌린지와 같을 때만 줄을 보인다
  const [challenge, setChallenge] = useState<JoinedChallenge | null>(null);
  const [challengeOn, setChallengeOn] = useState(true);
  const requestId = useRef(newRequestId());
  const [leaveOpen, setLeaveOpen] = useState(false);
  const pendingLeave = useRef<(() => void) | null>(null);
  const shown = useRef(true);
  const toastOffset = { bottom: toastAboveFooter(insets.bottom) };

  const loadSource = useCallback(
    () => void loadComposeSource().then(setSource, () => setSource(null)),
    [],
  );
  useEffect(() => {
    loadSource();
    void Promise.all([joinedChallenge(), loadCurrentChallenge()]).then(
      ([joined, current]) =>
        setChallenge(joined && current && joined.challengeId === current.challengeId ? joined : null),
      () => setChallenge(null),
    );
  }, [loadSource]);

  // 화면 왼쪽 끝을 밀어도 머리줄 「뒤로」 와 같다. 「글 쓰기」 에서는 앞 단계로 가고, 쓴 글이 있으면 나가기 전에 묻는다.
  const written = body.trim() !== "" || tags.trim() !== "";
  const allowLeave = usePreventRemove(Boolean(source) && (step === 2 || written), ({ repeat }) => {
    if (step === 2) {
      setStep(1);
      return;
    }
    pendingLeave.current = repeat;
    setLeaveOpen(true);
  });
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);

  const close = () => (router.canGoBack() ? router.back() : router.replace("/home"));
  const leave = () => {
    const go = pendingLeave.current ?? close;
    pendingLeave.current = null;
    setLeaveOpen(false);
    allowLeave();
    go();
  };
  const back = () => (step === 2 ? setStep(1) : close());
  const look = source?.looks.find((item) => item.lookId === picked) ?? null;
  const cell = Math.floor((width - SPACE.gutter * 2 - GAP * 2) / 3);

  const next = () => {
    if (!look) {
      toast.show(PICK_LOOK_FIRST, undefined, toastOffset);
      return;
    }
    setStep(2);
  };

  const upload = async () => {
    if (!look || sending) return;
    const parsed = parsePostTags(tags);
    if (!parsed.ok) {
      toast.show(parsed.message, undefined, toastOffset);
      return;
    }
    setSending(true);
    const outcome = await createPost({
      lookId: look.lookId,
      body: body.trim(),
      tags: parsed.tags,
      sponsored,
      visibility,
      clientRequestId: requestId.current,
      challengeId: challenge && challengeOn ? challenge.challengeId : null,
    });
    setSending(false);
    if (outcome === "created") {
      toast.show(POST_UPLOADED);
      // 올리는 동안 이 화면을 나갔으면 보고 있는 화면을 바꾸지 않는다.
      if (!shown.current) return;
      allowLeave();
      if (router.canDismiss()) router.dismissAll();
      router.navigate({ pathname: "/home", params: { feedTop: String(Date.now()) } });
      return;
    }
    if (outcome === "closed") {
      setSource(null);
      return;
    }
    if (outcome === "challenge_closed") {
      setChallenge(null);
      toast.show(CHALLENGE_CLOSED, undefined, toastOffset);
      return;
    }
    toast.show(outcome === "too_many" ? POST_TOO_MANY : POST_UPLOAD_FAILED, undefined, toastOffset);
  };

  const goHome = () => {
    if (router.canDismiss()) router.dismissAll();
    router.navigate("/home");
  };

  if (source === undefined) {
    return (
      <View style={styles.screen}>
        <OverlayHeader title="게시물 올리기" onBack={close} />
        <View style={styles.center}>
          <Spinner aria-label="룩을 불러오는 중" color={COLOR.ink} />
        </View>
      </View>
    );
  }

  if (source === null) {
    return (
      <View style={styles.screen}>
        <OverlayHeader title="게시물 올리기" onBack={close} />
        <View style={styles.center}>
          <Text role="heading" aria-level={2} style={styles.deadTitle}>
            {POST_COMPOSE_CLOSED}
          </Text>
          <Pressable role="button" onPress={goHome} style={styles.secondary}>
            <Text style={styles.secondaryLabel}>홈으로</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const notes = look ? composeNotes({ accountPublic: source.accountPublic, lookPublic: look.resultPublic }) : [];

  return (
    <View style={styles.screen}>
      <OverlayHeader title="게시물 올리기" onBack={back} />
      <View style={styles.dots} aria-label={`${step}단계, 모두 2단계`}>
        {[1, 2].map((dot) => (
          <View key={dot} style={[styles.dot, dot <= step && styles.dotOn]} />
        ))}
      </View>
      {step === 1 ? (
        <ScrollView testID="compose-pick" contentContainerStyle={styles.body}>
          <Text role="heading" aria-level={2} style={styles.stepTitle}>
            사진 고르기
          </Text>
          <Text style={styles.sub}>룩북에 저장한 완성 룩에서 골라요</Text>
          {source.looks.length === 0 && !source.looksRead ? (
            <LoadFailed
              message={LOOKBOOK_LOAD_FAILED}
              onRetry={() => {
                setSource(undefined);
                loadSource();
              }}
            />
          ) : source.looks.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.empty}>{NO_SERVER_LOOKS}</Text>
              <Pressable
                role="button"
                onPress={() => {
                  if (router.canDismiss()) router.dismissAll();
                  router.navigate("/fitting/coordi");
                }}
                style={styles.secondary}
              >
                <Text style={styles.secondaryLabel}>코디하러 가기</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.grid}>
              {source.looks.map((item, index) => {
                const on = item.lookId === picked;
                return (
                  <Pressable
                    key={item.lookId}
                    role="checkbox"
                    aria-checked={on}
                    aria-label={`완성 룩 ${index + 1} 고르기`}
                    onPress={() => setPicked(on ? null : item.lookId)}
                    style={[styles.cell, { width: cell, height: Math.round((cell * 4) / 3) }, on && styles.cellOn]}
                  >
                    <ServerPhoto uri={item.imageUrl} resizeMode="cover" style={styles.fill} />
                    {on ? (
                      <View style={styles.order}>
                        <Text style={styles.orderLabel}>1</Text>
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          )}
        </ScrollView>
      ) : (
        <ScrollView
          testID="compose-write"
          contentContainerStyle={styles.body}
          {...KEYBOARD_SCROLL}
          automaticallyAdjustKeyboardInsets
        >
          <Text role="heading" aria-level={2} style={styles.stepTitle}>
            글 쓰기
          </Text>
          {look ? (
            <ServerPhoto
              testID="compose-thumb"
              uri={look.imageUrl}
              resizeMode="cover"
              style={styles.thumb}
            />
          ) : null}
          <TextInput
            value={body}
            onChangeText={setBody}
            placeholder={POST_BODY_PLACEHOLDER}
            placeholderTextColor={COLOR.muted}
            aria-label="글"
            multiline
            maxLength={POST_BODY_MAX}
            style={[styles.field, styles.bodyField]}
          />
          <TextInput
            value={tags}
            onChangeText={setTags}
            placeholder={POST_TAGS_PLACEHOLDER}
            placeholderTextColor={COLOR.muted}
            aria-label="태그"
            autoCapitalize="none"
            style={styles.field}
          />
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>협찬이에요</Text>
            <Switch
              value={sponsored}
              onValueChange={setSponsored}
              aria-label="협찬이에요"
              trackColor={{ true: COLOR.ink, false: COLOR.neutral }}
              style={styles.switch}
            />
          </View>
          <View role="radiogroup" aria-label="공개 범위" style={styles.chips}>
            {POST_VISIBILITIES.map((chip) => {
              const on = chip.key === visibility;
              return (
                <Pressable
                  key={chip.key}
                  role="radio"
                  aria-checked={on}
                  onPress={() => setVisibility(chip.key)}
                  style={[styles.chip, on && styles.chipOn]}
                >
                  <Text style={[styles.chipLabel, on && styles.chipLabelOn]}>{chip.label}</Text>
                </Pressable>
              );
            })}
          </View>
          {challenge ? (
            <Pressable
              role="checkbox"
              aria-checked={challengeOn}
              onPress={() => setChallengeOn((on) => !on)}
              style={styles.challengeRow}
            >
              <View style={[styles.challengeBox, challengeOn && styles.challengeBoxOn]}>
                {challengeOn ? <View style={styles.challengeTick} /> : null}
              </View>
              <Text style={styles.challengeLabel}>{challengeOptInLabel(challenge.title)}</Text>
            </Pressable>
          ) : null}
          {notes.map((note) => (
            <Text key={note} style={styles.note}>
              {note}
            </Text>
          ))}
        </ScrollView>
      )}
      {step === 1 && source.looks.length === 0 ? null : (
        <OverlayFooter style={styles.footer}>
          <Pressable
            role="button"
            disabled={sending}
            aria-busy={sending}
            onPress={step === 1 ? next : () => void upload()}
            style={[styles.primary, step === 1 && !look && styles.primaryIdle]}
          >
            <Text style={[styles.primaryLabel, step === 1 && !look && styles.primaryIdleLabel]}>
              {step === 1 ? "다음" : sending ? POST_UPLOADING : "올리기"}
            </Text>
            {sending ? <Spinner size="small" color="#fff" /> : null}
          </Pressable>
        </OverlayFooter>
      )}
      <ConfirmSheet
        visible={leaveOpen}
        title={POST_LEAVE_TITLE}
        body={POST_LEAVE_NOTE}
        action="나가기"
        busy={false}
        onConfirm={leave}
        onClose={() => setLeaveOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLOR.canvas },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10, padding: 24 },
  deadTitle: { fontSize: 18, fontWeight: "700", color: COLOR.ink, textAlign: "center" },
  secondary: {
    marginTop: 8,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: COLOR.neutral,
    alignSelf: "center",
  },
  secondaryLabel: { fontSize: 14, fontWeight: "700", color: COLOR.ink },
  dots: { flexDirection: "row", gap: 6, paddingHorizontal: SPACE.gutter, paddingTop: 8 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: COLOR.line },
  dotOn: { backgroundColor: COLOR.ink },
  body: { paddingHorizontal: SPACE.gutter, paddingBottom: 32, gap: 12 },
  stepTitle: { marginTop: 16, fontSize: 24, fontWeight: "800", color: COLOR.ink },
  sub: { fontSize: 14, color: COLOR.sub },
  emptyBox: { paddingVertical: 48, gap: 8 },
  empty: { fontSize: 15, color: COLOR.sub, textAlign: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: GAP },
  cell: { borderRadius: 6, overflow: "hidden", borderWidth: 3, borderColor: "transparent" },
  cellOn: { borderColor: CHERRY },
  fill: { width: "100%", height: "100%", backgroundColor: COLOR.stage },
  order: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: CHERRY,
  },
  orderLabel: { color: "#fff", fontSize: 13, fontWeight: "700" },
  thumb: { width: 72, height: 96, borderRadius: 8, backgroundColor: COLOR.stage },
  field: {
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLOR.line,
    backgroundColor: COLOR.surface,
    fontSize: 15,
    color: COLOR.ink,
  },
  bodyField: { minHeight: 96, textAlignVertical: "top" },
  switchRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44 },
  switchLabel: { fontSize: 15, color: COLOR.ink },
  // 아이폰 스위치는 줄 위쪽에 붙는 것이 기본값이다.
  switch: { alignSelf: "center" },
  chips: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  chip: { paddingHorizontal: 16, height: 38, borderRadius: 19, justifyContent: "center", backgroundColor: COLOR.neutral },
  chipOn: { backgroundColor: COLOR.ink },
  chipLabel: { fontSize: 14, fontWeight: "700", color: COLOR.ink },
  chipLabelOn: { color: "#fff" },
  challengeRow: { flexDirection: "row", alignItems: "center", gap: 10, height: 44 },
  challengeBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: COLOR.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  challengeBoxOn: { backgroundColor: COLOR.ink },
  // 흰 체크: 왼쪽 아래와 오른쪽 위 두 변만 그린 네모를 기울인다
  challengeTick: {
    width: 6,
    height: 11,
    marginTop: -2,
    borderRightWidth: 2,
    borderBottomWidth: 2,
    borderColor: "#fff",
    transform: [{ rotate: "45deg" }],
  },
  challengeLabel: { flexShrink: 1, fontSize: 14, color: COLOR.ink },
  note: { fontSize: 13, lineHeight: 19, color: COLOR.sub },
  footer: { backgroundColor: COLOR.canvas },
  primary: {
    flexDirection: "row",
    gap: 8,
    height: 52,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLOR.ink,
  },
  primaryIdle: { backgroundColor: "#E7E6E3" },
  primaryLabel: { color: "#fff", fontSize: 16, fontWeight: "700" },
  primaryIdleLabel: { color: COLOR.sub },
});
