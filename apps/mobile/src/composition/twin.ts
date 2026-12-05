import { clearHomeLook } from "@nuno/lookbook";
import { finishOnboarding } from "@nuno/profile";
import {
  chooseTwin,
  currentTwin,
  currentTwinParams,
  DEFAULT_PRESET_TWIN,
  PRESET_TWIN_KEYS,
  readTwinChoice,
  saveTwinParams,
  type PresetTwinKey,
  type TwinHair,
  type TwinParams,
} from "@nuno/twin";
import { lookCutout } from "../adapters/look-cutout";
import { systemClock } from "../adapters/system-clock";
import { getDeviceDb } from "./device-db";
import { recordUsage } from "./usage";

const twinListeners = new Set<() => void>();

/** 고른 트윈이 바뀌면 부른다. 주소가 그대로인 화면(하단 탭 피팅룸 얼굴 원)이 다시 읽는다 */
export function onTwinChange(listener: () => void): () => void {
  twinListeners.add(listener);
  return () => twinListeners.delete(listener);
}

/** 트윈을 바꾼 다른 composition 이 커밋한 뒤에 부른다 */
export function twinChanged(): void {
  for (const listener of twinListeners) listener();
}

const lookListeners = new Set<() => void>();

/**
 * 트윈 꾸민 값(막대, 헤어, 메이크업)을 저장하면 부른다. 대표 트윈이 바뀐 것은 아니라
 * 코디 무대가 보던 트윈을 그대로 두고 그 트윈의 모습만 다시 읽는다.
 */
export function onTwinLookChange(listener: () => void): () => void {
  lookListeners.add(listener);
  return () => lookListeners.delete(listener);
}

/** 설정 「앱 초기화」: 기기 DB 를 비운 뒤 대표 트윈과 꾸민 값을 듣는 화면이 다시 읽게 한다 */
export function twinStorageReset(): void {
  twinChanged();
  for (const listener of lookListeners) listener();
}

/** 트윈 고르기의 「<이름>으로 시작」. 고른 트윈만 저장하고, 온보딩은 스타일 단계에서 끝난다. */
export async function pickTwin(key: PresetTwinKey): Promise<void> {
  const { db } = await getDeviceDb();
  await chooseTwin(db, key);
  twinChanged();
  recordUsage({ name: "twin_chosen", props: { preset: key } });
}

/**
 * 트윈 고르기의 왼쪽 위 X. 아직 고른 트윈이 없으면 기본 트윈을 저장하고 온보딩을 끝낸다.
 * 스타일 단계에서 뒤로 와 X 를 누르면 이미 고른 트윈을 그대로 둔다.
 * 두 컨텍스트의 쓰기를 트랜잭션 하나로 묶어 반만 저장되지 않게 한다.
 */
export async function skipTwinPick(): Promise<void> {
  const { db } = await getDeviceDb();
  await db.transaction(async (tx) => {
    if ((await readTwinChoice(tx)) === null) await chooseTwin(tx, DEFAULT_PRESET_TWIN);
    await finishOnboarding(tx);
  });
  twinChanged();
}

/**
 * 대표 트윈을 바꾼다(홈 「트윈 바꾸기」, 「트윈」 칸 「대표로 설정」, 코디 「내 트윈」 시트, 완성 룩 화면).
 * 다른 트윈이면 홈 화면 룩을 같은 트랜잭션에서 풀고 오린 그림을 지운다. 홈 무대는 새 트윈의 기본 코디다.
 */
export async function switchTwin(key: PresetTwinKey): Promise<void> {
  const { db } = await getDeviceDb();
  const changed = await db.transaction(async (tx) => {
    if ((await currentTwin(tx)) === key) return false;
    await chooseTwin(tx, key);
    await clearHomeLook(tx);
    return true;
  });
  if (changed) lookCutout.removeAll();
  twinChanged();
}

export async function loadCurrentTwin(): Promise<PresetTwinKey> {
  const { db } = await getDeviceDb();
  return currentTwin(db);
}

/** 「트윈」 칸과 「트윈 꾸미기」 가 그릴 막대 값. 저장한 판이 없으면 프리셋 처음 값이다. */
export async function loadTwinParams(key: PresetTwinKey): Promise<TwinParams> {
  const { db } = await getDeviceDb();
  return currentTwinParams(db, key);
}

/**
 * 「트윈 꾸미기」 와 체형 편집의 「저장」. 그 화면이 고치는 칸만 받아 지금 판에 덮고 새 판으로 더한다.
 * 체형 편집이 「트윈 꾸미기」 위에 열려 있다 저장해도, 두 화면이 서로의 칸을 옛 값으로 덮지 않는다.
 * 가입한 상태면 저장 뒤 꾸민 정면 사진을 바로 올린다(기다리지 않음).
 */
export async function saveTwinLook(key: PresetTwinKey, patch: Partial<TwinParams>): Promise<void> {
  const { db } = await getDeviceDb();
  const now = systemClock.now().toISOString();
  await db.transaction(async (tx) => {
    const current = await currentTwinParams(tx, key);
    await saveTwinParams(tx, key, { ...current, ...patch }, now);
  });
  for (const listener of lookListeners) listener();
  // generation 은 무대 그림을 거쳐 outfit 을 부르고 outfit 은 이 파일을 부른다. 정적 import 로 두면 아이폰 출시 번들에서
  // 이 파일의 듣는 쪽 목록이 만들어지기 전에 outfit 이 onTwinChange 를 불러 앱이 시작하자마자 멈춘다.
  void import("./generation").then(({ uploadTwinReferenceAfterSave }) =>
    uploadTwinReferenceAfterSave(key),
  );
}

/** 프리셋 여섯의 저장한 헤어. 얼굴 원이 그 트윈의 저장한 머리로 보이게 쓴다 */
export async function loadTwinHairs(): Promise<Partial<Record<PresetTwinKey, TwinHair>>> {
  const { db } = await getDeviceDb();
  const entries = await Promise.all(
    PRESET_TWIN_KEYS.map(async (key) => [key, (await currentTwinParams(db, key)).hair] as const),
  );
  return Object.fromEntries(entries.filter(([, hair]) => hair !== undefined));
}
