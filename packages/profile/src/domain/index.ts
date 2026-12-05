// profile 도메인: 순수 타입과 함수만 둔다. 시각과 ID 는 인자로 받는다.
export { BIRTH_DATE_DEFAULT, BIRTH_DATE_MIN, isValidBirthDate } from "./birth-date";
export type { OnboardingStep, ProfileState } from "./onboarding";
export { nextOnboardingStep } from "./onboarding";
export { DISPLAY_NAME_MAX, NICKNAME_TAKEN, normalizeDisplayName } from "./display-name";
export type { StyleTagToggle } from "./style-tags";
export { STYLE_TAGS, STYLE_TAGS_MAX, toggleStyleTag } from "./style-tags";
export type { BioCheck, ProfileDetails, ProfileLinkAdd } from "./profile-details";
export {
  addProfileLink,
  BIO_MAX,
  isValidProfileLinks,
  normalizeBio,
  normalizeProfileLink,
  PROFILE_LINK_MAX_LENGTH,
  PROFILE_LINKS_MAX,
} from "./profile-details";
export type { ProfileVisibility } from "./profile-visibility";
export {
  ageOn,
  defaultProfileVisibility,
  PROFILE_PUBLIC_MIN_AGE,
  PROFILE_VISIBILITY_OPTIONS,
  profileVisibilityLabel,
} from "./profile-visibility";
