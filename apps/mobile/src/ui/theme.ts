import type { TextStyle } from "react-native";

// 화면 디자인 값. 개선 시안 v3 의 공통 규칙(frame.css)을 그대로 옮겼다.
// 이 값을 쓰는 화면부터 옮겨 가고, 아직 옮기지 않은 화면은 자기 상수를 쓴다.

export const COLOR = {
  /** 이대로 입히기, 선택 표시 */
  brand: "#B82043",
  /** 제목, 주요 버튼 */
  ink: "#171517",
  /** 기본 배경 */
  canvas: "#FAF9F7",
  /** 시트, 카드 */
  surface: "#FFFFFF",
  /** 보조 버튼, 칩, 옷 카드 배경 */
  neutral: "#F1EFED",
  /** 트윈 무대. 룩 사진 배경과 같은 분홍 */
  stage: "#CDB9BA",
  /** 보조 글자 */
  sub: "#5F5C58",
  /** 부가 정보 */
  muted: "#8A8682",
  /** 구분선 */
  line: "#E5E2DF",
  danger: "#C4314B",
} as const;

/** 4 배수 간격. gutter 는 화면 좌우 여백이다 */
export const SPACE = {
  s4: 4,
  s8: 8,
  s12: 12,
  s16: 16,
  s24: 24,
  s32: 32,
  gutter: 16,
} as const;

type TextStep = Pick<TextStyle, "fontSize" | "lineHeight" | "fontWeight">;

/** 글자 단계 */
export const TEXT = {
  /** 화면 제목: 홈, 마이 */
  screen: { fontSize: 22, lineHeight: 30, fontWeight: "700" },
  /** 상세 머리 줄 제목 */
  header: { fontSize: 17, lineHeight: 24, fontWeight: "600" },
  /** 섹션 제목 */
  section: { fontSize: 17, lineHeight: 24, fontWeight: "700" },
  /** 본문, 메뉴 */
  body: { fontSize: 15, lineHeight: 22, fontWeight: "400" },
  /** 버튼 */
  button: { fontSize: 16, lineHeight: 22, fontWeight: "600" },
  /** 옷 이름 */
  item: { fontSize: 13, lineHeight: 18, fontWeight: "500" },
  /** 날짜, 분류, AI 표시 */
  caption: { fontSize: 12, lineHeight: 16, fontWeight: "400" },
  /** 하단 탭 */
  tab: { fontSize: 11, lineHeight: 14, fontWeight: "500" },
} as const satisfies Record<string, TextStep>;

/** 높이 */
export const SIZE = {
  /** 주요 버튼 */
  button: 50,
  /** 보조 버튼 */
  button2: 48,
  chip: 36,
  /** 목록 행 */
  row: 56,
  /** 머리 줄 본체(안전 영역 제외) */
  header: 44,
  /** 피팅룸 칸 줄 */
  cells: 44,
  /** 하단 탭(안전 영역 제외) */
  tabbar: 56,
  /** 누르는 영역 최소 */
  hit: 44,
} as const;

/** 모서리 */
export const RADIUS = {
  button: 12,
  image: 10,
  card: 14,
  sheet: 24,
} as const;
