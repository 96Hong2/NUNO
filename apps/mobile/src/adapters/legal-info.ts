import { Linking } from "react-native";

// 약관 주소, 운영자 메일, 사업자 정보. 빌드 때 EXPO_PUBLIC_* 로 넣는다.
// Expo 는 process.env.EXPO_PUBLIC_<이름> 을 글자 그대로 쓴 자리만 빌드 값으로 바꾼다. 이름을 묶어 읽지 않는다.
// 개발 빌드(웹 개발과 e2e 포함)는 값이 없으면 시험 값을 쓴다. 공개 저장소라 실제 값은 여기에 적지 않는다.

export interface BusinessInfo {
  name: string | null;
  ceo: string | null;
  address: string | null;
  phone: string | null;
  registrationNumber: string | null;
  mailOrderNumber: string | null;
}

export interface LegalInfo {
  termsUrl: string | null;
  privacyUrl: string | null;
  operatorEmail: string | null;
  business: BusinessInfo;
}

const DEV_LEGAL_INFO: LegalInfo = {
  termsUrl: "https://example.com/nuno/terms",
  privacyUrl: "https://example.com/nuno/privacy",
  operatorEmail: "help@example.com",
  business: {
    name: "NUNO 시험 상호",
    ceo: "시험 대표",
    address: "서울특별시 시험구 시험로 1",
    phone: "02-000-0000",
    registrationNumber: "000-00-00000",
    mailOrderNumber: "제0000-시험-0000호",
  },
};

const value = (raw: string | undefined): string | null => {
  const trimmed = raw?.trim() ?? "";
  return trimmed === "" ? null : trimmed;
};

function fromBuild(): LegalInfo {
  return {
    termsUrl: value(process.env.EXPO_PUBLIC_TERMS_URL),
    privacyUrl: value(process.env.EXPO_PUBLIC_PRIVACY_URL),
    operatorEmail: value(process.env.EXPO_PUBLIC_OPERATOR_EMAIL),
    business: {
      name: value(process.env.EXPO_PUBLIC_BUSINESS_NAME),
      ceo: value(process.env.EXPO_PUBLIC_BUSINESS_CEO),
      address: value(process.env.EXPO_PUBLIC_BUSINESS_ADDRESS),
      phone: value(process.env.EXPO_PUBLIC_BUSINESS_PHONE),
      registrationNumber: value(process.env.EXPO_PUBLIC_BUSINESS_REGISTRATION_NUMBER),
      mailOrderNumber: value(process.env.EXPO_PUBLIC_BUSINESS_MAIL_ORDER_NUMBER),
    },
  };
}

/** 빌드 값. 개발 빌드는 빈 칸을 시험 값으로 채운다 */
export function readLegalInfo(): LegalInfo {
  const built = fromBuild();
  if (!__DEV__) return built;
  return {
    termsUrl: built.termsUrl ?? DEV_LEGAL_INFO.termsUrl,
    privacyUrl: built.privacyUrl ?? DEV_LEGAL_INFO.privacyUrl,
    operatorEmail: built.operatorEmail ?? DEV_LEGAL_INFO.operatorEmail,
    business: {
      name: built.business.name ?? DEV_LEGAL_INFO.business.name,
      ceo: built.business.ceo ?? DEV_LEGAL_INFO.business.ceo,
      address: built.business.address ?? DEV_LEGAL_INFO.business.address,
      phone: built.business.phone ?? DEV_LEGAL_INFO.business.phone,
      registrationNumber:
        built.business.registrationNumber ?? DEV_LEGAL_INFO.business.registrationNumber,
      mailOrderNumber: built.business.mailOrderNumber ?? DEV_LEGAL_INFO.business.mailOrderNumber,
    },
  };
}

/** 게시 주소는 브라우저로, 메일 주소는 메일 앱으로 연다. 열지 못하면 false 다 */
export async function openExternal(url: string): Promise<boolean> {
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    return false;
  }
}
