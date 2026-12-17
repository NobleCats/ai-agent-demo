"use strict";

// 보고서 아래에 요청한 기간의 원본 데이터를 붙여, 코드가 센 수치를 방문자가 직접 확인하게 한다.
// reports와 current는 원본 화면(app.js)의 값이다.
new MutationObserver(() => {
  const report = thread.querySelector(".confirmed");
  const request = reports.get(current)?.request;
  if (!report || !request || thread.querySelector(".origin-data")) return;
  const counted = new Set([...report.querySelectorAll(".ids li")].map((item) => item.textContent));
  const inPeriod = ({ created_on: day }) => request.start_date <= day && day <= request.end_date;
  const rows = DATASET.tasks.filter(inPeriod).map((task) => {
    const state = counted.has(task.id) ? (task.status === "completed" ? "완료" : "대기") : `${TASK_TYPE[task.task_type]}라 제외`;
    return el("tr", { className: counted.has(task.id) ? "" : "out" },
      ...[task.id, task.created_on, task.title, state].map((text) => el("td", { textContent: text })));
  });
  report.after(el("details", { className: "origin-data" },
    el("summary", { textContent: "조회한 원본 데이터 보기" }),
    el("div", { className: "scroll" }, el("table", {},
      el("thead", {}, el("tr", {}, ...["ID", "날짜", "업무", "상태"].map((name) => el("th", { scope: "col", textContent: name })))),
      el("tbody", {}, ...rows)))));
}).observe(thread, { childList: true });
