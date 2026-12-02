import { requireNativeModule } from "expo";

/** 얼굴 네모. 세운 그림 기준 비율 좌표이고 원점은 왼쪽 위다. */
export interface VisionRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface VisionPrepared {
  /** `outDir/original.png`. 방향대로 세우고 긴 변 1024 로 줄여 메타데이터 없이 다시 쓴 원본 */
  originalUri: string;
  /** 배경을 지웠으면 `outDir/cutout.png`, 못 지웠으면 originalUri 와 같다 */
  cutoutUri: string;
  cutoutSource: "vision" | "none";
  /** 모든 얼굴을 감싸는 네모 하나. 얼굴이 없으면 null */
  face: VisionRect | null;
  width: number;
  height: number;
}

interface GarmentVisionModule {
  /**
   * 고른 사진을 outDir 에 PNG 로 다시 쓰고 누끼와 얼굴을 만든다.
   * sourceUri 가 이미 `outDir/original.png` 면 원본은 그대로 두고 누끼만 다시 만든다.
   */
  prepare(sourceUri: string, outDirUri: string): Promise<VisionPrepared>;
}

export default requireNativeModule<GarmentVisionModule>("GarmentVision");
