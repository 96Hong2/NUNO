import {
  DEFAULT_TWIN_PARAMS,
  stageHeightScale,
  warpMesh,
  type TwinLandmarks,
  type TwinMesh,
  type TwinParams,
} from "@nuno/twin";

/** 트윈 그림 상자 안에서 사진을 그릴 자리. 단위는 화면 점(pt)이다. */
export interface TwinFrame {
  boxWidth: number;
  boxHeight: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * 트윈 그림 그물의 격자 칸 수. 몸은 어깨 곡선이 각지지 않을 만큼만 나누고, 얼굴 둘레는 눈, 코, 입 변형이
 * 꺾여 보이지 않게 96칸을 더 긋는다. 한 칸이 원본 1.5~2px 이고 꼭짓점은 1만 6천 개 안팎이다.
 * 트윈 위에 겹쳐 그리는 옷 그물도 이 그물로 옮겨야 트윈 그림과 같은 자리에 온다.
 */
export const TWIN_MESH_GRID = { cols: 24, rows: 32, face: 96 } as const;

// 사진 점마다 마지막으로 만든 그물 하나를 둔다. 같은 화면의 트윈 그림, 무대 옷 그물, 무대 그림이 같은 값 객체로
// 부르면 1만 6천 꼭짓점 그물을 한 번만 만들고, 셋이 같은 그물을 쓴다.
const meshCache = new WeakMap<TwinLandmarks, { params: TwinParams; mesh: TwinMesh }>();

/** 막대 값대로 휜 트윈 그물(칸 수 `TWIN_MESH_GRID`) */
export function twinMeshOf(landmarks: TwinLandmarks, params: TwinParams): TwinMesh {
  const hit = meshCache.get(landmarks);
  if (hit?.params === params) return hit.mesh;
  const mesh = warpMesh(landmarks, params, TWIN_MESH_GRID);
  meshCache.set(landmarks, { params, mesh });
  return mesh;
}

// 처음 키(162cm)에 「위아래」 를 108% 까지 늘려도 머리가 상자 위로 잘리지 않게 사진을 상자 높이보다 조금 작게 그린다.
const HEIGHT_SHARE = 0.92;

/**
 * 사진을 상자 가로 가운데, 아래 끝에 맞춰 비율 그대로 넣는다. 늘려 맞추기는 발목을 기준으로 위로 자란다.
 * 처음 키는 키 칸이 생기기 전과 같은 크기이고, 다른 키는 `stageHeightScale` 만큼 발 끝을 기준으로 위아래로 바뀐다.
 * 같은 키면 「트윈」 칸, 체형 편집, 「코디」 무대의 꾸민 트윈이 상자 대비 같은 크기다.
 */
export function twinFrame(
  boxWidth: number,
  boxHeight: number,
  image: { width: number; height: number },
  params: Pick<TwinParams, "heightCm" | "stretchY" | "legLength"> = DEFAULT_TWIN_PARAMS,
): TwinFrame {
  const fit = Math.min(boxWidth / image.width, (boxHeight * HEIGHT_SHARE) / image.height);
  // 키가 커져도 상자 가로를 넘지 않는다.
  const scale = Math.min(fit * stageHeightScale(params.heightCm, params.stretchY, params.legLength), boxWidth / image.width);
  const width = image.width * scale;
  const height = image.height * scale;
  return {
    boxWidth,
    boxHeight,
    left: (boxWidth - width) / 2,
    top: boxHeight - height,
    width,
    height,
  };
}
