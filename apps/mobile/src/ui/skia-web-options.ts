// canvaskit.wasm 은 웹 서버 뿌리(/canvaskit.wasm)에서 받는다. 기본값은 지금 주소 기준 상대 경로라
// /twin/edit 같은 하위 경로에서는 /twin/canvaskit.wasm 을 찾는다.
export const SKIA_WEB_OPTIONS = { locateFile: (file: string) => `/${file}` };
