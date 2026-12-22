import { drawBakedGarment } from "./garment-bake-reader";

/** 그물로 늘린 옷을 그림 한 장으로 굽는다. 아이폰은 Skia 가 설치 파일에 들어 있어 바로 굽는다 */
export const bakeGarment: typeof drawBakedGarment = drawBakedGarment;
