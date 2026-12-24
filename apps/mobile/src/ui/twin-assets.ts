import {
  makeupClipPolygon,
  moveMakeupRect,
  PRESET_DEFAULT_HAIR,
  type MakeupRect,
  type PhotoPoint,
  type PresetTwinKey,
  type TwinHair,
  type TwinLandmarks,
  type TwinMakeup,
} from "@nuno/twin";
import type { LegOutline } from "@nuno/wardrobe";
import type { ImageSourcePropType } from "react-native";

// 설치 파일에 넣는 프리셋 트윈 그림과 점. Metro 는 고정 문자열 require 만 번들에 넣는다.
// 키가 하나라도 빠지면 Record 타입이 막는다. 마스크와 점(landmarks)은 T4 겹쳐 입히기가 쓴다.
// 원본은 저장소 루트 assets-source/twins 에 있고, 앱은 그쪽을 require 하지 않는다.

export interface TwinAssets {
  /** 트윈 고르기 카드의 기본 사진 */
  base: ImageSourcePropType;
  /** 홈 무대의 기본 코디 완성 사진(흰 바탕 위에 올리는 투명 WebP). assets-source/tools/home-outfit 도구가 만든다 */
  outfit: ImageSourcePropType;
  mask: ImageSourcePropType;
  landmarks: unknown;
  /** 사진에서 두 다리가 차지하는 자리. 레깅스 같은 옷을 이 폭까지 늘려 그린다 */
  legs: LegOutline;
  /** 얼굴 확대 화면에서 사진 위에 겹쳐 그리는 얼굴 둘레 초해상도 그림. 자른 자리가 목록에 없으면 null 이다 */
  face: TwinFaceDetail | null;
}

export interface TwinFaceDetail {
  image: ImageSourcePropType;
  /** 그림을 자른 사진 자리(점 image 크기 기준 픽셀) */
  rect: { x: number; y: number; width: number; height: number };
}

/** require 는 any 를 낸다. Metro 가 그림마다 주는 자산 번호를 그림 타입으로 받는다. */
const image = (source: unknown) => source as ImageSourcePropType;

/* eslint-disable @typescript-eslint/no-require-imports -- Metro 가 번들에 넣을 그림은 require 로만 가리킨다 */
// 얼굴 확대용 그림을 자른 자리. assets-source/tools/face-detail 도구가 그림과 함께 만든다.
const FACE_DETAIL = require("../../assets/twins/face-detail.json") as {
  items: Record<string, TwinFaceDetail["rect"] | undefined>;
};

// 다리 윤곽. assets-source/tools/leg-outline 도구가 가림판에서 뽑는다. 좌표는 unit 을 곱한 정수로 적혀 있다.
const LEG_OUTLINE = require("../../assets/twins/leg-outline.json") as {
  step: number;
  unit: number;
  items: Record<string, { top: number; rows: [number, number, number, number][] } | undefined>;
};

/** 칸 폴더 이름(예: harin/hair/layered)으로 다리 윤곽을 찾는다. 빠진 칸은 빈 윤곽이라 옷 폭을 그대로 둔다 */
function legOutline(key: string): LegOutline {
  const { step, unit, items } = LEG_OUTLINE;
  const found = items[key];
  return {
    top: found?.top ?? 0,
    step,
    rows: (found?.rows ?? []).map(([a, b, c, d]) => [a / unit, b / unit, c / unit, d / unit]),
  };
}

/** 칸 폴더 이름(예: harin/hair/layered)으로 자른 자리를 찾아 그림과 묶는다 */
function faceDetail(key: string, source: unknown): TwinFaceDetail | null {
  const rect = FACE_DETAIL.items[key];
  return rect ? { image: image(source), rect } : null;
}

export const TWIN_ASSETS: Record<PresetTwinKey, TwinAssets> = {
  yuna: {
    base: image(require("../../assets/twins/yuna/base.jpg")),
    outfit: image(require("../../assets/twins/yuna/outfit.webp")),
    mask: image(require("../../assets/twins/yuna/mask.png")),
    landmarks: require("../../assets/twins/yuna/landmarks.json"),
    legs: legOutline("yuna"),
    face: faceDetail("yuna", require("../../assets/twins/yuna/face.jpg")),
  },
  harin: {
    base: image(require("../../assets/twins/harin/base.jpg")),
    outfit: image(require("../../assets/twins/harin/outfit.webp")),
    mask: image(require("../../assets/twins/harin/mask.png")),
    landmarks: require("../../assets/twins/harin/landmarks.json"),
    legs: legOutline("harin"),
    face: faceDetail("harin", require("../../assets/twins/harin/face.jpg")),
  },
  serin: {
    base: image(require("../../assets/twins/serin/base.jpg")),
    outfit: image(require("../../assets/twins/serin/outfit.webp")),
    mask: image(require("../../assets/twins/serin/mask.png")),
    landmarks: require("../../assets/twins/serin/landmarks.json"),
    legs: legOutline("serin"),
    face: faceDetail("serin", require("../../assets/twins/serin/face.jpg")),
  },
  moa: {
    base: image(require("../../assets/twins/moa/base.jpg")),
    outfit: image(require("../../assets/twins/moa/outfit.webp")),
    mask: image(require("../../assets/twins/moa/mask.png")),
    landmarks: require("../../assets/twins/moa/landmarks.json"),
    legs: legOutline("moa"),
    face: faceDetail("moa", require("../../assets/twins/moa/face.jpg")),
  },
  lulu: {
    base: image(require("../../assets/twins/lulu/base.jpg")),
    outfit: image(require("../../assets/twins/lulu/outfit.webp")),
    mask: image(require("../../assets/twins/lulu/mask.png")),
    landmarks: require("../../assets/twins/lulu/landmarks.json"),
    legs: legOutline("lulu"),
    face: faceDetail("lulu", require("../../assets/twins/lulu/face.jpg")),
  },
  noel: {
    base: image(require("../../assets/twins/noel/base.jpg")),
    outfit: image(require("../../assets/twins/noel/outfit.webp")),
    mask: image(require("../../assets/twins/noel/mask.png")),
    landmarks: require("../../assets/twins/noel/landmarks.json"),
    legs: legOutline("noel"),
    face: faceDetail("noel", require("../../assets/twins/noel/face.jpg")),
  },
};

/**
 * 「헤어」 샘플 칸 그림. 그림이 들어온 칸만 적는다. 빠진 칸은 「트윈 꾸미기」 에 「준비 중」 으로 흐리게 보이고 고를 수 없다.
 * 칸 그림이 들어오면 여기에 한 줄만 더하면 켜진다. 트윈 기본 머리 칸은 적지 않고 TWIN_ASSETS 를 쓴다.
 */
export const TWIN_HAIR_ASSETS: {
  readonly [K in PresetTwinKey]?: Readonly<Partial<Record<TwinHair, TwinAssets>>>;
} = {
  yuna: {
    "side-braid": {
      base: image(require("../../assets/twins/yuna/hair/side-braid/base.jpg")),
      outfit: image(require("../../assets/twins/yuna/hair/side-braid/outfit.webp")),
      mask: image(require("../../assets/twins/yuna/hair/side-braid/mask.png")),
      landmarks: require("../../assets/twins/yuna/hair/side-braid/landmarks.json"),
      legs: legOutline("yuna/hair/side-braid"),
      face: faceDetail(
        "yuna/hair/side-braid",
        require("../../assets/twins/yuna/hair/side-braid/face.jpg"),
      ),
    },
    "wave-bang": {
      base: image(require("../../assets/twins/yuna/hair/wave-bang/base.jpg")),
      outfit: image(require("../../assets/twins/yuna/hair/wave-bang/outfit.webp")),
      mask: image(require("../../assets/twins/yuna/hair/wave-bang/mask.png")),
      landmarks: require("../../assets/twins/yuna/hair/wave-bang/landmarks.json"),
      legs: legOutline("yuna/hair/wave-bang"),
      face: faceDetail(
        "yuna/hair/wave-bang",
        require("../../assets/twins/yuna/hair/wave-bang/face.jpg"),
      ),
    },
    "wine-halfup": {
      base: image(require("../../assets/twins/yuna/hair/wine-halfup/base.jpg")),
      outfit: image(require("../../assets/twins/yuna/hair/wine-halfup/outfit.webp")),
      mask: image(require("../../assets/twins/yuna/hair/wine-halfup/mask.png")),
      landmarks: require("../../assets/twins/yuna/hair/wine-halfup/landmarks.json"),
      legs: legOutline("yuna/hair/wine-halfup"),
      face: faceDetail(
        "yuna/hair/wine-halfup",
        require("../../assets/twins/yuna/hair/wine-halfup/face.jpg"),
      ),
    },
    "hime-bang": {
      base: image(require("../../assets/twins/yuna/hair/hime-bang/base.jpg")),
      outfit: image(require("../../assets/twins/yuna/hair/hime-bang/outfit.webp")),
      mask: image(require("../../assets/twins/yuna/hair/hime-bang/mask.png")),
      landmarks: require("../../assets/twins/yuna/hair/hime-bang/landmarks.json"),
      legs: legOutline("yuna/hair/hime-bang"),
      face: faceDetail(
        "yuna/hair/hime-bang",
        require("../../assets/twins/yuna/hair/hime-bang/face.jpg"),
      ),
    },
    layered: {
      base: image(require("../../assets/twins/yuna/hair/layered/base.jpg")),
      outfit: image(require("../../assets/twins/yuna/hair/layered/outfit.webp")),
      mask: image(require("../../assets/twins/yuna/hair/layered/mask.png")),
      landmarks: require("../../assets/twins/yuna/hair/layered/landmarks.json"),
      legs: legOutline("yuna/hair/layered"),
      face: faceDetail(
        "yuna/hair/layered",
        require("../../assets/twins/yuna/hair/layered/face.jpg"),
      ),
    },
    "ribbon-bun": {
      base: image(require("../../assets/twins/yuna/hair/ribbon-bun/base.jpg")),
      outfit: image(require("../../assets/twins/yuna/hair/ribbon-bun/outfit.webp")),
      mask: image(require("../../assets/twins/yuna/hair/ribbon-bun/mask.png")),
      landmarks: require("../../assets/twins/yuna/hair/ribbon-bun/landmarks.json"),
      legs: legOutline("yuna/hair/ribbon-bun"),
      face: faceDetail(
        "yuna/hair/ribbon-bun",
        require("../../assets/twins/yuna/hair/ribbon-bun/face.jpg"),
      ),
    },
    "messy-bun": {
      base: image(require("../../assets/twins/yuna/hair/messy-bun/base.jpg")),
      outfit: image(require("../../assets/twins/yuna/hair/messy-bun/outfit.webp")),
      mask: image(require("../../assets/twins/yuna/hair/messy-bun/mask.png")),
      landmarks: require("../../assets/twins/yuna/hair/messy-bun/landmarks.json"),
      legs: legOutline("yuna/hair/messy-bun"),
      face: faceDetail(
        "yuna/hair/messy-bun",
        require("../../assets/twins/yuna/hair/messy-bun/face.jpg"),
      ),
    },
  },
  harin: {
    "side-braid": {
      base: image(require("../../assets/twins/harin/hair/side-braid/base.jpg")),
      outfit: image(require("../../assets/twins/harin/hair/side-braid/outfit.webp")),
      mask: image(require("../../assets/twins/harin/hair/side-braid/mask.png")),
      landmarks: require("../../assets/twins/harin/hair/side-braid/landmarks.json"),
      legs: legOutline("harin/hair/side-braid"),
      face: faceDetail(
        "harin/hair/side-braid",
        require("../../assets/twins/harin/hair/side-braid/face.jpg"),
      ),
    },
    "wave-bang": {
      base: image(require("../../assets/twins/harin/hair/wave-bang/base.jpg")),
      outfit: image(require("../../assets/twins/harin/hair/wave-bang/outfit.webp")),
      mask: image(require("../../assets/twins/harin/hair/wave-bang/mask.png")),
      landmarks: require("../../assets/twins/harin/hair/wave-bang/landmarks.json"),
      legs: legOutline("harin/hair/wave-bang"),
      face: faceDetail(
        "harin/hair/wave-bang",
        require("../../assets/twins/harin/hair/wave-bang/face.jpg"),
      ),
    },
    "wine-halfup": {
      base: image(require("../../assets/twins/harin/hair/wine-halfup/base.jpg")),
      outfit: image(require("../../assets/twins/harin/hair/wine-halfup/outfit.webp")),
      mask: image(require("../../assets/twins/harin/hair/wine-halfup/mask.png")),
      landmarks: require("../../assets/twins/harin/hair/wine-halfup/landmarks.json"),
      legs: legOutline("harin/hair/wine-halfup"),
      face: faceDetail(
        "harin/hair/wine-halfup",
        require("../../assets/twins/harin/hair/wine-halfup/face.jpg"),
      ),
    },
    "long-seethrough": {
      base: image(require("../../assets/twins/harin/hair/long-seethrough/base.jpg")),
      outfit: image(require("../../assets/twins/harin/hair/long-seethrough/outfit.webp")),
      mask: image(require("../../assets/twins/harin/hair/long-seethrough/mask.png")),
      landmarks: require("../../assets/twins/harin/hair/long-seethrough/landmarks.json"),
      legs: legOutline("harin/hair/long-seethrough"),
      face: faceDetail(
        "harin/hair/long-seethrough",
        require("../../assets/twins/harin/hair/long-seethrough/face.jpg"),
      ),
    },
    "hime-bang": {
      base: image(require("../../assets/twins/harin/hair/hime-bang/base.jpg")),
      outfit: image(require("../../assets/twins/harin/hair/hime-bang/outfit.webp")),
      mask: image(require("../../assets/twins/harin/hair/hime-bang/mask.png")),
      landmarks: require("../../assets/twins/harin/hair/hime-bang/landmarks.json"),
      legs: legOutline("harin/hair/hime-bang"),
      face: faceDetail(
        "harin/hair/hime-bang",
        require("../../assets/twins/harin/hair/hime-bang/face.jpg"),
      ),
    },
    layered: {
      base: image(require("../../assets/twins/harin/hair/layered/base.jpg")),
      outfit: image(require("../../assets/twins/harin/hair/layered/outfit.webp")),
      mask: image(require("../../assets/twins/harin/hair/layered/mask.png")),
      landmarks: require("../../assets/twins/harin/hair/layered/landmarks.json"),
      legs: legOutline("harin/hair/layered"),
      face: faceDetail(
        "harin/hair/layered",
        require("../../assets/twins/harin/hair/layered/face.jpg"),
      ),
    },
    "messy-bun": {
      base: image(require("../../assets/twins/harin/hair/messy-bun/base.jpg")),
      outfit: image(require("../../assets/twins/harin/hair/messy-bun/outfit.webp")),
      mask: image(require("../../assets/twins/harin/hair/messy-bun/mask.png")),
      landmarks: require("../../assets/twins/harin/hair/messy-bun/landmarks.json"),
      legs: legOutline("harin/hair/messy-bun"),
      face: faceDetail(
        "harin/hair/messy-bun",
        require("../../assets/twins/harin/hair/messy-bun/face.jpg"),
      ),
    },
  },
  serin: {
    "side-braid": {
      base: image(require("../../assets/twins/serin/hair/side-braid/base.jpg")),
      outfit: image(require("../../assets/twins/serin/hair/side-braid/outfit.webp")),
      mask: image(require("../../assets/twins/serin/hair/side-braid/mask.png")),
      landmarks: require("../../assets/twins/serin/hair/side-braid/landmarks.json"),
      legs: legOutline("serin/hair/side-braid"),
      face: faceDetail(
        "serin/hair/side-braid",
        require("../../assets/twins/serin/hair/side-braid/face.jpg"),
      ),
    },
    "wave-bang": {
      base: image(require("../../assets/twins/serin/hair/wave-bang/base.jpg")),
      outfit: image(require("../../assets/twins/serin/hair/wave-bang/outfit.webp")),
      mask: image(require("../../assets/twins/serin/hair/wave-bang/mask.png")),
      landmarks: require("../../assets/twins/serin/hair/wave-bang/landmarks.json"),
      legs: legOutline("serin/hair/wave-bang"),
      face: faceDetail(
        "serin/hair/wave-bang",
        require("../../assets/twins/serin/hair/wave-bang/face.jpg"),
      ),
    },
    "wine-halfup": {
      base: image(require("../../assets/twins/serin/hair/wine-halfup/base.jpg")),
      outfit: image(require("../../assets/twins/serin/hair/wine-halfup/outfit.webp")),
      mask: image(require("../../assets/twins/serin/hair/wine-halfup/mask.png")),
      landmarks: require("../../assets/twins/serin/hair/wine-halfup/landmarks.json"),
      legs: legOutline("serin/hair/wine-halfup"),
      face: faceDetail(
        "serin/hair/wine-halfup",
        require("../../assets/twins/serin/hair/wine-halfup/face.jpg"),
      ),
    },
    "long-seethrough": {
      base: image(require("../../assets/twins/serin/hair/long-seethrough/base.jpg")),
      outfit: image(require("../../assets/twins/serin/hair/long-seethrough/outfit.webp")),
      mask: image(require("../../assets/twins/serin/hair/long-seethrough/mask.png")),
      landmarks: require("../../assets/twins/serin/hair/long-seethrough/landmarks.json"),
      legs: legOutline("serin/hair/long-seethrough"),
      face: faceDetail(
        "serin/hair/long-seethrough",
        require("../../assets/twins/serin/hair/long-seethrough/face.jpg"),
      ),
    },
    layered: {
      base: image(require("../../assets/twins/serin/hair/layered/base.jpg")),
      outfit: image(require("../../assets/twins/serin/hair/layered/outfit.webp")),
      mask: image(require("../../assets/twins/serin/hair/layered/mask.png")),
      landmarks: require("../../assets/twins/serin/hair/layered/landmarks.json"),
      legs: legOutline("serin/hair/layered"),
      face: faceDetail(
        "serin/hair/layered",
        require("../../assets/twins/serin/hair/layered/face.jpg"),
      ),
    },
    "ribbon-bun": {
      base: image(require("../../assets/twins/serin/hair/ribbon-bun/base.jpg")),
      outfit: image(require("../../assets/twins/serin/hair/ribbon-bun/outfit.webp")),
      mask: image(require("../../assets/twins/serin/hair/ribbon-bun/mask.png")),
      landmarks: require("../../assets/twins/serin/hair/ribbon-bun/landmarks.json"),
      legs: legOutline("serin/hair/ribbon-bun"),
      face: faceDetail(
        "serin/hair/ribbon-bun",
        require("../../assets/twins/serin/hair/ribbon-bun/face.jpg"),
      ),
    },
    "messy-bun": {
      base: image(require("../../assets/twins/serin/hair/messy-bun/base.jpg")),
      outfit: image(require("../../assets/twins/serin/hair/messy-bun/outfit.webp")),
      mask: image(require("../../assets/twins/serin/hair/messy-bun/mask.png")),
      landmarks: require("../../assets/twins/serin/hair/messy-bun/landmarks.json"),
      legs: legOutline("serin/hair/messy-bun"),
      face: faceDetail(
        "serin/hair/messy-bun",
        require("../../assets/twins/serin/hair/messy-bun/face.jpg"),
      ),
    },
  },
  moa: {
    "side-braid": {
      base: image(require("../../assets/twins/moa/hair/side-braid/base.jpg")),
      outfit: image(require("../../assets/twins/moa/hair/side-braid/outfit.webp")),
      mask: image(require("../../assets/twins/moa/hair/side-braid/mask.png")),
      landmarks: require("../../assets/twins/moa/hair/side-braid/landmarks.json"),
      legs: legOutline("moa/hair/side-braid"),
      face: faceDetail(
        "moa/hair/side-braid",
        require("../../assets/twins/moa/hair/side-braid/face.jpg"),
      ),
    },
    "wave-bang": {
      base: image(require("../../assets/twins/moa/hair/wave-bang/base.jpg")),
      outfit: image(require("../../assets/twins/moa/hair/wave-bang/outfit.webp")),
      mask: image(require("../../assets/twins/moa/hair/wave-bang/mask.png")),
      landmarks: require("../../assets/twins/moa/hair/wave-bang/landmarks.json"),
      legs: legOutline("moa/hair/wave-bang"),
      face: faceDetail(
        "moa/hair/wave-bang",
        require("../../assets/twins/moa/hair/wave-bang/face.jpg"),
      ),
    },
    "wine-halfup": {
      base: image(require("../../assets/twins/moa/hair/wine-halfup/base.jpg")),
      outfit: image(require("../../assets/twins/moa/hair/wine-halfup/outfit.webp")),
      mask: image(require("../../assets/twins/moa/hair/wine-halfup/mask.png")),
      landmarks: require("../../assets/twins/moa/hair/wine-halfup/landmarks.json"),
      legs: legOutline("moa/hair/wine-halfup"),
      face: faceDetail(
        "moa/hair/wine-halfup",
        require("../../assets/twins/moa/hair/wine-halfup/face.jpg"),
      ),
    },
    "hime-bang": {
      base: image(require("../../assets/twins/moa/hair/hime-bang/base.jpg")),
      outfit: image(require("../../assets/twins/moa/hair/hime-bang/outfit.webp")),
      mask: image(require("../../assets/twins/moa/hair/hime-bang/mask.png")),
      landmarks: require("../../assets/twins/moa/hair/hime-bang/landmarks.json"),
      legs: legOutline("moa/hair/hime-bang"),
      face: faceDetail(
        "moa/hair/hime-bang",
        require("../../assets/twins/moa/hair/hime-bang/face.jpg"),
      ),
    },
    layered: {
      base: image(require("../../assets/twins/moa/hair/layered/base.jpg")),
      outfit: image(require("../../assets/twins/moa/hair/layered/outfit.webp")),
      mask: image(require("../../assets/twins/moa/hair/layered/mask.png")),
      landmarks: require("../../assets/twins/moa/hair/layered/landmarks.json"),
      legs: legOutline("moa/hair/layered"),
      face: faceDetail("moa/hair/layered", require("../../assets/twins/moa/hair/layered/face.jpg")),
    },
    "ribbon-bun": {
      base: image(require("../../assets/twins/moa/hair/ribbon-bun/base.jpg")),
      outfit: image(require("../../assets/twins/moa/hair/ribbon-bun/outfit.webp")),
      mask: image(require("../../assets/twins/moa/hair/ribbon-bun/mask.png")),
      landmarks: require("../../assets/twins/moa/hair/ribbon-bun/landmarks.json"),
      legs: legOutline("moa/hair/ribbon-bun"),
      face: faceDetail(
        "moa/hair/ribbon-bun",
        require("../../assets/twins/moa/hair/ribbon-bun/face.jpg"),
      ),
    },
    "messy-bun": {
      base: image(require("../../assets/twins/moa/hair/messy-bun/base.jpg")),
      outfit: image(require("../../assets/twins/moa/hair/messy-bun/outfit.webp")),
      mask: image(require("../../assets/twins/moa/hair/messy-bun/mask.png")),
      landmarks: require("../../assets/twins/moa/hair/messy-bun/landmarks.json"),
      legs: legOutline("moa/hair/messy-bun"),
      face: faceDetail(
        "moa/hair/messy-bun",
        require("../../assets/twins/moa/hair/messy-bun/face.jpg"),
      ),
    },
  },
  lulu: {
    "wave-bang": {
      base: image(require("../../assets/twins/lulu/hair/wave-bang/base.jpg")),
      outfit: image(require("../../assets/twins/lulu/hair/wave-bang/outfit.webp")),
      mask: image(require("../../assets/twins/lulu/hair/wave-bang/mask.png")),
      landmarks: require("../../assets/twins/lulu/hair/wave-bang/landmarks.json"),
      legs: legOutline("lulu/hair/wave-bang"),
      face: faceDetail(
        "lulu/hair/wave-bang",
        require("../../assets/twins/lulu/hair/wave-bang/face.jpg"),
      ),
    },
    "wine-halfup": {
      base: image(require("../../assets/twins/lulu/hair/wine-halfup/base.jpg")),
      outfit: image(require("../../assets/twins/lulu/hair/wine-halfup/outfit.webp")),
      mask: image(require("../../assets/twins/lulu/hair/wine-halfup/mask.png")),
      landmarks: require("../../assets/twins/lulu/hair/wine-halfup/landmarks.json"),
      legs: legOutline("lulu/hair/wine-halfup"),
      face: faceDetail(
        "lulu/hair/wine-halfup",
        require("../../assets/twins/lulu/hair/wine-halfup/face.jpg"),
      ),
    },
    "long-seethrough": {
      base: image(require("../../assets/twins/lulu/hair/long-seethrough/base.jpg")),
      outfit: image(require("../../assets/twins/lulu/hair/long-seethrough/outfit.webp")),
      mask: image(require("../../assets/twins/lulu/hair/long-seethrough/mask.png")),
      landmarks: require("../../assets/twins/lulu/hair/long-seethrough/landmarks.json"),
      legs: legOutline("lulu/hair/long-seethrough"),
      face: faceDetail(
        "lulu/hair/long-seethrough",
        require("../../assets/twins/lulu/hair/long-seethrough/face.jpg"),
      ),
    },
    "hime-bang": {
      base: image(require("../../assets/twins/lulu/hair/hime-bang/base.jpg")),
      outfit: image(require("../../assets/twins/lulu/hair/hime-bang/outfit.webp")),
      mask: image(require("../../assets/twins/lulu/hair/hime-bang/mask.png")),
      landmarks: require("../../assets/twins/lulu/hair/hime-bang/landmarks.json"),
      legs: legOutline("lulu/hair/hime-bang"),
      face: faceDetail(
        "lulu/hair/hime-bang",
        require("../../assets/twins/lulu/hair/hime-bang/face.jpg"),
      ),
    },
    layered: {
      base: image(require("../../assets/twins/lulu/hair/layered/base.jpg")),
      outfit: image(require("../../assets/twins/lulu/hair/layered/outfit.webp")),
      mask: image(require("../../assets/twins/lulu/hair/layered/mask.png")),
      landmarks: require("../../assets/twins/lulu/hair/layered/landmarks.json"),
      legs: legOutline("lulu/hair/layered"),
      face: faceDetail(
        "lulu/hair/layered",
        require("../../assets/twins/lulu/hair/layered/face.jpg"),
      ),
    },
    "ribbon-bun": {
      base: image(require("../../assets/twins/lulu/hair/ribbon-bun/base.jpg")),
      outfit: image(require("../../assets/twins/lulu/hair/ribbon-bun/outfit.webp")),
      mask: image(require("../../assets/twins/lulu/hair/ribbon-bun/mask.png")),
      landmarks: require("../../assets/twins/lulu/hair/ribbon-bun/landmarks.json"),
      legs: legOutline("lulu/hair/ribbon-bun"),
      face: faceDetail(
        "lulu/hair/ribbon-bun",
        require("../../assets/twins/lulu/hair/ribbon-bun/face.jpg"),
      ),
    },
    "messy-bun": {
      base: image(require("../../assets/twins/lulu/hair/messy-bun/base.jpg")),
      outfit: image(require("../../assets/twins/lulu/hair/messy-bun/outfit.webp")),
      mask: image(require("../../assets/twins/lulu/hair/messy-bun/mask.png")),
      landmarks: require("../../assets/twins/lulu/hair/messy-bun/landmarks.json"),
      legs: legOutline("lulu/hair/messy-bun"),
      face: faceDetail(
        "lulu/hair/messy-bun",
        require("../../assets/twins/lulu/hair/messy-bun/face.jpg"),
      ),
    },
  },
  noel: {
    "side-braid": {
      base: image(require("../../assets/twins/noel/hair/side-braid/base.jpg")),
      outfit: image(require("../../assets/twins/noel/hair/side-braid/outfit.webp")),
      mask: image(require("../../assets/twins/noel/hair/side-braid/mask.png")),
      landmarks: require("../../assets/twins/noel/hair/side-braid/landmarks.json"),
      legs: legOutline("noel/hair/side-braid"),
      face: faceDetail(
        "noel/hair/side-braid",
        require("../../assets/twins/noel/hair/side-braid/face.jpg"),
      ),
    },
    "wave-bang": {
      base: image(require("../../assets/twins/noel/hair/wave-bang/base.jpg")),
      outfit: image(require("../../assets/twins/noel/hair/wave-bang/outfit.webp")),
      mask: image(require("../../assets/twins/noel/hair/wave-bang/mask.png")),
      landmarks: require("../../assets/twins/noel/hair/wave-bang/landmarks.json"),
      legs: legOutline("noel/hair/wave-bang"),
      face: faceDetail(
        "noel/hair/wave-bang",
        require("../../assets/twins/noel/hair/wave-bang/face.jpg"),
      ),
    },
    "long-seethrough": {
      base: image(require("../../assets/twins/noel/hair/long-seethrough/base.jpg")),
      outfit: image(require("../../assets/twins/noel/hair/long-seethrough/outfit.webp")),
      mask: image(require("../../assets/twins/noel/hair/long-seethrough/mask.png")),
      landmarks: require("../../assets/twins/noel/hair/long-seethrough/landmarks.json"),
      legs: legOutline("noel/hair/long-seethrough"),
      face: faceDetail(
        "noel/hair/long-seethrough",
        require("../../assets/twins/noel/hair/long-seethrough/face.jpg"),
      ),
    },
    "hime-bang": {
      base: image(require("../../assets/twins/noel/hair/hime-bang/base.jpg")),
      outfit: image(require("../../assets/twins/noel/hair/hime-bang/outfit.webp")),
      mask: image(require("../../assets/twins/noel/hair/hime-bang/mask.png")),
      landmarks: require("../../assets/twins/noel/hair/hime-bang/landmarks.json"),
      legs: legOutline("noel/hair/hime-bang"),
      face: faceDetail(
        "noel/hair/hime-bang",
        require("../../assets/twins/noel/hair/hime-bang/face.jpg"),
      ),
    },
    layered: {
      base: image(require("../../assets/twins/noel/hair/layered/base.jpg")),
      outfit: image(require("../../assets/twins/noel/hair/layered/outfit.webp")),
      mask: image(require("../../assets/twins/noel/hair/layered/mask.png")),
      landmarks: require("../../assets/twins/noel/hair/layered/landmarks.json"),
      legs: legOutline("noel/hair/layered"),
      face: faceDetail(
        "noel/hair/layered",
        require("../../assets/twins/noel/hair/layered/face.jpg"),
      ),
    },
    "ribbon-bun": {
      base: image(require("../../assets/twins/noel/hair/ribbon-bun/base.jpg")),
      outfit: image(require("../../assets/twins/noel/hair/ribbon-bun/outfit.webp")),
      mask: image(require("../../assets/twins/noel/hair/ribbon-bun/mask.png")),
      landmarks: require("../../assets/twins/noel/hair/ribbon-bun/landmarks.json"),
      legs: legOutline("noel/hair/ribbon-bun"),
      face: faceDetail(
        "noel/hair/ribbon-bun",
        require("../../assets/twins/noel/hair/ribbon-bun/face.jpg"),
      ),
    },
    "messy-bun": {
      base: image(require("../../assets/twins/noel/hair/messy-bun/base.jpg")),
      outfit: image(require("../../assets/twins/noel/hair/messy-bun/outfit.webp")),
      mask: image(require("../../assets/twins/noel/hair/messy-bun/mask.png")),
      landmarks: require("../../assets/twins/noel/hair/messy-bun/landmarks.json"),
      legs: legOutline("noel/hair/messy-bun"),
      face: faceDetail(
        "noel/hair/messy-bun",
        require("../../assets/twins/noel/hair/messy-bun/face.jpg"),
      ),
    },
  },
};

interface MakeupSheet {
  /** makeup.json. 덧그림을 놓을 사각(기본 사진 대비 0~1) */
  rects: unknown;
  images: Record<TwinMakeup, ImageSourcePropType>;
}

/** 「메이크업」 샘플 덧그림. 헤어 칸을 바꿔도 얼굴은 같아 트윈마다 한 벌을 쓴다 */
const TWIN_MAKEUP_ASSETS: Record<PresetTwinKey, MakeupSheet> = {
  yuna: {
    rects: require("../../assets/twins/yuna/makeup/makeup.json"),
    images: {
      natural: image(require("../../assets/twins/yuna/makeup/natural.png")),
      "pink-blush": image(require("../../assets/twins/yuna/makeup/pink-blush.png")),
      "glossy-rose": image(require("../../assets/twins/yuna/makeup/glossy-rose.png")),
      "wine-mood": image(require("../../assets/twins/yuna/makeup/wine-mood.png")),
      "purple-point": image(require("../../assets/twins/yuna/makeup/purple-point.png")),
    },
  },
  harin: {
    rects: require("../../assets/twins/harin/makeup/makeup.json"),
    images: {
      natural: image(require("../../assets/twins/harin/makeup/natural.png")),
      "pink-blush": image(require("../../assets/twins/harin/makeup/pink-blush.png")),
      "glossy-rose": image(require("../../assets/twins/harin/makeup/glossy-rose.png")),
      "wine-mood": image(require("../../assets/twins/harin/makeup/wine-mood.png")),
      "purple-point": image(require("../../assets/twins/harin/makeup/purple-point.png")),
    },
  },
  serin: {
    rects: require("../../assets/twins/serin/makeup/makeup.json"),
    images: {
      natural: image(require("../../assets/twins/serin/makeup/natural.png")),
      "pink-blush": image(require("../../assets/twins/serin/makeup/pink-blush.png")),
      "glossy-rose": image(require("../../assets/twins/serin/makeup/glossy-rose.png")),
      "wine-mood": image(require("../../assets/twins/serin/makeup/wine-mood.png")),
      "purple-point": image(require("../../assets/twins/serin/makeup/purple-point.png")),
    },
  },
  moa: {
    rects: require("../../assets/twins/moa/makeup/makeup.json"),
    images: {
      natural: image(require("../../assets/twins/moa/makeup/natural.png")),
      "pink-blush": image(require("../../assets/twins/moa/makeup/pink-blush.png")),
      "glossy-rose": image(require("../../assets/twins/moa/makeup/glossy-rose.png")),
      "wine-mood": image(require("../../assets/twins/moa/makeup/wine-mood.png")),
      "purple-point": image(require("../../assets/twins/moa/makeup/purple-point.png")),
    },
  },
  lulu: {
    rects: require("../../assets/twins/lulu/makeup/makeup.json"),
    images: {
      natural: image(require("../../assets/twins/lulu/makeup/natural.png")),
      "pink-blush": image(require("../../assets/twins/lulu/makeup/pink-blush.png")),
      "glossy-rose": image(require("../../assets/twins/lulu/makeup/glossy-rose.png")),
      "wine-mood": image(require("../../assets/twins/lulu/makeup/wine-mood.png")),
      "purple-point": image(require("../../assets/twins/lulu/makeup/purple-point.png")),
    },
  },
  noel: {
    rects: require("../../assets/twins/noel/makeup/makeup.json"),
    images: {
      natural: image(require("../../assets/twins/noel/makeup/natural.png")),
      "pink-blush": image(require("../../assets/twins/noel/makeup/pink-blush.png")),
      "glossy-rose": image(require("../../assets/twins/noel/makeup/glossy-rose.png")),
      "wine-mood": image(require("../../assets/twins/noel/makeup/wine-mood.png")),
      "purple-point": image(require("../../assets/twins/noel/makeup/purple-point.png")),
    },
  },
};
/* eslint-enable @typescript-eslint/no-require-imports */

/** 그 헤어 칸의 그림이 있는지. 트윈 기본 머리는 늘 있다 */
export function hasTwinHair(twinKey: PresetTwinKey, hair: TwinHair): boolean {
  return hair === PRESET_DEFAULT_HAIR[twinKey] || TWIN_HAIR_ASSETS[twinKey]?.[hair] !== undefined;
}

/** 고른 헤어로 그릴 그림과 점. 고르지 않았거나 칸 그림이 없으면 트윈 기본 그림이다 */
export function twinAssetsFor(twinKey: PresetTwinKey, hair?: TwinHair): TwinAssets {
  return (hair && TWIN_HAIR_ASSETS[twinKey]?.[hair]) || TWIN_ASSETS[twinKey];
}

/** 덧그림을 자를 눈썹 줄을 내리는 폭(사진 픽셀). 그림이 가장자리를 흐리는 폭의 두 배다 */
const MAKEUP_BROW_MARGIN = 8;

export interface TwinMakeupLayer {
  image: ImageSourcePropType;
  /** 고른 헤어 칸 사진의 얼굴 자리로 옮긴 사각(사진 대비 0~1) */
  rect: MakeupRect;
  /** 덧그림을 그려도 되는 얼굴 안쪽 다각형(사진 픽셀) */
  clip: PhotoPoint[];
  /** 덧그림 사각과 다각형이 기준으로 삼은 사진 크기 */
  photo: { width: number; height: number };
}

/**
 * 고른 메이크업의 덧그림, 사각, 얼굴 안쪽 다각형. 고르지 않았으면 null 이다.
 * 덧그림은 트윈 기본 사진에 맞춰 만들었으므로 헤어 칸 사진의 얼굴 점으로 사각을 옮긴다.
 */
export function twinMakeupLayer(
  twinKey: PresetTwinKey,
  makeup?: TwinMakeup,
  hair?: TwinHair,
): TwinMakeupLayer | null {
  if (!makeup) return null;
  const sheet = TWIN_MAKEUP_ASSETS[twinKey];
  const json = sheet.rects as {
    image: { width: number; height: number };
    items: { key: string; rect: MakeupRect }[];
  };
  const base = json.items.find((item) => item.key === makeup)?.rect;
  if (!base) return null;
  const from = TWIN_ASSETS[twinKey].landmarks as TwinLandmarks;
  const to = twinAssetsFor(twinKey, hair).landmarks as TwinLandmarks;
  return {
    image: sheet.images[makeup],
    rect: from === to ? base : moveMakeupRect(base, from, to, json.image),
    clip: makeupClipPolygon(to, json.image, MAKEUP_BROW_MARGIN),
    photo: json.image,
  };
}
