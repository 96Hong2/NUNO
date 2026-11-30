/** 운영자에게 보내는 알림 한 건. ref 는 신고 ID, 권리 처리 기록 ID 같은 기록 ID 이고, 사용자 ID 를 넣지 않는다. */
export interface OperatorAlertMessage {
  kind: "report_hidden" | "report_overdue" | "apple_revoke_failed";
  ref: string;
  message: string;
}

/** 운영자 알림. 발송 수단이 정해지기 전까지 어댑터는 서버 로그에 남긴다. */
export interface OperatorAlert {
  send(alert: OperatorAlertMessage): Promise<void>;
}
