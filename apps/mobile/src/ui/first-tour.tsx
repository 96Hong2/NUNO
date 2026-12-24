import { useEffect, useState, type RefObject } from "react";
import {
  Image,
  Modal,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type ImageSourcePropType,
  type ViewInstance,
} from "react-native";
import { useToastOverSheet } from "./app-toast";
import { Text } from "./text";

const INK = "#151314";
const SUB = "#5F5C56";
const DIM = "rgba(21,19,20,0.4)";

/** 「코디」 단추 원 48 을 밝히는 구멍 지름과, 구멍을 감싼 정사각형의 네 모서리까지 닿는 테두리 굵기 */
const HOLE = 56;
const RING = 12;
/** 상자 좌우 여백, 2 / 3 과 3 / 3 카드 상자의 위 자리(작은 화면은 아래에서 320 위) */
const SIDE = 16;
const CARD_TOP = 345;

type Page = "lead" | "coordi" | "card" | "add";

/** 「」」 와 뒤 조사 사이에 넣어 그 사이에서 줄이 바뀌지 않게 한다(WORD JOINER) */
const WJ = "\u2060";

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface FirstTourProps {
  visible: boolean;
  /** 온보딩에서 룩을 저장했으면 맨 앞에 「첫 코디를 룩북에 저장했어요」 장을 더한다 */
  lead: boolean;
  /** 1 / 3 에서 밝힐 홈 무대 「코디」 단추 */
  anchorRef: RefObject<ViewInstance | null>;
  /** 2 / 3 카드의 완성 룩 사진(무대 트윈의 기본 코디) */
  photo: ImageSourcePropType | undefined;
  /** 3 / 3 「내 옷 추가」. 둘러보기를 끝내고 「옷을 어떻게 추가할까요?」 시트를 연다 */
  onAddGarment: () => void;
  /** 「건너뛰기」, 「시작하기」 로 끝낼 때 */
  onDone: () => void;
}

/**
 * 처음 둘러보기 석 장. 한 장에 기능 하나를 알린다.
 * 1 / 3 은 홈 무대 「코디」 단추만 밝히고 아래 말풍선으로 알린다(밝힌 자리를 눌러도 넘어간다).
 * 2 / 3 은 완성 룩 사진 카드로 「이대로 입히기」 를, 3 / 3 은 「내 옷 추가」 와 「시작하기」 를 알린다.
 * 마지막 장에는 「건너뛰기」 가 없다.
 */
export function FirstTour({
  visible,
  lead,
  anchorRef,
  photo,
  onAddGarment,
  onDone,
}: FirstTourProps) {
  const { width, height } = useWindowDimensions();
  const pages: Page[] = lead ? ["lead", "coordi", "card", "add"] : ["coordi", "card", "add"];
  const [index, setIndex] = useState(0);
  const [anchor, setAnchor] = useState<Rect | null>(null);
  const page = pages[index] ?? "add";
  const next = () => (index < pages.length - 1 ? setIndex(index + 1) : onDone());
  const tips: Page[] = pages.filter((item) => item !== "lead");
  const tipCount = (target: Page) => `${tips.indexOf(target) + 1} / ${tips.length}`;
  const boxWidth = width - SIDE * 2;
  useToastOverSheet(visible);

  // 다시 열 때(설정 「사용법 다시 보기」) 지난번에 보던 장이 아니라 첫 장부터 보인다.
  // 그리기 전에 되돌려야 지난번 장이 한 번 그려졌다가 바뀌지 않는다.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setIndex(0);
  }

  useEffect(() => {
    if (!visible || page !== "coordi") return;
    // 홈 무대가 자리를 잡은 뒤 잰다. 화면 크기가 바뀌면 다시 잰다.
    const timer = setTimeout(() => {
      anchorRef.current?.measureInWindow((x, y, w, h) => {
        if (w > 0) setAnchor({ x, y, width: w, height: h });
      });
    }, 50);
    return () => clearTimeout(timer);
  }, [visible, page, width, height, anchorRef]);

  const skip = (
    <Pressable role="button" onPress={onDone} style={styles.skip}>
      <Text style={styles.skipLabel}>건너뛰기</Text>
    </Pressable>
  );

  let body = null;
  if (page === "lead") {
    body = (
      <View style={[styles.fill, styles.dim, styles.middle]}>
        <View style={[styles.box, styles.static, { width: boxWidth }]}>
          <View style={styles.countRow}>
            <Text style={styles.count} />
            {skip}
          </View>
          <Text role="heading" aria-level={3} style={styles.title}>
            첫 코디를 룩북에 저장했어요
          </Text>
          <Text style={styles.body}>자주 쓰는 기능만 짧게 안내해 드릴게요</Text>
          <View style={styles.actions}>
            <Pressable role="button" onPress={next} style={styles.next}>
              <Text style={styles.nextLabel}>둘러보기</Text>
            </Pressable>
          </View>
        </View>
      </View>
    );
  } else if (page === "coordi") {
    if (anchor) {
      // 밝힌 원의 가운데는 단추 원 48 의 가운데다. 말풍선은 단추(원과 이름) 아래 14 에 둔다.
      // 어두운 층은 정사각형 둘레 네 조각과 모서리를 덮는 둥근 테두리다. 화면보다 큰 테두리 하나는 아이폰이 그리지 못한다.
      // 조각끼리 맞닿은 자리에 줄이 비치지 않게 정수 자리에 둔다.
      const cx = Math.round(anchor.x + anchor.width / 2);
      const cy = Math.round(anchor.y + 24);
      const left = cx - HOLE / 2;
      const top = cy - HOLE / 2;
      const arrow = Math.max(12, Math.min(boxWidth - 28, cx - SIDE - 8));
      body = (
        <View style={styles.fill}>
          <View style={[styles.shade, { left: 0, right: 0, top: 0, height: top }]} />
          <View style={[styles.shade, { left: 0, right: 0, top: top + HOLE, bottom: 0 }]} />
          <View style={[styles.shade, { left: 0, width: left, top, height: HOLE }]} />
          <View style={[styles.shade, { left: left + HOLE, right: 0, top, height: HOLE }]} />
          <View style={[styles.corners, { left, top }]}>
            <View style={styles.ring} />
          </View>
          <Pressable
            role="button"
            aria-label="코디"
            onPress={next}
            style={[styles.hole, { left, top }]}
          />
          <View
            style={[
              styles.box,
              { top: anchor.y + anchor.height + 14, left: SIDE, width: boxWidth },
            ]}
          >
            <View style={[styles.arrow, { left: arrow }]} />
            <View style={styles.countRow}>
              <Text style={styles.count}>{tipCount("coordi")}</Text>
              {skip}
            </View>
            <Text
              style={styles.body}
            >{`「코디」${WJ}를 누르면 옷을 골라 트윈에 입힐 수 있어요`}</Text>
            <Text style={styles.bodyNext}>겹쳐 입혀 보기는 언제나 무료예요</Text>
            <View style={styles.actions}>
              <Pressable role="button" onPress={next} style={styles.next}>
                <Text style={styles.nextLabel}>다음</Text>
              </Pressable>
            </View>
          </View>
        </View>
      );
    }
  } else if (page === "card") {
    body = (
      <View style={[styles.fill, styles.dim]}>
        <View
          style={[
            styles.box,
            { top: Math.min(CARD_TOP, height - 320), left: SIDE, width: boxWidth },
          ]}
        >
          <View style={styles.cardRow}>
            <View style={styles.mini}>
              {photo ? (
                <Image
                  role="img"
                  aria-label="완성 룩 사진 예시"
                  source={photo}
                  resizeMode="cover"
                  style={styles.miniImage}
                />
              ) : null}
            </View>
            <View style={styles.cardText}>
              <View style={styles.countRow}>
                <Text style={styles.count}>{tipCount("card")}</Text>
                {skip}
              </View>
              {/* 글 칸 폭(390 화면에서 206)에 맞춰 뜻 단위로 세 줄을 끊는다. 「이대로 입히기」로 는 한 줄에 둔다. */}
              <Text style={styles.body}>
                {`마음에 드는 코디는\n「이대로\u00A0입히기」${WJ}로\nAI 완성 룩을 만들 수 있어요`}
              </Text>
            </View>
          </View>
          <View style={styles.actions}>
            <Pressable role="button" onPress={next} style={styles.next}>
              <Text style={styles.nextLabel}>다음</Text>
            </Pressable>
          </View>
        </View>
      </View>
    );
  } else {
    body = (
      <View style={[styles.fill, styles.dim]}>
        <View
          style={[
            styles.box,
            { top: Math.min(CARD_TOP, height - 320), left: SIDE, width: boxWidth },
          ]}
        >
          <View style={styles.cardRow}>
            {/* 옷장 격자 카드 모양의 「+」 그림 */}
            <View style={[styles.mini, styles.addMini]} aria-hidden>
              <View style={styles.plusBar} />
              <View style={[styles.plusBar, styles.plusBarUp]} />
            </View>
            <View style={styles.cardText}>
              <View style={styles.countRow}>
                <Text style={styles.count}>{tipCount("add")}</Text>
              </View>
              {/* 「입혀 볼 수 있어요」 가 동사 한가운데서 끊기지 않게 줄 바꿀 자리를 정해 둔다 */}
              <Text style={styles.body}>{"내 옷 사진을 추가하면\n트윈에 입혀 볼 수 있어요"}</Text>
            </View>
          </View>
          <Pressable role="button" onPress={onAddGarment} style={styles.primary}>
            <Text style={styles.nextLabel}>내 옷 추가</Text>
          </Pressable>
          <Pressable role="button" onPress={onDone} style={styles.secondary}>
            <Text style={styles.secondaryLabel}>시작하기</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDone}>
      <View role="dialog" aria-label="처음 둘러보기" style={styles.fill}>
        {/* 2 / 3 의 완성 룩 사진을 앞 장에서 미리 불러 둔다. 웹은 사진을 처음 그릴 때 받아 와,
            미리 받지 않으면 2 / 3 이 열린 뒤 한동안 빈 회색 상자로 보인다. */}
        {photo && page !== "card" ? (
          <Image aria-hidden source={photo} style={styles.preload} />
        ) : null}
        {body}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFill, overflow: "hidden" },
  dim: { backgroundColor: DIM },
  middle: { justifyContent: "center", paddingHorizontal: SIDE },
  shade: { position: "absolute", backgroundColor: DIM, pointerEvents: "none" },
  corners: {
    position: "absolute",
    width: HOLE,
    height: HOLE,
    overflow: "hidden",
    pointerEvents: "none",
  },
  ring: {
    position: "absolute",
    left: -RING,
    top: -RING,
    width: HOLE + RING * 2,
    height: HOLE + RING * 2,
    borderRadius: HOLE / 2 + RING,
    borderWidth: RING,
    borderColor: DIM,
  },
  hole: { position: "absolute", width: HOLE, height: HOLE, borderRadius: HOLE / 2 },
  box: { position: "absolute", padding: 16, borderRadius: 12, backgroundColor: "#fff" },
  static: { position: "relative" },
  arrow: {
    position: "absolute",
    top: -8,
    width: 16,
    height: 16,
    borderRadius: 2,
    backgroundColor: "#fff",
    transform: [{ rotate: "45deg" }],
  },
  countRow: {
    height: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  count: { fontSize: 12, fontWeight: "600", color: SUB, fontVariant: ["tabular-nums"] },
  skip: {
    height: 44,
    marginVertical: -12,
    marginRight: -4,
    paddingHorizontal: 4,
    justifyContent: "center",
  },
  skipLabel: { fontSize: 14, fontWeight: "500", color: SUB },
  title: { marginTop: 8, fontSize: 16, lineHeight: 24, fontWeight: "700", color: INK },
  body: { marginTop: 8, fontSize: 15, lineHeight: 22, color: INK },
  bodyNext: { fontSize: 15, lineHeight: 22, color: INK },
  actions: { flexDirection: "row", justifyContent: "flex-end", marginTop: 16 },
  next: {
    height: 44,
    paddingHorizontal: 20,
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: INK,
  },
  nextLabel: { fontSize: 15, fontWeight: "600", color: "#fff" },
  cardRow: { flexDirection: "row", gap: 16 },
  mini: {
    width: 104,
    height: 139,
    borderRadius: 8,
    overflow: "hidden",
    backgroundColor: "#EFEDEA",
  },
  miniImage: { width: "100%", height: "100%" },
  preload: { position: "absolute", width: 1, height: 1, opacity: 0 },
  addMini: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: "#C9C6C0",
    backgroundColor: "#F6F5F3",
  },
  plusBar: { position: "absolute", width: 28, height: 2, borderRadius: 1, backgroundColor: SUB },
  plusBarUp: { transform: [{ rotate: "90deg" }] },
  cardText: { flex: 1, minWidth: 0 },
  primary: {
    height: 48,
    marginTop: 20,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: INK,
  },
  secondary: { height: 44, marginTop: 4, alignItems: "center", justifyContent: "center" },
  secondaryLabel: { fontSize: 15, fontWeight: "600", color: INK },
});
