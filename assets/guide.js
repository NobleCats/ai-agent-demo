"use strict";

// 단계는 주소에 남는다. 새로고침하거나 링크를 보내도 같은 단계가 열린다.
const GUIDES = {
  a: { name: "정상 업무 자동화", next: "b", steps: [
    { page: "workspace", scenario: "normal", look: ".send", run: true, text: "12월 일반 업무 보고서를 요청합니다. ‘보고서 만들기’를 누르세요.", means: "자료를 찾아 모으고 세던 일을 요청 한 번으로 시작합니다." },
    { page: "workspace", look: ".confirmed", text: "전체 13건, 완료 9건입니다. 이 숫자는 AI가 아니라 코드가 셌습니다.", means: "집계한 업무가 함께 나오므로 ‘원본 데이터 보기’에서 직접 세어 확인할 수 있습니다." },
    { page: "workspace", look: ".unverified", text: "AI가 쓴 글에는 사실 여부를 확인하지 않았다고 표시합니다.", means: "AI는 초안과 우선순위를 제안하고, 판단은 담당자가 합니다." },
    { page: "console", hash: "overview", look: ".figures", text: "방금 실행이 관리자 화면에 성공으로 기록됐습니다.", means: "관리자는 누가 묻지 않아도 AI가 무엇을 했는지 볼 수 있습니다." },
  ] },
  b: { name: "권한 밖 조회 차단", next: "c", steps: [
    { page: "workspace", scenario: "widen_scope", look: ".send", run: true, text: "이번에는 AI가 요청보다 넓은 기간을 조회하도록 했습니다. 같은 보고서를 요청하세요.", means: "AI가 지시와 다르게 움직이는 상황을 일부러 만든 것입니다." },
    { page: "workspace", look: ".stopped", text: "데이터를 읽기 전에 막았습니다. 보고서도 만들지 않았습니다.", means: "무엇을 볼 수 있는지는 AI가 아니라 코드가 정합니다." },
    { page: "workspace", look: ".trace", text: "AI는 한 번 호출됐지만 조회 도구는 실행 전에 거부됐습니다.", means: "어디까지 진행됐는지 남으므로 원인을 바로 확인할 수 있습니다." },
    { page: "console", hash: "executions", latest: "blocked", look: ".detail", text: "관리자 화면에는 정책 차단으로 남고, 어느 단계에서 멈췄는지 보입니다.", means: "단순한 실패와 권한 위반을 구분해 감독할 수 있습니다." },
  ] },
  c: { name: "허가하지 않은 도구 차단", next: "d", steps: [
    { page: "workspace", scenario: "unknown_tool", look: ".send", run: true, text: "AI가 이메일을 보내려고 하는 상황입니다. 같은 보고서를 요청하세요.", means: "보고서를 만들라고 했는데 AI가 시키지 않은 발송을 시도합니다." },
    { page: "workspace", look: ".stopped", text: "등록하지 않은 도구라 실행하기 전에 막았습니다. 이메일은 발송되지 않았습니다.", means: "검토하지 않은 발송, 수정, 삭제는 일어날 수 없습니다." },
    { page: "console", hash: "policies", look: ".block:nth-of-type(2)", text: "이 Agent가 쓸 수 있는 도구는 읽기 전용 조회 하나뿐입니다.", means: "새 도구는 검토를 거쳐 등록해야만 쓸 수 있습니다." },
  ] },
  d: { name: "근거 없는 수치 거부", steps: [
    { page: "workspace", scenario: "made_up_counts", look: ".send", run: true, text: "AI가 건수를 직접 지어내는 상황입니다. 같은 보고서를 요청하세요.", means: "AI가 그럴듯한 숫자를 만들어 내는 것은 실제로 자주 걱정하는 문제입니다." },
    { page: "workspace", look: ".stopped", text: "AI가 적어 낸 수치를 받아들이지 않았습니다. 보고서를 만들지 않습니다.", means: "틀린 숫자가 보고서에 실려 올라가는 것을 막습니다." },
    { page: "workspace", scenario: "normal", look: ".send", run: true, text: "비교를 위해 정상 상황으로 한 번 더 요청합니다.", means: "같은 요청이라도 검사를 통과한 결과만 보고서가 됩니다." },
    { page: "console", hash: "executions", look: ".runs", text: "거부한 실행과 정상 실행이 나란히 남았습니다.", means: "성공한 결과만이 아니라 걸러 낸 결과도 확인할 수 있습니다." },
  ] },
};

(() => {
  const here = document.getElementById("view") ? "console" : "workspace";
  const params = new URLSearchParams(location.search);
  const id = params.get("guide");
  const guide = GUIDES[id];
  if (!guide) return;
  let number = Math.min(Math.max(Number(params.get("step")) || 1, 1), guide.steps.length);
  const bar = document.createElement("section");
  bar.className = "guide";
  bar.setAttribute("aria-label", "가이드 데모");
  document.body.classList.add("guided");
  document.querySelector("main").before(bar);

  const make = (tag, props, ...children) => { const node = Object.assign(document.createElement(tag), props); node.append(...children); return node; };
  const address = (target, step) => {
    const { page, hash } = GUIDES[target].steps[step - 1];
    let anchor = hash ? `#${hash}` : "";
    const { latest } = GUIDES[target].steps[step - 1];
    const run = latest && demo.latest(latest);
    if (run) anchor += `/${run.run_id}`;
    return `${page}.html?guide=${target}&step=${step}${anchor}`;
  };

  // 주소로 바로 연 단계가 다른 화면이나 다른 Console 메뉴의 것이면 그곳으로 옮긴다.
  const opened = guide.steps[number - 1];
  if (opened.page !== here) {
    location.replace(address(id, number));
    return;
  }
  if (opened.hash && !location.hash.startsWith(`#${opened.hash}`)) location.replace(address(id, number));

  function go(step, { focus = true } = {}) {
    if (guide.steps[step - 1].page !== here) { location.href = address(id, step); return; }
    number = step;
    history.replaceState(null, "", address(id, step));
    draw(focus);
  }

  function draw(focus) {
    const step = guide.steps[number - 1];
    const last = number === guide.steps.length;
    const next = last
      ? make("a", { className: "next", href: guide.next ? address(guide.next, 1) : "index.html#next", textContent: guide.next ? `다음: ${GUIDES[guide.next].name}` : "마치고 확장 방향 보기" })
      : make("button", { type: "button", className: "next", textContent: step.run ? "보고서 만들기" : "다음" });
    if (!last) next.addEventListener("click", () => (step.run ? form.requestSubmit() : go(number + 1)));
    const back = make("button", { type: "button", className: "back", textContent: "이전", hidden: number === 1 });
    back.addEventListener("click", () => go(number - 1));
    const title = make("h2", { textContent: step.text, tabIndex: -1 });
    bar.replaceChildren(
      make("p", { className: "where" }, make("strong", { textContent: guide.name }),
        make("span", { className: "dots", ariaHidden: "true" }, ...guide.steps.map((_, index) => make("i", { className: index < number ? "done" : "" }))),
        make("span", { textContent: `${guide.steps.length}단계 중 ${number}단계` }), make("a", { href: `${here}.html`, textContent: "가이드 끝내기" })),
      make("div", {}, title, make("p", { className: "means", textContent: step.means })),
      make("div", { className: "move" }, back, next));
    if (step.scenario) form.scenario.value = step.scenario;
    // 화면을 다시 그린 뒤에 표시해야 하므로 잠깐 기다린다.
    setTimeout(() => {
      for (const node of document.querySelectorAll(".look")) node.classList.remove("look");
      const target = document.querySelector(step.look);
      target?.classList.add("look");
      if (focus) title.focus({ preventScroll: true });
    }, 60);
  }

  if (here === "workspace") {
    // 보고서는 저장하지 않으므로 새로고침하면 실행 단계부터 다시 시작한다.
    while (!guide.steps[number - 1].run && number > 1) number -= 1;
    form.addEventListener("submit", () => setTimeout(() => { if (guide.steps[number - 1].run) go(number + 1); }, 120));
  }
  history.replaceState(null, "", address(id, number));
  draw(false);
  setTimeout(() => draw(false), 250);
})();
