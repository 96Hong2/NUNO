import { nextOnboardingStep } from "@nuno/profile";
import { Stack } from "expo-router";
import { isSignedUp } from "../../src/composition/profile";
import { useProfile } from "../../src/ui/profile-gate";

// 간편 가입, 닉네임, 생년월일은 한 번에 하나만 열린다. 저장하면 프로필을 다시 읽고, 다음 단계 화면만 남는다.
// 생년월일 화면이 닫힐 때 남은 화면 가운데 트윈 고르기가 열리게 첫 화면을 정해 둔다(6/6 완성 룩이 먼저 열리지 않게).
// 트윈 고르기가 가려져 있으면 목록에서 처음 열려 있는 화면이 뜬다.
export const unstable_settings = { initialRouteName: "twin" };

export default function OnboardingLayout() {
  const { profile } = useProfile();
  const step = nextOnboardingStep(profile, isSignedUp());
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={step === "signup"}>
        <Stack.Screen name="signup" />
      </Stack.Protected>
      <Stack.Protected guard={step === "nickname"}>
        <Stack.Screen name="nickname" />
      </Stack.Protected>
      <Stack.Protected guard={step === "birthDate"}>
        <Stack.Screen name="birthDate" />
      </Stack.Protected>
      <Stack.Protected guard={step === "twin"}>
        <Stack.Screen name="twin" />
        <Stack.Screen name="style" />
        <Stack.Screen name="outfit" />
        <Stack.Screen name="look" />
      </Stack.Protected>
    </Stack>
  );
}
