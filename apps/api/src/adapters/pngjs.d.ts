// pngjs 는 타입을 싣지 않는다. 이 저장소가 쓰는 동기 읽기 하나만 적는다.
declare module "pngjs" {
  export const PNG: {
    sync: {
      read(buffer: Uint8Array): { width: number; height: number; data: Uint8Array };
    };
  };
}
