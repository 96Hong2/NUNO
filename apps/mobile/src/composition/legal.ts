import { openExternal, readLegalInfo, type LegalInfo } from "../adapters/legal-info";

// 「설정」 의 「개인정보 처리방침」 과 「약관과 사업자 정보」, 가입 시트의 약관 링크가 쓰는 값.
// 값이 없는 줄은 이름만 보이고 눌리지 않는다.

export type { LegalInfo };

export function legalInfo(): LegalInfo {
  return readLegalInfo();
}

/** 「사업자 정보」 시트 여섯 줄. 하나라도 비면 null 이고 「사업자 정보」 줄이 눌리지 않는다 */
export function businessRows(info: LegalInfo): { label: string; value: string }[] | null {
  const { business } = info;
  const rows = [
    { label: "상호", value: business.name },
    { label: "대표자", value: business.ceo },
    { label: "주소", value: business.address },
    { label: "연락처", value: business.phone },
    { label: "사업자등록번호", value: business.registrationNumber },
    { label: "통신판매업 신고번호", value: business.mailOrderNumber },
  ];
  if (rows.some((row) => row.value === null)) return null;
  return rows.map((row) => ({ label: row.label, value: row.value ?? "" }));
}

/** 게시 주소를 브라우저로 연다 */
export function openLink(url: string): Promise<boolean> {
  return openExternal(url);
}

/** 「운영자 연락처」: 메일 앱을 그 주소로 연다 */
export function openMail(email: string): Promise<boolean> {
  return openExternal(`mailto:${email}`);
}
