"use strict";

// 실행기가 일하는 순서다. 서버의 stopped_at 값과 이름이 같다.
const STEPS = [
  { id: "request_check", name: "요청 검사", by: "code", does: "형식과 업무 유형" },
  { id: "first_response", name: "AI의 조회 제안", by: "model", does: "무엇을 조회할지" },
  { id: "proposal_check", name: "제안 검사", by: "code", does: "도구, 인자, 범위" },
  { id: "lookup", name: "업무 조회", by: "code", does: "읽기, 결과 재확인" },
  { id: "second_response", name: "AI의 요약 작성", by: "model", does: "글과 우선순위" },
  { id: "output_check", name: "결과 검사", by: "code", does: "형식과 업무 ID" },
];
const OUTCOMES = { succeeded: "성공", blocked: "정책 차단", failed: "실패", cancelled: "취소" };
const STATUS = {
  implemented: "구현",
  verified: "검사 통과",
  not_tested: "NOT RUN",
  not_connected: "연결 안 함",
  not_implemented: "구현 안 함",
};
const ERRORS = {
  request_invalid: ["요청 형식이 올바르지 않음", "필수 값이 없거나 기간의 순서, 업무 유형이 규칙에 맞지 않습니다."],
  policy_denied: ["허용하지 않은 업무 유형", "요청에 정책이 허용하지 않은 업무 유형이 있습니다. 모델은 호출하지 않았습니다."],
  tool_not_allowed: ["등록되지 않은 도구", "모델이 허용 목록에 없는 도구를 쓰려고 했습니다. 도구 이름은 모델이 만든 글이라 기록하지 않습니다."],
  tool_arguments_invalid: ["도구 인자 형식 오류", "모델이 보낸 조회 조건의 형식이 맞지 않습니다."],
  scope_mismatch: ["요청과 다른 조회 범위", "모델이 요청과 다른 기간이나 업무 유형을 조회하려고 했습니다."],
  budget_exceeded: ["호출 한도 초과", "모델이나 도구를 정해진 횟수보다 더 호출하려고 했습니다."],
  tool_failed: ["조회 실패", "업무 데이터를 읽는 중에 오류가 났습니다."],
  tool_timeout: ["조회 시간 초과", "도구 호출이 제한 시간 안에 끝나지 않았습니다."],
  data_invalid: ["원본 데이터 손상", "업무 데이터의 형식이 잘못됐거나 ID가 중복됐습니다."],
  tool_result_invalid: ["조회 결과 불일치", "도구가 돌려준 업무와 건수, 범위가 서로 맞지 않습니다."],
  model_failed: ["모델 호출 실패", "모델 세션을 만들거나 호출하는 중에 오류가 났습니다."],
  model_timeout: ["모델 응답 시간 초과", "모델 호출이 제한 시간 안에 끝나지 않았습니다."],
  model_refused: ["모델의 응답 거절", "모델이 요청을 거절했습니다."],
  model_truncated: ["모델 응답 잘림", "모델의 응답이 중간에 끊겼습니다."],
  evidence_missing: ["조회 없이 결과 작성", "모델이 업무를 조회하지 않고 최종 결과를 내려고 했습니다."],
  output_invalid: ["모델 결과 거부", "형식이 맞지 않거나, 모델이 쓸 수 없는 수치 또는 업무 ID가 들어 있습니다."],
  run_timeout: ["전체 실행 시간 초과", "실행 전체가 제한 시간 안에 끝나지 않았습니다."],
  internal_error: ["예상하지 못한 오류", "정해진 오류로 분류되지 않았습니다. 같은 요청으로 다시 발생하는지 확인하세요."],
};
const TOOL_STATUS = { denied: "실행 전 거부", completed: "완료", failed: "실패" };
const TASK_TYPE = { general: "일반 업무", restricted: "제한 업무" };
const FIELD = {
  start_date: "조회 시작일. 이 날짜를 포함합니다.",
  end_date: "조회 종료일. 이 날짜를 포함하며 시작일보다 빠를 수 없습니다.",
  task_types: "조회할 업무 유형. 같은 값을 두 번 쓸 수 없습니다.",
};

const view = document.getElementById("view");
const menu = document.getElementById("menu");
let data = null;
let filter = "all";

// 값을 HTML로 해석하지 않도록 항상 텍스트 노드로만 넣는다.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const code = (text) => el("code", { textContent: text });
const status = (id) => el("span", { className: `status ${id}`, textContent: STATUS[id] });
const none = (text = "해당 없음") => el("span", { className: "na", textContent: text });
const outcome = (id, text = OUTCOMES[id]) => el("span", { className: `outcome ${id}`, textContent: text });
const noted = (main, note) => [main, el("small", { textContent: note })];
const moment = (iso) => new Date(iso).toLocaleString("ko-KR", { dateStyle: "medium", timeStyle: "short" });

// 서버를 여러 날 켜 두면 시각만으로는 언제인지 알 수 없다.
function clock(iso) {
  const date = new Date(iso);
  const today = date.toDateString() === new Date().toDateString();
  return today ? date.toLocaleTimeString("ko-KR") : date.toLocaleString("ko-KR", { dateStyle: "short", timeStyle: "medium" });
}

// 일부인데 0%나 100%로 보이지 않게 한다.
function share(part, whole) {
  const percent = Math.round((part / whole) * 100);
  return `${part && part < whole ? Math.min(99, Math.max(1, percent)) : percent}%`;
}

function link(href, text, className = "") {
  return el("a", { href, className, textContent: text });
}

function table(className, columns, rows) {
  const head = el("thead", {}, el("tr", {}, ...columns.map((name) => el("th", { scope: "col", textContent: name }))));
  const body = rows.map((cells) => el("tr", {}, ...cells.map((cell, index) => {
    const node = el(index ? "td" : "th", {}, ...[cell].flat());
    if (index) node.dataset.label = columns[index];
    else node.scope = "row";
    return node;
  })));
  return el("table", { className: `table ${className}` }, head, el("tbody", {}, ...body));
}

function block(title, about, ...children) {
  return el("section", { className: "block" },
    el("h2", { textContent: title }),
    ...(about ? [el("p", { className: "about", textContent: about })] : []),
    ...children);
}

function page(title, lead, ...children) {
  const refresh = el("button", { type: "button", className: "quiet", textContent: "새로고침" });
  refresh.addEventListener("click", reload);
  return [
    el("header", { className: "head" },
      el("h1", { textContent: title, tabIndex: -1 }),
      el("p", { className: "asof" }, `${clock(data.loadedAt)} 기준`, refresh)),
    el("p", { className: "lead", textContent: lead }),
    ...children,
  ];
}

function spec(...pairs) {
  return el("dl", { className: "spec" }, ...pairs.flatMap(([term, ...value]) =>
    [el("dt", { textContent: term }), el("dd", {}, ...value)]));
}

const rules = (...items) => el("ul", { className: "rules" }, ...items.map((item) => el("li", {}, ...[item].flat())));

function duration(ms) {
  if (ms === null) return "알 수 없음";
  const resolution = data.system.environment.clock_resolution_ms;
  // 시계가 구분할 수 있는 간격보다 짧으면 측정한 값이 아니라 상한만 말할 수 있다.
  if (ms < resolution) return `${Math.ceil(resolution)}ms 미만`;
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}초`;
}

const reason = (record) => ERRORS[record.error_code]?.[0] ?? "";

/* Overview */

function figures({ total, outcomes }) {
  const figure = (term, value, note) => el("div", {},
    el("dt", {}, term),
    el("dd", {}, String(value), ...(note ? [el("small", { textContent: note })] : [])));
  const parts = Object.entries(outcomes);
  const split = el("div", { className: "split", ariaHidden: "true" });
  for (const [id, count] of parts.filter(([, count]) => count)) {
    const part = el("i", { className: id });
    part.style.flexGrow = count;
    split.append(part);
  }
  return [
    el("dl", { className: "figures" },
      figure("전체 실행", total),
      ...parts.map(([id, count]) => figure(outcome(id), count, total ? share(count, total) : ""))),
    ...(total ? [split] : []),
  ];
}

function flow(runs) {
  const stops = (id) => Object.entries(runs.stopped_at[id] ?? {});
  const known = runs.outcomes.succeeded + STEPS.flatMap(({ id }) => stops(id)).reduce((sum, [, count]) => sum + count, 0);
  const lane = (parts) => {
    const node = el("div", { className: known ? "lane" : "lane idle" });
    for (const [className, count] of parts.filter(([, count]) => count)) {
      const band = el("i", { className });
      band.style.setProperty("--share", count / known);
      node.append(band);
    }
    return node;
  };
  let left = known;
  const steps = STEPS.map(({ id, name, by, does }) => {
    const stopped = stops(id);
    const reached = left;
    left -= stopped.reduce((sum, [, count]) => sum + count, 0);
    return el("li", {},
      el("div", { className: "what" },
        el("strong", { textContent: name }),
        el("span", { textContent: does }),
        el("span", { className: `by ${by}`, textContent: by === "model" ? "AI" : "코드" })),
      lane([["pass", left], ...stopped]),
      el("div", { className: "tally" },
        el("p", { className: "left", textContent: `${reached}회 도달` }),
        ...stopped.map(([kind, count]) => el("p", { className: "stops" }, outcome(kind, `${count}회 ${kind === "blocked" ? "차단" : "실패"}`)))));
  });
  const end = el("li", { className: "end" },
    el("div", { className: "what" }, el("strong", { textContent: "보고서" }), el("span", { textContent: "수치는 코드가 확정" }), el("span", { className: "by code", textContent: "코드" })),
    lane([["pass", runs.outcomes.succeeded]]),
    el("div", { className: "tally" }, el("p", { className: "left", textContent: `${runs.outcomes.succeeded}회 완성` })));
  const unknown = runs.total - known;
  return [
    el("ol", { className: known ? "flow" : "flow idle" }, ...steps, end),
    ...(unknown ? [el("p", { className: "aside", textContent: `취소, 전체 시간 초과 등으로 끝난 ${unknown}회는 멈춘 단계가 기록에 없어 흐름에서 뺐습니다.` })] : []),
  ];
}

function runTable(records, columns = []) {
  const extra = {
    "모델 호출": (record) => `${record.model_calls_executed}회`,
    "도구 호출": (record) => `${record.tool_calls.filter((call) => call.status !== "denied").length}회`,
    "소요 시간": (record) => duration(record.duration_ms),
  };
  const node = table("runs", ["시각", "결과", "멈춘 이유", ...columns], records.map((record) => [
    link(`#executions/${record.run_id}`, clock(record.started_at)),
    outcome(record.outcome),
    reason(record) || none("없음"),
    ...columns.map((name) => extra[name](record)),
  ]));
  node.querySelectorAll("tbody tr").forEach((row, index) => { row.dataset.run = records[index].run_id; });
  for (const [index] of columns.entries()) {
    for (const cell of node.querySelectorAll(`tr > :nth-child(${index + 4})`)) cell.classList.add("num", "optional");
  }
  return node;
}

// 마지막 검사 결과가 있고 그 뒤로 코드가 바뀌지 않았을 때만 Verified로 표시한다.
function tested(suite) {
  const check = data.system.last_check;
  return status(check?.current && check.suites[suite] ? "verified" : "not_tested");
}

function overview() {
  const { runs, system } = data;
  const lead = `${clock(runs.since)}부터 이 브라우저에 남긴 기록입니다.${runs.total ? " AI의 행동은 시연하는 사람이 고르므로 이 비율은 실제 AI의 성능이 아닙니다." : ""}`;
  const more = (title, href, text) => el("header", {}, el("h2", { textContent: title }), link(href, text, "more"));
  return page("Overview", lead,
    ...figures(runs),
    block("실행 흐름", "띠의 굵기는 남은 실행 수입니다. 각 단계에서 멈춘 실행은 그 자리에 색으로 표시합니다.", ...flow(runs)),
    el("section", { className: "block" }, more("최근 실행", "#executions", "실행 기록 모두 보기"),
      runs.records.length ? runTable(runs.records.slice(0, 5)) : emptyRuns()),
    el("section", { className: "block" }, more("시스템 구성", "#evaluation", "검증 상태 자세히 보기"),
      el("p", { className: "about", textContent: SCOPE_NOTE }),
      components()));
}

/* Executions */

function executions(selected) {
  const { runs } = data;
  const listed = runs.records.length;
  const scope = runs.total > listed ? `전체 ${runs.total}회 중 최근 ${listed}회` : `이 브라우저에서 실행한 ${listed}회`;
  const lead = `${scope}의 기록입니다. 요청한 기간, 모델의 응답, 보고서 내용은 기록하지 않으므로 여기서 볼 수 없습니다.`;
  if (!runs.total) return page("Executions", "최근 50회까지 보여 줍니다.", emptyRuns());
  const results = el("div");
  const counts = { all: runs.records.length };
  for (const id of Object.keys(OUTCOMES)) counts[id] = runs.records.filter((record) => record.outcome === id).length;
  const draw = () => {
    const records = runs.records.filter((record) => filter === "all" || record.outcome === filter);
    results.replaceChildren(records.length
      ? runTable(records, ["모델 호출", "도구 호출", "소요 시간"])
      : el("p", { className: "notice muted", textContent: `결과가 "${OUTCOMES[filter]}"인 실행이 없습니다.` }));
    markRow(selected);
  };
  const filters = el("fieldset", { className: "filters" }, ...Object.entries({ all: "전체", ...OUTCOMES }).map(([id, name]) => {
    const input = el("input", { type: "radio", name: "outcome", value: id, checked: id === filter });
    input.addEventListener("change", () => { filter = id; draw(); });
    return el("label", { className: "chip" }, input, el("span", {}, name, el("b", { textContent: counts[id] })));
  }));
  filters.prepend(el("legend", { className: "skip", textContent: "결과로 거르기" }));
  draw();
  const pair = el("div", { className: "pair" }, el("div", { className: "list" }, filters, results));
  const record = runs.records.find((item) => item.run_id === selected);
  if (selected) {
    pair.classList.add("open");
    pair.append(record ? detail(record) : missing());
  }
  return page("Executions", lead, pair);
}

function markRow(selected) {
  for (const row of view.querySelectorAll("[data-run]")) row.ariaCurrent = String(row.dataset.run === selected);
}

function missing() {
  return el("section", { className: "detail" }, link("#executions", "목록으로", "more back"),
    el("h2", { textContent: "기록을 찾을 수 없습니다", tabIndex: -1 }),
    el("p", { className: "muted", textContent: "기록을 지웠거나 최근 50회에서 밀려난 실행입니다." }));
}

function path(record) {
  const stop = STEPS.findIndex(({ id }) => id === record.stopped_at);
  if (record.outcome !== "succeeded" && stop < 0) {
    return el("p", { className: "muted", textContent: "멈춘 단계는 기록에 없습니다. 아래 호출 횟수로만 짐작할 수 있습니다." });
  }
  return el("ol", { className: "path" }, ...STEPS.map(({ name }, index) => {
    const [state, label] = stop < 0 || index < stop ? ["passed", "통과"] : index === stop ? ["stopped-here", "여기서 멈춤"] : ["unreached", "실행 안 됨"];
    return el("li", { className: `${state} ${record.outcome}` }, el("span", { textContent: name }), el("small", { textContent: label }));
  }));
}

function detail(record) {
  const [title, cause] = ERRORS[record.error_code] ?? (record.outcome === "succeeded"
    ? ["보고서를 만들었습니다", "모든 검사를 통과했습니다. 요약이 사실인지는 확인하지 않습니다."]
    : ["실행이 취소됐습니다", "호출한 쪽에서 실행을 취소했습니다."]);
  const { model_calls_attempted: attempted, model_calls_executed: executed } = record;
  const calls = record.tool_calls.map((call) =>
    `${call.name === "unregistered" ? "등록되지 않은 도구" : call.name}, ${TOOL_STATUS[call.status]}`);
  return el("section", { className: "detail" },
    link("#executions", "목록으로", "more back"),
    el("p", {}, outcome(record.outcome)),
    el("h2", { textContent: title, tabIndex: -1 }),
    el("p", { className: "muted", textContent: cause }),
    path(record),
    spec(
      ...(record.error_code ? [["오류 코드", code(record.error_code)]] : []),
      ["모델 호출", attempted === executed ? `${executed}회` : `${executed}회 (시도 ${attempted}회)`],
      ["도구 호출", calls.join(" / ") || "없음"],
      ["시작", clock(record.started_at)],
      ["소요 시간", duration(record.duration_ms)],
      ["실행 ID", code(record.run_id)]));
}

/* Agents, Tools, Policies */

function limits() {
  const { limits: value } = data.system;
  return table("", ["제한", "값", "넘으면"], [
    ["모델 호출", `${value.model_calls}회`, code("budget_exceeded")],
    ["도구 호출", `${value.tool_calls}회`, code("budget_exceeded")],
    ["실패한 호출의 재시도", "하지 않음", "바로 끝냄"],
    ["모델 호출 한 번", `${value.model_call_seconds}초`, code("model_timeout")],
    ["도구 호출 한 번", `${value.tool_call_seconds}초`, code("tool_timeout")],
    ["실행 전체", `${value.run_seconds}초`, code("run_timeout")],
    ["모델에 전달하는 업무", `${value.model_items}개`, "앞에서부터 잘라서 전달"],
  ]);
}

function agents() {
  const { tools, policy, limits: value } = data.system;
  return page("Agents", "등록된 Agent는 1개입니다. Agent는 코드로만 추가할 수 있습니다.",
    block("업무 보고서 Agent", "기간과 업무 유형을 받아 업무를 조회하고, 코드가 센 수치와 모델이 쓴 짧은 요약으로 보고서를 만듭니다.",
      spec(
        ["하는 일", "전체 건수와 완료 건수 집계, 요약 작성, 먼저 볼 업무 최대 5개 선택"],
        ["하지 않는 일", "업무 수정, 메시지 발송, 파일과 네트워크 접근"],
        ["실행기", "정해진 순서와 횟수 안에서만 동작하는 자체 실행기 ", code("agent_starter.runner")],
        ["모델", "시연용 Fake 모델. 사람이 고른 행동을 그대로 따라 하며 외부로 아무것도 보내지 않습니다."],
        ["사용하는 도구", ...tools.flatMap(({ name }, index) => [index ? ", " : "", code(name)])],
        ["조회할 수 있는 업무", policy.allowed_task_types.map((type) => TASK_TYPE[type]).join(", ")],
        ["실행 제한", `모델 ${value.model_calls}회, 도구 ${value.tool_calls}회, 전체 ${value.run_seconds}초 `, link("#policies", "정책 모두 보기", "more")])));
}

function typeName(schema) {
  if (schema.format === "date") return "날짜 (YYYY-MM-DD)";
  if (schema.type === "array") return `목록, ${schema.minItems}개 이상`;
  return schema.type;
}

function toolsPage() {
  const { tools, limits: value } = data.system;
  return page("Tools & MCP", "Agent가 쓸 수 있는 도구와, 같은 도구를 다른 앱에 제공하는 MCP 서버입니다.",
    ...tools.map(({ name, input_schema: schema }) => el("section", { className: "block" },
      el("h2", {}, code(name)),
      el("p", { className: "about", textContent: "기간과 유형에 맞는 업무를 찾아 전체 건수, 완료 건수, 업무 목록을 돌려줍니다." }),
      spec(["권한", "읽기 전용. 업무를 만들거나 바꾸거나 지울 수 없습니다."]),
      table("", ["입력", "형식", "규칙"], Object.entries(schema.properties).map(([field, property]) =>
        [code(field), typeName(property), FIELD[field]])),
      el("p", { className: "aside", textContent: "세 값은 모두 필요하며, 정의하지 않은 값이 있으면 거부합니다." }))),
    el("section", { className: "block" },
      el("header", {}, el("h2", { textContent: "MCP 서버" })),
      el("p", { className: "about", textContent: "Claude 같은 앱이 위의 도구를 직접 쓰게 하는 별도 프로그램입니다. 원본 프로젝트에 구현했으며 이 웹사이트에서는 동작하지 않습니다." }),
      spec(
        ["구현", status("implemented")],
        ["외부 앱 연결", status("not_connected"), el("small", { textContent: "실제 앱에 연결해 본 적이 없습니다." })],
        ["통신 방식", "표준 입출력(stdio). 포트를 열지 않습니다."],
        ["실행 명령", code("python -m agent_starter.mcp_server")],
        ["제공하는 도구", code("get_task_summary")])),
    block("MCP로 쓸 때 달라지는 점", "모델과 실행 순서를 앱이 정하므로 일부 통제가 적용되지 않습니다.",
      table("", ["통제", "원본 실행기", "MCP 서버"], [
        ["허용한 업무 유형만 조회", "적용", "적용"],
        ["조회 결과 재확인", "적용", "적용"],
        ["조회 한 번의 제한 시간", `${value.tool_call_seconds}초`, `${value.tool_call_seconds}초`],
        ["모델과 도구의 호출 횟수", "적용", "적용 안 됨"],
        ["요청과 조회 범위의 일치", "적용", "적용 안 됨"],
        ["최종 답변 검사", "적용", "적용 안 됨"],
        ["실행 기록", "남김", "남기지 않음"],
      ])));
}

function policies() {
  const { policy, tools } = data.system;
  return page("Policies", "원본 실행기에 적용한 정책입니다. 이 웹사이트는 같은 규칙을 시연용으로 재현하며 실제 보안 기능이 아닙니다.",
    block("업무 유형", "", table("", ["유형", "조회", "요청하면"], [
      ...policy.allowed_task_types.map((type) => [noted(TASK_TYPE[type], type), "허용", "모델을 호출하고 조회합니다"]),
      ...policy.denied_task_types.map((type) => [noted(TASK_TYPE[type], type), "거부", [code("policy_denied"), " 모델을 호출하지 않습니다"]]),
    ])),
    block("허용한 도구", "이 목록에 없는 도구는 이름과 관계없이 실행하지 않습니다.",
      rules(...tools.map(({ name }) => [code(name), ", 읽기 전용"]))),
    block("실행 제한", "코드에서 값을 낮출 수는 있지만 이보다 높일 수는 없습니다.", limits()),
    block("데이터 접근", "", rules(
      "요청한 기간과 유형에 정확히 일치하는 조회만 실행합니다. 더 좁은 조회도 거부합니다.",
      "프로그램에 들어 있는 합성 데이터만 읽습니다. 다른 파일, 네트워크, 데이터베이스에는 접근하지 않습니다.",
      "업무 제목에 적힌 지시를 모델이 따르더라도 권한과 호출 한도는 바뀌지 않습니다.",
      "요청 내용, 업무 제목, 모델의 응답은 실행 기록에 남기지 않습니다.")));
}

/* Evaluation, Settings */

/* 화면 전환 */

const PAGES = { overview, executions, agents, tools: toolsPage, policies, evaluation, settings };

function render({ focus = false } = {}) {
  const [name, selected] = location.hash.slice(1).split("/");
  const current = Object.hasOwn(PAGES, name) ? name : "overview";
  view.replaceChildren(...PAGES[current](selected));
  markRow(selected);
  for (const item of menu.querySelectorAll("a")) {
    if (item.hash === `#${current}`) {
      item.setAttribute("aria-current", "page");
      item.scrollIntoView({ block: "nearest", inline: "nearest" });
    } else item.removeAttribute("aria-current");
  }
  document.title = `${view.querySelector("h1").textContent} | Agent Console`;
  if (focus) (view.querySelector(".detail h2") ?? view.querySelector("h1")).focus({ preventScroll: Boolean(selected) });
}

function showProblem(error) {
  // 서버가 응답하지 않으면 상태 코드가 없다.
  const answered = Boolean(error.status);
  const retry = el("button", { type: "button", className: "quiet", textContent: "다시 시도" });
  retry.addEventListener("click", () => reload());
  // 오래된 값을 지금 값으로 오해하지 않도록 남겨 두지 않는다.
  data = null;
  view.replaceChildren(el("section", { className: "notice", role: "alert" },
    el("h1", { textContent: answered ? "시연 중 오류가 발생했습니다" : "기록을 읽지 못했습니다" }),
    el("p", { textContent: answered
      ? "페이지를 새로고침한 뒤 다시 시도하세요."
      : "페이지를 새로고침한 뒤 다시 시도하세요." }),
    retry));
}

async function api(path) {
  const response = await fetch(path);
  if (!response.ok) throw Object.assign(new Error("HTTP error"), { status: response.status });
  return response.json();
}

async function load() {
  const [runs, system] = await Promise.all([api("/api/admin/runs"), api("/api/admin/system")]);
  data = { runs, system, loadedAt: new Date() };
}

// 화면을 다시 그리면 누른 버튼이 사라지므로 초점을 같은 버튼으로 돌려준다.
function reload() {
  load().then(() => {
    render();
    view.querySelector(".asof button").focus();
  }).catch(showProblem);
}

window.addEventListener("hashchange", () => {
  if (location.hash === "#main") return;
  const show = () => {
    render({ focus: true });
    if (!location.hash.includes("/")) scrollTo(0, 0);
  };
  if (data) show();
  else load().then(show).catch(showProblem);
});

load().then(() => render()).catch(showProblem);
