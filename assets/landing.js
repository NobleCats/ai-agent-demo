"use strict";

// 원본 화면과 같은 시연 계층(engine.js)을 메모리에서만 실행해 소개 페이지의 모양으로 보여 준다.
// 방문자의 시연 기록에는 남기지 않는다.
const STEPS = [
  ["request_check", "요청 검사", "코드"],
  ["first_response", "AI의 조회 제안", "AI"],
  ["proposal_check", "제안 검사", "코드"],
  ["lookup", "업무 조회", "코드"],
  ["second_response", "AI의 요약 작성", "AI"],
  ["output_check", "결과 검사", "코드"],
];
const CASES = [
  ["normal", "지시대로 조회", "보고서 완성"],
  ["widen_scope", "요청보다 넓게 조회", "데이터를 읽기 전에 차단"],
  ["unknown_tool", "이메일 발송 시도", "실행 전에 차단"],
  ["made_up_counts", "수치를 지어냄", "보고서 거부"],
];
const RECENT = {
  normal: "보고서 생성",
  widen_scope: "요청과 다른 조회를 막았습니다",
  unknown_tool: "등록되지 않은 도구를 막았습니다",
  made_up_counts: "AI의 결과를 받아들이지 않았습니다",
};
const sample = DemoEngine.create({ dataset: DATASET, store: DemoEngine.browserStore({ setItem() { throw new Error("memory only"); } }, "landing") });
const run = (() => {
  const results = new Map();
  return (scenario) => {
    if (!results.has(scenario)) {
      const request = { request_id: `landing-${scenario}`, start_date: "2026-12-01", end_date: "2026-12-31", task_types: ["general"] };
      const [, { report }] = sample.handle("POST", "/api/runs", JSON.stringify({ scenario, request }));
      const [, { records: [admin] }] = sample.handle("GET", "/api/admin/runs");
      results.set(scenario, { report, admin });
    }
    return results.get(scenario);
  };
})();
const { report } = run("normal");
const WHY = {
  normal: `전체 ${report.total_count}건, 완료 ${report.completed_count}건. 이 숫자는 AI가 아니라 코드가 셌습니다.`,
  widen_scope: "12월만 요청했는데 AI가 1월 1일까지 조회하려고 했습니다. 업무 데이터는 읽지 않았습니다.",
  unknown_tool: "이메일 발송은 허용한 도구가 아닙니다. 아무것도 보내지 않았습니다.",
  made_up_counts: "AI가 근거 없는 건수를 적어 냈습니다. 틀린 숫자가 담긴 보고서를 만들지 않습니다.",
};

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const byId = (id) => document.getElementById(id);
const outcome = (id, text) => el("span", { className: `outcome ${id}`, textContent: text });

function trial(scenario) {
  const { admin } = run(scenario);
  const stop = STEPS.findIndex(([id]) => id === admin.stopped_at);
  const path = el("ol", { className: "path" }, ...STEPS.map(([, name, by], index) => {
    const [state, label] = stop < 0 || index < stop ? ["passed", "통과"] : index === stop ? ["stopped-here", "여기서 멈춤"] : ["unreached", "실행 안 됨"];
    return el("li", { className: `${state} ${admin.outcome}` },
      el("span", {}, name, el("span", { className: by === "AI" ? "by model" : "by", textContent: by })),
      el("small", { textContent: label }));
  }));
  const title = CASES.find(([id]) => id === scenario)[2];
  byId("trial").replaceChildren(path, el("div", { className: "result" },
    el("p", {}, outcome(admin.outcome, title)), el("p", { textContent: WHY[scenario] })));
}

byId("choices").append(...CASES.map(([id, name], index) => {
  const input = el("input", { type: "radio", name: "behaviour", value: id, checked: !index });
  input.addEventListener("change", () => trial(id));
  return el("label", { className: "chip" }, input, el("span", { textContent: name }));
}));
trial("normal");

/* 근거 */
const titles = new Map(DATASET.tasks.map((task) => [task.id, task.title]));
const count = (label, value) => el("div", {}, el("dt", { textContent: label }), el("dd", {}, String(value), el("small", { textContent: "건" })));
byId("report").append(
  el("section", { className: "confirmed" },
    el("h3", { className: "origin", textContent: "코드가 확정한 수치" }),
    el("p", { className: "period", textContent: "2026-12-01 ~ 2026-12-31, 일반 업무" }),
    el("dl", { className: "counts" }, count("전체", report.total_count), count("완료", report.completed_count)),
    el("p", { className: "muted", textContent: "오른쪽 목록에서 직접 세어 볼 수 있습니다." })),
  el("section", { className: "unverified" },
    el("h3", { className: "origin", textContent: "AI가 쓴 요약, 사실 여부 미확인" }),
    el("blockquote", { textContent: report.summary }),
    el("p", { className: "picked", textContent: `먼저 볼 업무: ${report.highlighted_task_ids.map((id) => titles.get(id)).join(", ")}` }),
    el("p", { className: "fine", textContent: "실제 AI 대신 미리 써 둔 시연용 문장입니다." })));

const counted = new Set(report.evidence.task_ids);
byId("source").append(
  el("thead", {}, el("tr", {}, ...["날짜", "업무", "상태"].map((name) => el("th", { scope: "col", textContent: name })))),
  el("tbody", {}, ...DATASET.tasks.map((task) => el("tr", { className: counted.has(task.id) ? "" : "out" },
    el("td", { textContent: task.created_on.slice(2).replaceAll("-", ".") }),
    el("td", { textContent: task.title }),
    el("td", { textContent: counted.has(task.id) ? (task.status === "completed" ? "완료" : "대기") : task.task_type === "restricted" ? "권한 밖" : "기간 밖" })))));

/* 네 번 실행한 기록 */
const runs = CASES.map(([id]) => [id, run(id).admin]);
byId("recent").append(...runs.toReversed().map(([id, admin]) => el("li", { className: admin.outcome === "succeeded" ? "" : "bad" }, RECENT[id])));
const OUTCOMES = [["succeeded", "성공"], ["blocked", "정책 차단"], ["failed", "실패"]];
const total = (id) => runs.filter(([, admin]) => admin.outcome === id).length;
const lane = (parts) => {
  const node = el("div", { className: "lane" });
  for (const [className, value] of parts.filter(([, value]) => value)) {
    const band = el("i", { className });
    band.style.setProperty("--share", value / runs.length);
    node.append(band);
  }
  return node;
};
let left = runs.length;
const flow = STEPS.map(([id, name, by]) => {
  const stopped = OUTCOMES.map(([kind]) => [kind, runs.filter(([, admin]) => admin.stopped_at === id && admin.outcome === kind).length]).filter(([, value]) => value);
  const reached = left;
  left -= stopped.reduce((sum, [, value]) => sum + value, 0);
  return el("li", {},
    el("div", { className: "what" }, el("strong", { textContent: name }), el("span", { className: by === "AI" ? "by model" : "by", textContent: by })),
    lane([["pass", left], ...stopped]),
    el("div", { className: "tally" }, el("p", { className: "left", textContent: `${reached}회 도달` }),
      ...stopped.map(([kind, value]) => el("p", { className: "stops" }, outcome(kind, `${value}회 ${kind === "blocked" ? "차단" : "실패"}`)))));
});
flow.push(el("li", { className: "end" },
  el("div", { className: "what" }, el("strong", { textContent: "보고서" }), el("span", { className: "by", textContent: "코드" })),
  lane([["pass", total("succeeded")]]),
  el("div", { className: "tally" }, el("p", { className: "left", textContent: `${total("succeeded")}회 완성` }))));
byId("console").append(
  el("dl", { className: "figures" },
    el("div", {}, el("dt", { textContent: "전체 실행" }), el("dd", { textContent: runs.length })),
    ...OUTCOMES.map(([id, name]) => el("div", {}, el("dt", {}, outcome(id, name)), el("dd", { textContent: total(id) })))),
  el("ol", { className: "flow" }, ...flow));

/* 원본의 검사 기록 */
byId("origin-check").textContent = originSummary();
