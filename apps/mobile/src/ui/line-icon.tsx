import { StyleSheet, View, type ColorValue } from "react-native";

// 24 칸 선 아이콘(선 굵기 1.75). 그림 라이브러리 없이 View 테두리로 그려 글자 기호가 접근 이름에 섞이지 않는다.
const SIZE = 24;
const STROKE = 1.75;

interface LineIconProps {
  color: ColorValue;
  testID?: string;
}

/** 하단 탭 「홈」 의 집 */
export function HomeIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={styles.box} aria-hidden>
      <View style={[styles.roof, { borderColor: color }]} />
      <View style={[styles.house, { borderColor: color }]} />
    </View>
  );
}

/** 하단 탭 「마이」 의 사람 */
export function PersonIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={styles.box} aria-hidden>
      <View style={[styles.head, { borderColor: color }]} />
      <View style={[styles.shoulders, { borderColor: color }]} />
    </View>
  );
}

/** 시트 머리와 트윈 고르기의 닫기 X */
export function CloseIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={styles.box} aria-hidden>
      <View style={[styles.bar, styles.barDown, { backgroundColor: color }]} />
      <View style={[styles.bar, styles.barUp, { backgroundColor: color }]} />
    </View>
  );
}

/** 온보딩 2~4단계의 앞 단계로 가기 「‹」 */
export function BackIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={styles.box} aria-hidden>
      <View style={[styles.chevron, { borderColor: color }]} />
    </View>
  );
}

/** 홈 머리 줄 오른쪽 알림 종 */
export function BellIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={styles.box} aria-hidden>
      <View style={[styles.bellDome, { borderColor: color }]} />
      <View style={[styles.bar, styles.bellRim, { backgroundColor: color }]} />
      <View style={[styles.bellClapper, { borderColor: color }]} />
    </View>
  );
}

/** 옷장 머리 줄과 「검색」 입력칸의 돋보기: 동그라미와 오른쪽 아래 손잡이 */
export function SearchIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={styles.box} aria-hidden>
      <View style={[styles.lens, { borderColor: color }]} />
      <View style={[styles.lensHandle, { backgroundColor: color }]} />
    </View>
  );
}

/** 하단 탭 「탐색」 의 나침반: 동그라미 안 기운 마름모 */
export function CompassIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={styles.box} aria-hidden>
      <View style={[styles.compassRing, { borderColor: color }]} />
      <View style={[styles.compassNeedle, { borderColor: color }]} />
    </View>
  );
}

/** 탐색 검색 「최근 검색」 줄의 시계 */
export function ClockIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={styles.box} aria-hidden>
      <View style={[styles.clockRing, { borderColor: color }]} />
      <View style={[styles.clockHour, { backgroundColor: color }]} />
      <View style={[styles.clockMinute, { backgroundColor: color }]} />
    </View>
  );
}

/** 탐색 「코디」 의 「격자 보기」(네 칸)와 「크게 보기」(두 칸) */
export function GridViewIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={[styles.box, styles.viewIcon]} aria-hidden>
      {[0, 1, 2, 3].map((cell) => (
        <View key={cell} style={[styles.viewCell, { backgroundColor: color }]} />
      ))}
    </View>
  );
}
export function BigViewIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={[styles.box, styles.viewIcon]} aria-hidden>
      {[0, 1].map((cell) => (
        <View key={cell} style={[styles.viewColumn, { backgroundColor: color }]} />
      ))}
    </View>
  );
}

/** 「담은 옷」 알약 안 10 칸 가격표. 선 굵기 1.25 */
export function TagIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={styles.tagBox} aria-hidden>
      <View style={[styles.tagBody, { borderColor: color }]} />
      <View style={[styles.tagHole, { backgroundColor: color }]} />
    </View>
  );
}

/** 「트윈」 칸 「얼굴형」 의 달걀꼴 얼굴 */
export function FaceShapeIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={styles.box} aria-hidden>
      <View style={[styles.faceOval, { borderColor: color }]} />
    </View>
  );
}

/** 「트윈」 칸 「눈」 의 눈 */
export function EyeIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={styles.box} aria-hidden>
      <View style={[styles.eyeLid, { borderColor: color }]} />
      <View style={[styles.eyePupil, { backgroundColor: color }]} />
    </View>
  );
}

/** 「트윈」 칸 「체형」 의 몸통 */
export function BodyIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={styles.box} aria-hidden>
      <View style={[styles.bodyHead, { borderColor: color }]} />
      <View style={[styles.bodyTorso, { borderColor: color }]} />
    </View>
  );
}

/** 「처음과 비교」 의 반쯤 채운 네모: 왼쪽 반은 처음, 오른쪽 반은 지금 */
export function CompareIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={styles.box} aria-hidden>
      <View style={[styles.compareFrame, { borderColor: color }]}>
        <View style={[styles.compareHalf, { backgroundColor: color }]} />
      </View>
    </View>
  );
}

/** 「트윈 꾸미기」 무대 「확대」 의 더하기 */
export function ZoomInIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={styles.box} aria-hidden>
      <View style={[styles.zoomBar, { backgroundColor: color }]} />
      <View style={[styles.zoomBar, styles.zoomBarUp, { backgroundColor: color }]} />
    </View>
  );
}

/** 「트윈 꾸미기」 무대 「축소」 의 빼기 */
export function ZoomOutIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={styles.box} aria-hidden>
      <View style={[styles.zoomBar, { backgroundColor: color }]} />
    </View>
  );
}

/** 「트윈 꾸미기」 머리 줄 「되돌리기」 의 왼쪽으로 꺾인 화살표 */
export function UndoIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={styles.box} aria-hidden>
      <View style={[styles.undoArc, { borderColor: color }]} />
      <View style={[styles.undoHead, { borderColor: color }]} />
    </View>
  );
}

/** 옷 상세 위 줄 오른쪽 공유: 위가 열린 상자와 위로 향한 화살표 */
export function ShareIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={styles.box} aria-hidden>
      <View style={[styles.shareTray, { borderColor: color }]} />
      <View style={[styles.shareStem, { backgroundColor: color }]} />
      <View style={[styles.shareHead, { borderColor: color }]} />
    </View>
  );
}

/** 마이 머리 줄 오른쪽 「설정」 톱니: 바깥 고리, 가운데 구멍, 고리 둘레 톱니 여덟 */
export function SettingsIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={styles.box} aria-hidden>
      {GEAR_TEETH.map((angle) => (
        <View
          key={angle}
          style={[
            styles.gearTooth,
            {
              backgroundColor: color,
              transform: [{ rotate: `${angle}deg` }, { translateY: -8.5 }],
            },
          ]}
        />
      ))}
      <View style={[styles.gearRing, { borderColor: color }]} />
      <View style={[styles.gearHole, { borderColor: color }]} />
    </View>
  );
}

/** 마이 메뉴 「내 게시물」 의 사진 격자: 선으로 그린 네 칸 */
export function PostsIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={[styles.box, styles.postsIcon]} aria-hidden>
      {[0, 1, 2, 3].map((cell) => (
        <View key={cell} style={[styles.postCell, { borderColor: color }]} />
      ))}
    </View>
  );
}

/** 마이 메뉴 「내 룩북」 의 책: 세운 표지와 아래 책장 띠 */
export function BookIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={styles.box} aria-hidden>
      <View style={[styles.bookCover, { borderColor: color }]} />
      <View style={[styles.bar, styles.bookPage, { backgroundColor: color }]} />
    </View>
  );
}

/** 마이 메뉴 「내 공유 링크」 의 사슬: 비스듬히 엇걸린 고리 둘 */
export function LinkIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={styles.box} aria-hidden>
      <View style={[styles.linkLoop, styles.linkLoopA, { borderColor: color }]} />
      <View style={[styles.linkLoop, styles.linkLoopB, { borderColor: color }]} />
    </View>
  );
}

/** 트윈 마켓 머리 줄 오른쪽 장바구니(쇼핑백) */
export function CartIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={styles.box} aria-hidden>
      <View style={[styles.bagHandle, { borderColor: color }]} />
      <View style={[styles.bagBody, { borderColor: color }]} />
    </View>
  );
}

/** 2차 출시 홈 무대 「마켓」 의 가방: 좁은 손잡이와 아래가 둥근 몸통 */
export function BagIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={styles.box} aria-hidden>
      <View style={[styles.toteHandle, { borderColor: color }]} />
      <View style={[styles.toteBody, { borderColor: color }]} />
    </View>
  );
}

const GEAR_TEETH = [0, 45, 90, 135, 180, 225, 270, 315];

/** 게시물 상세 댓글 수 앞의 말풍선: 둥근 테두리와 왼쪽 아래 꼬리 */
export function CommentIcon({ color, testID }: LineIconProps) {
  return (
    <View testID={testID} style={styles.box} aria-hidden>
      <View style={[styles.bubble, { borderColor: color }]} />
      <View style={[styles.bar, styles.bubbleTail, { backgroundColor: color }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: {
    position: "absolute",
    left: 3,
    top: 3,
    width: 18,
    height: 16,
    borderRadius: 8,
    borderWidth: STROKE,
  },
  bubbleTail: { left: 3, top: 19, width: 6, transform: [{ rotate: "-45deg" }] },
  compareFrame: {
    margin: 3,
    width: 18,
    height: 18,
    borderWidth: STROKE,
    borderRadius: 4,
    overflow: "hidden",
  },
  compareHalf: { width: "50%", height: "100%" },
  box: { width: SIZE, height: SIZE },
  bagHandle: {
    position: "absolute",
    left: 8,
    top: 3,
    width: 8,
    height: 8,
    borderWidth: STROKE,
    borderBottomWidth: 0,
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
  },
  toteHandle: {
    position: "absolute",
    left: 9,
    top: 3,
    width: 6,
    height: 6,
    borderWidth: STROKE,
    borderBottomWidth: 0,
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
  },
  toteBody: {
    position: "absolute",
    left: 5,
    top: 8,
    width: 14,
    height: 13,
    borderWidth: STROKE,
    borderTopLeftRadius: 1.5,
    borderTopRightRadius: 1.5,
    borderBottomLeftRadius: 4,
    borderBottomRightRadius: 4,
  },
  bagBody: {
    position: "absolute",
    left: 4,
    top: 8,
    width: 16,
    height: 13,
    borderWidth: STROKE,
    borderRadius: 2.5,
  },
  zoomBar: {
    position: "absolute",
    left: 5,
    top: (SIZE - STROKE) / 2,
    width: SIZE - 10,
    height: STROKE,
    borderRadius: STROKE / 2,
  },
  zoomBarUp: { transform: [{ rotate: "90deg" }] },
  gearTooth: {
    position: "absolute",
    left: 10.25,
    top: 10.5,
    width: 3.5,
    height: 3,
    borderRadius: 0.75,
  },
  gearRing: {
    position: "absolute",
    left: 4.5,
    top: 4.5,
    width: 15,
    height: 15,
    borderRadius: 7.5,
    borderWidth: STROKE,
  },
  gearHole: {
    position: "absolute",
    left: 9,
    top: 9,
    width: 6,
    height: 6,
    borderRadius: 3,
    borderWidth: STROKE,
  },
  bookCover: {
    position: "absolute",
    left: 5,
    top: 3,
    width: 14,
    height: 18,
    borderWidth: STROKE,
    borderRadius: 2,
  },
  bookPage: { left: 5, top: 16, width: 14 },
  linkLoop: {
    position: "absolute",
    width: 12,
    height: 7,
    borderRadius: 3.5,
    borderWidth: STROKE,
    transform: [{ rotate: "-45deg" }],
  },
  linkLoopA: { left: 3, top: 11 },
  linkLoopB: { left: 9, top: 6 },
  shareTray: {
    position: "absolute",
    left: 4,
    top: 10,
    width: 16,
    height: 11,
    borderWidth: STROKE,
    borderTopWidth: 0,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  shareStem: { position: "absolute", left: 11.125, top: 3, width: STROKE, height: 12 },
  shareHead: {
    position: "absolute",
    left: 8,
    top: 3.5,
    width: 8,
    height: 8,
    borderTopWidth: STROKE,
    borderLeftWidth: STROKE,
    transform: [{ rotate: "45deg" }],
  },
  faceOval: {
    position: "absolute",
    left: 6,
    top: 3,
    width: 12,
    height: 18,
    borderWidth: STROKE,
    borderTopLeftRadius: 6,
    borderTopRightRadius: 6,
    borderBottomLeftRadius: 7,
    borderBottomRightRadius: 7,
  },
  eyeLid: {
    position: "absolute",
    left: 3,
    top: 7,
    width: 18,
    height: 10,
    borderWidth: STROKE,
    borderRadius: 9,
  },
  eyePupil: { position: "absolute", left: 10, top: 10, width: 4, height: 4, borderRadius: 2 },
  bodyHead: {
    position: "absolute",
    left: 9,
    top: 2,
    width: 6,
    height: 6,
    borderRadius: 3,
    borderWidth: STROKE,
  },
  bodyTorso: {
    position: "absolute",
    left: 6,
    top: 9.5,
    width: 12,
    height: 12.5,
    borderWidth: STROKE,
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  undoArc: {
    position: "absolute",
    left: 6,
    top: 7,
    width: 13,
    height: 11,
    borderWidth: STROKE,
    borderLeftWidth: 0,
    borderTopRightRadius: 6,
    borderBottomRightRadius: 6,
  },
  undoHead: {
    position: "absolute",
    left: 4,
    top: 4.5,
    width: 6,
    height: 6,
    borderLeftWidth: STROKE,
    borderBottomWidth: STROKE,
    transform: [{ rotate: "45deg" }],
  },
  bellDome: {
    position: "absolute",
    left: 6,
    top: 4,
    width: 12,
    height: 13,
    borderWidth: STROKE,
    borderBottomWidth: 0,
    borderTopLeftRadius: 6,
    borderTopRightRadius: 6,
  },
  bellRim: { left: 4, top: 16.25, width: 16 },
  bellClapper: {
    position: "absolute",
    left: 9.5,
    top: 18,
    width: 5,
    height: 3,
    borderWidth: STROKE,
    borderTopWidth: 0,
    borderBottomLeftRadius: 2.5,
    borderBottomRightRadius: 2.5,
  },
  lens: {
    position: "absolute",
    left: 3.5,
    top: 3.5,
    width: 13,
    height: 13,
    borderRadius: 6.5,
    borderWidth: STROKE,
  },
  lensHandle: {
    position: "absolute",
    left: 13.5,
    top: 16.5,
    width: 7,
    height: STROKE,
    borderRadius: STROKE / 2,
    transform: [{ rotate: "45deg" }],
  },
  tagBox: { width: 10, height: 10 },
  tagBody: {
    position: "absolute",
    left: 1.5,
    top: 1.5,
    width: 7,
    height: 7,
    borderWidth: 1.25,
    borderRadius: 1.5,
    transform: [{ rotate: "45deg" }],
  },
  tagHole: {
    position: "absolute",
    left: 4.25,
    top: 2.75,
    width: 1.5,
    height: 1.5,
    borderRadius: 0.75,
  },
  roof: {
    position: "absolute",
    left: 6,
    top: 5.5,
    width: 12,
    height: 12,
    borderTopWidth: STROKE,
    borderLeftWidth: STROKE,
    borderTopLeftRadius: 1.5,
    transform: [{ rotate: "45deg" }],
  },
  house: {
    position: "absolute",
    left: 5,
    top: 10.5,
    width: 14,
    height: 10.5,
    borderWidth: STROKE,
    borderTopWidth: 0,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  head: {
    position: "absolute",
    left: 7.5,
    top: 3,
    width: 9,
    height: 9,
    borderRadius: 4.5,
    borderWidth: STROKE,
  },
  shoulders: {
    position: "absolute",
    left: 4,
    top: 14,
    width: 16,
    height: 8,
    borderWidth: STROKE,
    borderBottomWidth: 0,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
  },
  bar: {
    position: "absolute",
    left: 4,
    top: (SIZE - STROKE) / 2,
    width: 16,
    height: STROKE,
    borderRadius: STROKE / 2,
  },
  barDown: { transform: [{ rotate: "45deg" }] },
  barUp: { transform: [{ rotate: "-45deg" }] },
  chevron: {
    position: "absolute",
    left: 9,
    top: 7,
    width: 10,
    height: 10,
    borderLeftWidth: STROKE,
    borderBottomWidth: STROKE,
    transform: [{ rotate: "45deg" }],
  },
  compassRing: {
    position: "absolute",
    left: 2.5,
    top: 2.5,
    width: 19,
    height: 19,
    borderRadius: 9.5,
    borderWidth: STROKE,
  },
  compassNeedle: {
    position: "absolute",
    left: 8.5,
    top: 6,
    width: 7,
    height: 12,
    borderWidth: STROKE,
    borderRadius: 1,
    transform: [{ rotate: "45deg" }, { scaleX: 0.8 }],
  },
  clockRing: {
    position: "absolute",
    left: 3,
    top: 3,
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: STROKE,
  },
  clockHour: { position: "absolute", left: 11.1, top: 7, width: STROKE, height: 6, borderRadius: 1 },
  clockMinute: { position: "absolute", left: 11.5, top: 11.6, width: 4.5, height: STROKE, borderRadius: 1 },
  postsIcon: { flexDirection: "row", flexWrap: "wrap", padding: 3, gap: 2 },
  postCell: { width: 8, height: 8, borderWidth: STROKE, borderRadius: 2 },
  viewIcon: { flexDirection: "row", flexWrap: "wrap", alignContent: "center", justifyContent: "center", gap: 2, padding: 4 },
  viewCell: { width: 7, height: 7, borderRadius: 1 },
  viewColumn: { width: 6.5, height: 15, borderRadius: 1 },
});

/** 하트 모양 한 겹. 둥근 위 모서리 막대 둘을 ±45도로 기울여 겹친다 */
function HeartShape({ size, color }: { size: number; color: ColorValue }) {
  const lobe = { width: size / 2, height: size * 0.8, borderTopLeftRadius: size / 2, borderTopRightRadius: size / 2 };
  return (
    <View style={{ width: size, height: size * 0.9 }}>
      <View
        style={[
          heartStyles.lobe,
          lobe,
          { left: size / 2, backgroundColor: color, transform: [{ rotate: "-45deg" }], transformOrigin: "0% 100%" },
        ]}
      />
      <View
        style={[
          heartStyles.lobe,
          lobe,
          { left: 0, backgroundColor: color, transform: [{ rotate: "45deg" }], transformOrigin: "100% 100%" },
        ]}
      />
    </View>
  );
}

/**
 * 찜과 좋아요의 하트. filled 면 채운 하트, 아니면 선 하트다.
 * 선 하트는 바탕색(hole) 하트를 안쪽에 겹쳐 그린다. 바탕이 흰색이 아니면 hole 을 그 색으로 준다.
 */
export function HeartIcon({
  color,
  testID,
  filled = false,
  size = SIZE,
  hole = "#fff",
}: LineIconProps & { filled?: boolean; size?: number; hole?: ColorValue }) {
  const shape = size * 0.84;
  const inner = shape - STROKE * 2.4;
  return (
    <View testID={testID} style={[heartStyles.box, { width: size, height: size }]} aria-hidden>
      <View style={{ marginTop: size * 0.06 }}>
        <HeartShape size={shape} color={color} />
      </View>
      {filled ? null : (
        <View style={[heartStyles.hole, { top: size * 0.06 + STROKE * 1.1 }]}>
          <HeartShape size={inner} color={hole} />
        </View>
      )}
    </View>
  );
}

const heartStyles = StyleSheet.create({
  box: { alignItems: "center" },
  lobe: { position: "absolute", top: 0 },
  hole: { position: "absolute", alignItems: "center", left: 0, right: 0 },
});

/**
 * 게시물 저장 북마크: 위가 막히고 아래가 V 자로 파인 띠(24 칸 기준 가로 6~18, 세로 3~21, 홈 꼭짓점 17).
 * filled 면 채운 띠, 아니면 선 띠다. 선 띠는 안쪽을 바탕색(hole)으로 덮어 그린다.
 */
export function BookmarkIcon({
  color,
  testID,
  filled = false,
  size = SIZE,
  hole = "#fff",
}: LineIconProps & { filled?: boolean; size?: number; hole?: ColorValue }) {
  const k = size / SIZE;
  const width = 12 * k;
  const height = 18 * k;
  const notch = 4 * k;
  const half = width / 2;
  // 선 굵기만큼 위로 올린 V. 아래가 띠 밖으로 넓어지므로 띠 틀이 잘라 낸다.
  const lift = STROKE * 1.25;
  const bandHalf = (half * (notch + lift)) / notch;
  const triangle = (halfWidth: number, depth: number, fill: ColorValue) => ({
    position: "absolute" as const,
    left: half - halfWidth,
    top: height - depth,
    width: 0,
    height: 0,
    borderLeftWidth: halfWidth,
    borderRightWidth: halfWidth,
    borderBottomWidth: depth,
    borderLeftColor: "transparent",
    borderRightColor: "transparent",
    borderBottomColor: fill,
  });
  return (
    <View testID={testID} style={{ width: size, height: size }} aria-hidden>
      <View
        style={{
          position: "absolute",
          left: 6 * k,
          top: 3 * k,
          width,
          height,
          overflow: "hidden",
          backgroundColor: color,
        }}
      >
        {filled ? null : (
          <>
            <View
              style={{ position: "absolute", left: STROKE, right: STROKE, top: STROKE, bottom: 0, backgroundColor: hole }}
            />
            <View style={triangle(bandHalf, notch + lift, color)} />
          </>
        )}
        <View style={triangle(half, notch, hole)} />
      </View>
    </View>
  );
}
