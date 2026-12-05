import type { CutoutSource, GarmentEdits, Rect } from "../domain";

/** 고른 사진에서 누끼를 만든 결과. uri 는 화면이 바로 그릴 수 있는 주소다. */
export interface PreparedPhoto {
  originalUri: string;
  cutoutUri: string;
  /**
   * 초안 폴더에 다시 쓴 원본의 앱 문서 폴더 기준 상대 경로(`garment-drafts/<초안 ID>/original.png`).
   * 앱을 업데이트하면 폴더 주소가 바뀌므로 다시 열 때는 이 경로를 resolve 한다. 웹은 파일을 남기지 않아 null.
   */
  originalPath: string | null;
  /** 누끼의 상대 경로. 배경을 지우지 못했으면 originalPath 와 같다. 웹은 null. */
  cutoutPath: string | null;
  cutoutSource: CutoutSource;
  /** 사진에 사람이 들었으면 그 얼굴 네모. 사람이 없으면 null. */
  face: Rect | null;
  hadPerson: boolean;
  width: number;
  height: number;
}

/** 손본 값을 구운 누끼. pixels 는 색 미리 고르기에 쓰는 작은 RGBA 점들이다. */
export interface RenderedGarment {
  cutoutUri: string;
  /** 가로 / 세로 */
  aspect: number;
  pixels: Uint8ClampedArray;
}

export interface StoredGarmentFiles {
  /** 원본 사진은 배경을 지운 뒤 남기지 않아 누끼 경로와 같다 */
  originalPath: string;
  cutoutPath: string;
  thumbPath: string;
}

/**
 * 옷 그림 포트. 웹은 미리 만든 누끼와 canvas, 아이폰은 Apple Vision 과 앱 문서 폴더로 구현한다.
 * 경로는 앱 문서 폴더 기준 상대 경로(`garments/<옷 ID>/…`)다.
 */
export interface GarmentMedia {
  /** 「지우기」, 「되살리기」, 「자르기」, 「돌리기」 를 구울 수 있는지 */
  editable: boolean;
  /**
   * 손보던 옷의 원본과 누끼를 앱이 꺼져도 남는 초안 폴더에 두는지. 아이폰은 true 다.
   * 웹은 원본이 메모리에만 있어 false 이고, 그때는 초안 행도 쓰지 않는다.
   */
  keepsDrafts: boolean;
  /**
   * 고른 사진으로 누끼를 만든다. 아이폰은 원본을 바로 세워 메타데이터 없는 PNG 로 초안 폴더에 다시 쓰고,
   * 사진 고르기가 앱 캐시에 둔 사본을 지운다. photoUri 가 이미 그 초안의 원본이면 누끼만 다시 만든다.
   */
  prepare(photoUri: string, draftId: string): Promise<PreparedPhoto>;
  /** 손본 값을 굽고 투명한 가장자리를 잘라 옷만 남긴다. 「다음」 으로 넘길 때 쓴다. */
  render(photo: PreparedPhoto, edits: GarmentEdits): Promise<RenderedGarment>;
  /** 손보는 동안 보이는 그림. 가장자리를 자르지 않아 붓 자국 좌표가 사진 좌표와 맞는다. */
  renderPreview(photo: PreparedPhoto, edits: GarmentEdits): Promise<RenderedGarment>;
  /** 누끼와 카드 그림만 옷 폴더에 쓴다. 고른 원본 사진은 옷 폴더에 쓰지 않는다 */
  store(id: string, photo: PreparedPhoto, rendered: RenderedGarment): Promise<StoredGarmentFiles>;
  /** 이미 배경이 없는 그림(설치 파일 기본 제공 옷)을 그대로 옷 폴더에 쓴다 */
  storeImage(id: string, imageUri: string): Promise<StoredGarmentFiles>;
  /** 다 쓴 미리보기 주소를 놓아준다. 웹은 blob 주소를 해제하고, 아이폰은 미리보기 파일을 지운다. */
  release(uri: string): void;
  /**
   * 손보는 동안 구운 미리보기를 모두 지운다. 앱이 꺼지면 release 가 불리지 않아 파일이 남는다.
   * 손보던 옷이 메모리에 없을 때만 부른다. 아이폰은 앱 캐시의 미리보기 폴더를 지우고, 웹은 할 일이 없다.
   */
  clearPreviews(): Promise<void>;
  /**
   * 초안 폴더를 지운다. 옷을 담았거나 추가를 그만둬 초안을 비울 때 쓴다. 웹은 지울 파일이 없다.
   * 저장이 실패해 다시 누를 때 원본이 남아 있도록 그림 저장과 따로 둔다.
   */
  removeDraft(draftId: string): Promise<void>;
  /** 앱 문서 폴더에 남은 옷 폴더와 초안 폴더의 ID. 앱을 켤 때 행이 없는 폴더를 지우는 데 쓴다 */
  listFolders(): Promise<{ garmentIds: string[]; draftIds: string[] }>;
  /** 저장한 그림 경로를 화면이 그릴 주소로 바꾼다. */
  resolve(path: string): Promise<string>;
  /**
   * 저장한 옷 그림을 서버가 받는 꼴(PNG, JPEG)의 바이트로 읽는다. 완성 룩 접수 전에 올릴 때 쓴다.
   * 아이폰은 예전 판이 고른 사진(HEIC, 위치 정보가 든 JPEG)과 견본 WebP 를 그대로 저장해 두었으므로 여기서 다시 굽는다.
   */
  readForUpload(path: string): Promise<Uint8Array<ArrayBuffer>>;
  /**
   * 설치 파일 그림(기본 제공 옷 WebP) 주소를 서버가 받는 꼴의 PNG 바이트로 읽는다.
   * 기본 제공 옷만 입힌 코디도 공급사에 옷 그림이 가도록 접수 전에 올릴 때 쓴다.
   */
  readImageForUpload(imageUri: string): Promise<Uint8Array<ArrayBuffer>>;
  remove(id: string): Promise<void>;
  /** 저장한 그림 파일 하나를 지운다. 없으면 그냥 넘어간다 */
  removeFile(path: string): Promise<void>;
  /** 옷 그림 폴더와 초안 폴더를 통째로 지운다. 「이 휴대폰에서도 삭제」 가 쓴다. 없으면 그냥 넘어간다 */
  removeAll(): Promise<void>;
}
