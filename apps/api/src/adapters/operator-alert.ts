import type { OperatorAlert, OperatorAlertMessage } from "../safety/ports.ts";

/** 서버 로그에만 남기는 운영자 알림. 메일이나 메신저 발송 수단이 정해지면 어댑터를 더한다. */
export function createLogOperatorAlert(): OperatorAlert {
  return {
    send(alert) {
      console.log(`운영자 알림(로그): ${alert.kind} ${alert.ref} ${alert.message}`);
      return Promise.resolve();
    },
  };
}

/** 보낸 알림을 기억하는 시험 짝. DB 시험이 보낸 건수와 내용을 확인한다. */
export function createMemoryOperatorAlert(): OperatorAlert & { sent: OperatorAlertMessage[] } {
  const sent: OperatorAlertMessage[] = [];
  return {
    sent,
    send(alert) {
      sent.push(alert);
      return Promise.resolve();
    },
  };
}
