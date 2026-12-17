"use strict";

const STOPPED = {
  request_invalid: ["요청 형식이 올바르지 않습니다", "기간의 순서와 업무 유형을 확인하고 다시 요청하세요. 모델은 호출하지 않았습니다."],
  policy_denied: ["허용되지 않은 업무 유형입니다", "이 화면에서는 일반 업무만 조회할 수 있습니다. 제한 업무를 빼고 다시 요청하세요. 모델은 호출하지 않았습니다."],
  tool_not_allowed: ["등록되지 않은 도구를 막았습니다", "모델이 허용 목록에 없는 도구를 쓰려고 했습니다. 도구는 실행되지 않았습니다."],
  tool_arguments_invalid: ["잘못된 도구 요청을 막았습니다", "모델이 보낸 조회 조건의 형식이 맞지 않습니다. 도구는 실행되지 않았습니다."],
  scope_mismatch: ["요청과 다른 조회를 막았습니다", "모델이 요청과 다른 기간이나 업무 유형을 조회하려고 했습니다. 도구는 실행되지 않았습니다."],
  budget_exceeded: ["호출 한도를 넘었습니다", "정해진 횟수보다 더 호출하려고 해서 실행을 끝냈습니다."],
  tool_failed: ["업무 데이터를 조회하지 못했습니다", "조회 중 오류가 났습니다. 업무가 0건이라는 뜻은 아닙니다."],
  tool_timeout: ["데이터 조회 시간이 초과됐습니다", "잠시 후 다시 요청하세요."],
  data_invalid: ["원본 데이터가 손상됐습니다", "업무 데이터의 형식이나 ID 중복을 확인하세요."],
  tool_result_invalid: ["조회 결과를 확인할 수 없습니다", "도구가 돌려준 업무와 건수가 서로 맞지 않습니다."],
  model_failed: ["모델 호출에 실패했습니다", "잠시 후 다시 요청하세요."],
  model_timeout: ["모델 응답 시간이 초과됐습니다", "잠시 후 다시 요청하세요."],
  model_refused: ["모델이 응답을 거절했습니다", "요청 내용을 바꿔 다시 시도하세요."],
  model_truncated: ["모델 응답이 중간에 끊겼습니다", "불완전한 요약은 보고서에 쓰지 않습니다. 다시 요청하세요."],
  evidence_missing: ["근거 없는 보고서를 막았습니다", "모델이 업무를 조회하지 않고 결과를 쓰려고 했습니다."],
  output_invalid: ["AI의 결과를 받아들이지 않았습니다", "정해진 형식이 아니거나, 모델이 쓸 수 없는 수치 또는 업무 ID가 들어 있습니다."],
  run_timeout: ["전체 실행 시간이 초과됐습니다", "잠시 후 다시 요청하세요."],
  internal_error: ["예상하지 못한 오류가 발생했습니다", "같은 요청으로 다시 발생하는지 확인하세요."],
};
const TOOL_STATUS = { denied: "실행 전 거부", completed: "완료", failed: "실패" };
const TASK_TYPE = { general: "일반 업무", restricted: "제한 업무" };

const form = document.getElementById("run-form");
const button = form.querySelector("button");
const greeting = document.getElementById("greeting");
const thread = document.getElementById("thread");
const recents = document.getElementById("recents");
// 서버는 실행 기록만 남기므로 보고서는 이 페이지가 열려 있는 동안만 다시 볼 수 있다.
const reports = new Map();
let current = null;

// 모델이 쓴 글을 HTML로 해석하지 않도록 항상 텍스트 노드로만 넣는다.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function idList(ids) {
  return el("ul", { className: "ids" }, ...ids.map((id) => el("li", { textContent: id })));
}

function count(label, value) {
  return el("div", {}, el("dt", { textContent: label }), el("dd", {}, String(value), el("small", { textContent: "건" })));
}

function period(source) {
  return `${source.start_date} ~ ${source.end_date}, ${source.task_types.map((type) => TASK_TYPE[type]).join("와 ")}`;
}

function withIds(className, label, ids) {
  return el("p", { className }, label, ids.length ? idList(ids) : " 없음");
}

function reportView(report) {
  return [
    el("section", { className: "confirmed" },
      el("h2", { className: "origin", textContent: "코드가 확정한 수치" }),
      el("p", { className: "period", textContent: period(report) }),
      el("dl", { className: "counts" }, count("전체", report.total_count), count("완료", report.completed_count)),
      withIds("evidence", "집계한 업무", report.evidence.task_ids)),
    el("section", { className: "unverified" },
      el("h2", { className: "origin", textContent: "AI가 쓴 요약, 사실 여부 미확인" }),
      el("blockquote", { textContent: report.summary }),
      withIds("picked", "AI가 먼저 보라고 고른 업무", report.highlighted_task_ids)),
  ];
}

function stoppedView(record) {
  const [title, detail] = STOPPED[record.error_code] ?? ["실행이 취소됐습니다", "보고서를 만들지 않았습니다."];
  return el("section", { className: "stopped" },
    el("h2", { textContent: title }),
    el("p", { textContent: detail }),
    el("p", { className: "muted" }, "오류 코드 ", el("code", { textContent: record.error_code ?? record.state })));
}

function calls(record) {
  const { model_calls_attempted: attempted, model_calls_executed: executed } = record;
  return attempted === executed ? `${executed}회` : `${executed}회 (시도 ${attempted}회)`;
}

function tools(record) {
  if (!record.tool_calls.length) return "없음";
  return record.tool_calls.map((call) => {
    const name = call.name === "unregistered" ? "등록되지 않은 도구" : call.name;
    return `${name}, ${TOOL_STATUS[call.status]}`;
  }).join(" / ");
}

function traceView(record) {
  return el("details", { className: "trace", open: record.state !== "succeeded" },
    el("summary", { textContent: "실행 과정" }),
    el("dl", {},
      el("dt", { textContent: "모델 호출" }), el("dd", { textContent: calls(record) }),
      el("dt", { textContent: "도구 호출" }), el("dd", { textContent: tools(record) }),
      el("dt", { textContent: "실행 ID" }), el("dd", { textContent: record.run_id })));
}

function forgottenView() {
  return el("section", { className: "stopped" },
    el("p", { textContent: "보고서를 만들었지만 내용은 저장하지 않았습니다. 같은 조건으로 다시 만드세요." }));
}

function show(record, saved) {
  let answer = [stoppedView(record)];
  if (record.state === "succeeded") answer = saved?.report ? reportView(saved.report) : [forgottenView()];
  const asked = saved ? [el("p", { className: "asked", textContent: `${period(saved.request)} 보고서를 만들어 주세요.` })] : [];
  thread.replaceChildren(...asked, ...answer, traceView(record));
  greeting.hidden = true;
  thread.hidden = false;
  current = record.run_id;
}

function recentItem(record) {
  const ok = record.state === "succeeded";
  const label = ok ? "보고서 생성" : (STOPPED[record.error_code]?.[0] ?? "취소됨");
  const time = new Date(record.finished_at).toLocaleTimeString("ko-KR");
  const item = el("button", { type: "button", title: label },
    el("span", { className: ok ? "label" : "label bad", textContent: label }),
    el("time", { dateTime: record.finished_at, textContent: time }));
  item.setAttribute("aria-current", String(record.run_id === current));
  item.addEventListener("click", () => {
    show(record, reports.get(record.run_id));
    markCurrent(item);
  });
  return el("li", {}, item);
}

function markCurrent(item) {
  for (const other of recents.querySelectorAll("button")) other.setAttribute("aria-current", String(other === item));
}

async function api(path, options) {
  const response = await fetch(path, options);
  if (!response.ok) throw Object.assign(new Error("HTTP error"), { status: response.status });
  return response.json();
}

async function refreshRecents() {
  const { records } = await api("/api/runs");
  recents.replaceChildren(...(records.length ? records.reverse().map(recentItem)
    : [el("li", { className: "none", textContent: "아직 실행한 기록이 없습니다." })]));
}

// 목록을 새로 받지 못해도 방금 만든 보고서를 다시 열 수 있게 직접 추가한다.
function addRecent(record) {
  recents.querySelector(".none")?.remove();
  markCurrent(null);
  recents.prepend(recentItem(record));
}

function showProblem(error) {
  // 서버가 응답하지 않으면 상태 코드가 없다.
  let title = "시연을 실행하지 못했습니다";
  let detail = "페이지를 새로고침한 뒤 다시 시도하세요.";
  if (error.status >= 500) {
    title = "시연 중 오류가 발생했습니다";
    detail = "페이지를 새로고침한 뒤 다시 시도하세요.";
  } else if (error.status) {
    title = "시연에서 처리할 수 없는 요청입니다";
    detail = "페이지를 새로고침한 뒤 다시 시도하세요.";
  }
  thread.replaceChildren(el("section", { className: "stopped" },
    el("h2", { textContent: title }),
    el("p", { textContent: detail })));
  greeting.hidden = true;
  thread.hidden = false;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const request = {
    request_id: `web-${crypto.randomUUID()}`,
    start_date: data.get("start_date"),
    end_date: data.get("end_date"),
    task_types: data.getAll("task_types"),
  };
  button.disabled = true;
  thread.setAttribute("aria-busy", "true");
  try {
    const { record, report } = await api("/api/runs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scenario: data.get("scenario"), request }),
    });
    const saved = { request, report };
    reports.set(record.run_id, saved);
    show(record, saved);
    await refreshRecents().catch(() => addRecent(record));
  } catch (error) {
    showProblem(error);
  } finally {
    button.disabled = false;
    thread.setAttribute("aria-busy", "false");
  }
});

document.getElementById("new").addEventListener("click", () => {
  current = null;
  thread.hidden = true;
  greeting.hidden = false;
  markCurrent(null);
  form.start_date.focus();
});

refreshRecents().catch(showProblem);
