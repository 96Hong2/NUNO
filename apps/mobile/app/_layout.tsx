import { nextOnboardingStep } from "@nuno/profile";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { exposeBuiltInGarmentFiller } from "../src/composition/lookbook";
import { loadProfile } from "../src/composition/profile";
import { exposeTestPaymentDelay, reconcileOnLaunch } from "../src/composition/purchase";
import { recordAppOpened } from "../src/composition/usage";
import { removeLeftoverOriginals } from "../src/composition/wardrobe";
import { AppToastProvider } from "../src/ui/app-toast";
import { DeletionDoneSheet } from "../src/ui/deletion-done-sheet";
import { DevSafeArea } from "../src/ui/dev-safe-area";
import { GenerationWatcher } from "../src/ui/generation-watcher";
import "../src/ui/korean-line-break";
import { ProfileProvider } from "../src/ui/profile-gate";
import { SAMPLE_GARMENT_IMAGES } from "../src/ui/sample-assets";

// 웹 개발 빌드에서만 e2e 시험 함수 「기본 제공 옷 추가」 를 건다. 아이폰 빌드에서는 아무 일도 하지 않는다.
exposeBuiltInGarmentFiller(SAMPLE_GARMENT_IMAGES);
// 같은 웹 개발 빌드에서 e2e 가 「시험 결제」 의 확인 지연을 바꾸는 함수를 건다.
exposeTestPaymentDelay();

// 온보딩을 마치기 전에는 onboarding 만, 마친 뒤에는 (tabs) 만 열린다.
// 깊은 링크(/home)로 들어와도 Stack.Protected 가 막는다. 「저장소 보기」 는 두 쪽 모두에서 열린다.
const OVERLAY_SCREENS = [
  "garment/new/shoot",
  "garment/new/crop",
  "garment/new/cutout",
  "garment/new/info",
  "garment/new/fit",
  "garment/new/done",
  "garment/[id]",
  "garment/sample/[key]",
  "look/[id]",
  "lookbook/[id]",
  "lookbook-grid/[id]",
  "generate/consent",
  "generate/[jobId]",
  "gold",
  "settings",
  "account-deletion",
  "blocks",
  "notifications",
  "twin/edit",
  "twin/body",
  "outfit-adjust",
  "search",
  "explore-search",
  "share-links",
  "my-posts",
  "saved-posts",
  "l/[token]",
  "twin-market/index",
  "twin-market/cart",
  "user/[userId]/index",
  "user/[userId]/follows",
  "user/[userId]/featured",
  "post/new",
  "post/[postId]",
];

export default function RootLayout() {
  useEffect(() => void removeLeftoverOriginals(), []);
  // 앱을 켤 때 7일 안에 결제 창을 열었으면 구매 대조를 한 번 부른다. 웹훅이 빠진 결제를 받는다.
  useEffect(() => void reconcileOnLaunch().catch(() => undefined), []);
  // 앱 열기 사용 이벤트. 한국 날짜로 하루에 한 번만 적고, 세션이 있으면 쌓인 이벤트를 함께 올린다.
  useEffect(() => recordAppOpened(), []);
  return (
    <DevSafeArea>
      <StatusBar style="dark" />
      <AppToastProvider>
        <ProfileProvider load={loadProfile}>
          {(profile) => {
            const done = nextOnboardingStep(profile) === "done";
            return (
              <>
                {done ? <GenerationWatcher /> : null}
                {/* 켜자마자 여는 첫 화면은 사용자가 옮긴 것이 아니므로 옆에서 밀지 않고 서서히 보인다 */}
                <Stack>
                  <Stack.Protected guard={!done}>
                    <Stack.Screen
                      name="onboarding"
                      options={{ headerShown: false, animation: "fade" }}
                    />
                  </Stack.Protected>
                  <Stack.Protected guard={done}>
                    <Stack.Screen
                      name="(tabs)"
                      options={{ headerShown: false, animation: "fade" }}
                    />
                    {/* 옷 넣기, 옷 상세, 기본 제공 옷 상세, 룩 크게 보기, 룩북 크게 보기, 룩북 전체 보기, 생성 동의, 완성 룩, 내 골드, 설정, 계정 삭제, 차단 목록, 알림, 트윈 꾸미기, 체형 편집, 검색, 탐색 검색, 내 공유 링크, 앱 안 받는 화면, 트윈 마켓, 장바구니, 남의 프로필, 팔로워 목록, 남의 대표 룩은 탭 위로 덮어 연다.
                        머리 줄과 아래 고정 줄은 src/ui/overlay-screen 의 공통 틀로 그린다. 안전 영역 아래 44 머리 줄이다. */}
                    {OVERLAY_SCREENS.map((name) => (
                      <Stack.Screen key={name} name={name} options={{ headerShown: false }} />
                    ))}
                  </Stack.Protected>
                  {/* 앱을 여는 흰 화면에서 첫 화면으로 넘어갈 때 회색 바탕이 비치지 않게 한다 */}
                  <Stack.Screen
                    name="index"
                    options={{ headerShown: false, contentStyle: { backgroundColor: "#FFFFFF" } }}
                  />
                  <Stack.Screen name="dev/storage" options={{ title: "저장소 보기" }} />
                  <Stack.Screen name="dev/twin-front" options={{ title: "정면 사진 보기" }} />
                </Stack>
                {/* 온보딩을 마친 상태에서 앱을 열 때 계정 삭제 기한이 지났으면 「계정 삭제가 끝났어요」 를 한 번 띄운다. */}
                {done ? <DeletionDoneSheet /> : null}
              </>
            );
          }}
        </ProfileProvider>
      </AppToastProvider>
    </DevSafeArea>
  );
}
