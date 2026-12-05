/**
 * 홈 화면 룩 누끼(웹). 웹에는 누끼가 없어 오리지 않고 파일도 만들지 않는다.
 * 화면은 서명 주소 사진이나 착장 사진을 흰 무대에 그대로 보인다.
 */
export const lookCutout = {
  supported: false,

  cut(): Promise<string | null> {
    return Promise.resolve(null);
  },

  resolve(path: string): string {
    return path;
  },

  remove(): void {},

  removeAll(): void {},
};
