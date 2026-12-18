"use strict";

// 공개용 Console에서 원본과 달라지는 부분이다. 나머지 화면은 admin.js를 그대로 쓴다.
// Export가 admin.js에서 같은 이름의 함수를 빼고, 이 파일을 admin.js보다 먼저 불러온다.
const SCOPE_NOTE = `원본 프로젝트와 같은 화면과 규칙으로 동작합니다. 자동 검사는 커밋 ${ORIGIN.commit} 기준입니다.`;

function components() {
  return table("", ["원본의 구성", "구현", "자동 검사", "외부 연결"], [
    [noted("실행기", "순서, 제한, 검증, 기록"), status("implemented"), tested("core"), none()],
    [noted("직원용과 관리자 화면", "이 웹사이트와 같은 화면"), status("implemented"), tested("web"), none()],
    [noted("Claude 모델 연결부", "공식 SDK 기준으로 검사"), status("implemented"), tested("adapters"), status("not_connected")],
    [noted("MCP 서버", "다른 AI 앱에 도구를 제공"), status("implemented"), tested("mcp_server"), status("not_connected")],
    [noted("로그인과 권한 구분", "기업 인증과 함께 연동"), status("not_implemented"), none(), none()],
  ]);
}

function runAllButton() {
  const button = el("button", { type: "button", className: "quiet", textContent: "네 가지 시나리오 한 번에 실행" });
  button.addEventListener("click", () => { demo.runAll(); reload(); });
  return button;
}

function emptyRuns() {
  return el("div", { className: "notice" },
    el("h2", { textContent: "아직 실행한 기록이 없습니다" }),
    el("p", { textContent: "Workspace에서 보고서를 만들거나 아래 버튼으로 정상, 권한 밖 조회, 허가하지 않은 도구, 지어낸 수치를 한 번씩 실행해 보세요." }),
    el("p", { className: "choices" }, runAllButton(), link("workspace.html", "Workspace 열기", "more")));
}

function evaluation() {
  const { engine_check: engine } = ORIGIN;
  const row = (name, how, suite) => [name, how, `${ORIGIN.tests[suite]}개`, tested(suite)];
  return page("Evaluation", "무엇을 어떻게 확인했는지 보여 줍니다.",
    block("원본 프로젝트의 자동 검사", `${originDate()}, 커밋 ${ORIGIN.commit}에서 원본 프로젝트(Python)의 전체 검사를 통과했습니다.`,
      table("", ["대상", "확인 방법", "테스트", "상태"], [
        row("실행기와 보고서", "정상, 거부, 시간 초과, 취소를 시험", "core"),
        row("Claude 모델 연결부", "공식 SDK에 모의 응답을 연결해 시험", "adapters"),
        row("웹 서버와 두 화면", "요청 거부, 보안 설정, 집계를 시험", "web"),
        row("MCP 서버", "실제 프로세스를 호출해 시험", "mcp_server"),
      ])),
    block("이 웹사이트의 검사", "공개하기 전에 원본 프로젝트에서 실행했습니다.",
      table("", ["대상", "확인 방법", "항목", "상태"], [
        ["시연 결과", `같은 요청 ${engine.requests}개에 원본 실행기와 같은 응답이 나오는지 비교하고, 기록 상한과 초기화를 시험`, `${engine.checks}개`, status("verified")],
      ])),
    block("다음 단계에서 확인할 것", "시범 운영에서 실제 AI 모델과 앱을 연결해 측정합니다.",
      table("", ["항목", "상태", "확인할 내용"], [
        ["실제 AI 모델 평가", status("not_tested"), "품질, 응답 시간, 비용"],
        [noted("실제 AI 앱 연결", "MCP 서버를 쓰는 앱"), status("not_connected"), "앱에서의 동작"],
      ])));
}

function settings() {
  const reset = el("button", { type: "button", className: "quiet", textContent: "시연 기록 모두 지우기" });
  reset.addEventListener("click", () => { demo.reset(); reload(); });
  const where = demo.persistent ? "이 브라우저에만 저장하며 같은 브라우저의 다른 탭과 공유합니다." : "이 브라우저가 저장을 허용하지 않아 이 탭에만 남고 새로고침하면 사라집니다.";
  return page("Settings", "시연 환경을 보여 줍니다.",
    block("시연 기록", where, spec(
      ["남기는 것", "실행 시각, 결과, 오류 코드, 호출 횟수"],
      ["남기지 않는 것", "요청한 기간, 업무 제목, 요약, 보고서 내용"],
      ["지금", `${data.runs.total}회의 기록`]),
      el("p", { className: "choices" }, reset)),
    block("시연 방식", "", spec(
      ["AI", "시연용 AI. 고른 행동을 그대로 재현합니다"],
      ["데이터", "직접 만든 합성 데이터"],
      ["외부 통신", "없음. 브라우저가 다른 주소로 요청을 보내지 못하게 막았습니다."],
      ["로그인", status("not_implemented")])),
    block("운영 환경 구성", "", rules(
      "운영 환경에서는 같은 정책을 서버에서 적용합니다.",
      "로그인, 부서별 권한, 감사 기록은 기업 인증과 함께 연동합니다.")));
}
