"use strict";

// 원본 프로젝트의 검사 기록(data.js의 ORIGIN)을 문장으로 만든다. 소개 페이지와 Console이 함께 쓴다.
const originTests = () => Object.values(ORIGIN.tests).reduce((sum, count) => sum + count, 0);
const originDate = () => new Date(ORIGIN.last_check.finished_at).toLocaleDateString("ko-KR", { dateStyle: "long" });

function originSummary() {
  return `원본 프로젝트(Python) 자동 검사: 테스트 ${originTests()}개 통과, ${originDate()}, 커밋 ${ORIGIN.commit}.`;
}
