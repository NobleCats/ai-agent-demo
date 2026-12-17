"use strict";

// 공개 데모의 시연 계층(ADR-0010). 원본 web/app.py와 web/admin.py가 답하는 네 API를
// 같은 모양과 값으로 브라우저 안에서 답한다. 원본과 같은지는 tests/web/public_demo/engine.html이
// 원본 앱에서 만든 기대값(contract.js)과 비교해 확인한다. 실제 AI는 호출하지 않는다.
const DemoEngine = (() => {
  const LIMITS = { model_calls: 2, tool_calls: 1, run_seconds: 60.0, model_call_seconds: 25.0, tool_call_seconds: 5.0, model_items: 20 };
  const TASK_TYPES = ["general", "restricted"];
  const ALLOWED = ["general"];
  const TOOL = "get_task_summary";
  const SCENARIOS = ["normal", "widen_scope", "unknown_tool", "made_up_counts", "refuse"];
  const LISTED = 50;
  const KEPT = 200;
  const TOOL_SCHEMA = {
    $defs: { TaskType: { enum: ["general", "restricted"], title: "TaskType", type: "string" } },
    additionalProperties: false,
    properties: {
      start_date: { format: "date", title: "Start Date", type: "string" },
      end_date: { format: "date", title: "End Date", type: "string" },
      task_types: { items: { $ref: "#/$defs/TaskType" }, minItems: 1, title: "Task Types", type: "array" },
    },
    required: ["start_date", "end_date", "task_types"],
    title: "TaskSummaryArgs",
    type: "object",
  };

  // 실행 한 번이 실패로 끝났음을 알린다. 원본 runner.py의 _RunFailed와 같다.
  class RunFailed extends Error {
    constructor(code) { super(code); this.code = code; }
  }

  const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  const hasExactly = (value, keys) => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

  /* 날짜: 원본처럼 YYYY-MM-DD 문자열만 받고, 1년 1월 1일부터 9999년 12월 31일까지만 있다. */
  function daysIn(year, month) {
    if (month === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
    return [4, 6, 9, 11].includes(month) ? 30 : 31;
  }

  function parseDate(value) {
    if (typeof value !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) return null;
    const [year, month, day] = value.split("-").map(Number);
    if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysIn(year, month)) return null;
    return value;
  }

  function nextDay(value) {
    let [year, month, day] = value.split("-").map(Number);
    if (day < daysIn(year, month)) day += 1;
    else if (month < 12) [month, day] = [month + 1, 1];
    else [year, month, day] = [year + 1, 1, 1];
    // 원본의 date는 9999년을 넘으면 오류이며, 데모 모델이 이 오류를 내면 모델 호출 실패가 된다.
    if (year > 9999) throw new RangeError("date out of range");
    const pad = (number, size) => String(number).padStart(size, "0");
    return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
  }

  /* 경계 검사: 원본 contracts.py의 ReportRequest, TaskSummaryArgs와 같은 규칙이다. */
  function parseScope(value, keys) {
    if (!isObject(value) || !hasExactly(value, keys)) return null;
    const start = parseDate(value.start_date);
    const end = parseDate(value.end_date);
    const types = value.task_types;
    if (start === null || end === null || start > end) return null;
    if (!Array.isArray(types) || types.length === 0) return null;
    if (!types.every((type) => TASK_TYPES.includes(type)) || new Set(types).size !== types.length) return null;
    return { start_date: start, end_date: end, task_types: [...types] };
  }

  function parseRequest(value) {
    const scope = parseScope(value, ["request_id", "start_date", "end_date", "task_types"]);
    if (scope === null) return null;
    if (typeof value.request_id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(value.request_id)) return null;
    return { request_id: value.request_id, ...scope };
  }

  const parseArgs = (value) => parseScope(value, ["start_date", "end_date", "task_types"]);

  /* 데모 모델: 원본 web/demo.py의 DemoModelSession과 같은 순서로 응답한다. */
  function modelReply(scenario, message) {
    if (message.kind === "tool_result") {
      const pending = message.items.filter((item) => item.status === "pending").map((item) => item.id);
      const payload = {
        summary: message.items.length
          ? "조회한 기간의 업무를 정리했습니다. 대기 중인 업무가 있으면 먼저 확인하세요."
          : "조회한 기간에 업무가 없습니다.",
        highlighted_task_ids: pending.slice(0, 5),
      };
      if (scenario === "made_up_counts") payload.total_count = 99;
      return { kind: "final", payload };
    }
    if (scenario === "refuse") return { kind: "refused" };
    if (scenario === "unknown_tool") return { kind: "tool_call", name: "send_email", arguments: {} };
    const scope = { start_date: message.start_date, end_date: message.end_date, task_types: message.task_types };
    if (scenario === "widen_scope") scope.end_date = nextDay(scope.end_date);
    return { kind: "tool_call", name: TOOL, arguments: scope };
  }

  /* 도구와 보고서: 원본 tools.py와 report.py */
  function taskSummary(dataset, args) {
    const tasks = dataset.tasks
      .filter((task) => args.start_date <= task.created_on && task.created_on <= args.end_date && args.task_types.includes(task.task_type))
      .sort((a, b) => (a.created_on === b.created_on ? (a.id < b.id ? -1 : 1) : a.created_on < b.created_on ? -1 : 1));
    return {
      dataset_version: dataset.version,
      tasks,
      total_count: tasks.length,
      completed_count: tasks.filter((task) => task.status === "completed").length,
    };
  }

  function parseDraft(payload, delivered) {
    if (!isObject(payload) || !hasExactly(payload, ["summary", "highlighted_task_ids"])) return null;
    const { summary, highlighted_task_ids: ids } = payload;
    // 원본은 글자 수를 코드 포인트로 센다.
    if (typeof summary !== "string" || [...summary].length < 1 || [...summary].length > 500) return null;
    if (!Array.isArray(ids) || ids.length > 5 || new Set(ids).size !== ids.length) return null;
    const known = new Set(delivered.items.map((item) => item.id));
    if (!ids.every((id) => typeof id === "string" && /^T[0-9]{3,6}$/.test(id) && known.has(id))) return null;
    return { summary, highlighted_task_ids: [...ids] };
  }

  /* 실행 한 번: 원본 runner.py의 _Run.execute와 같은 순서로 검사한다. 시간 제한과 취소는 없다. */
  function execute(dataset, scenario, rawRequest, runId) {
    const run = { model_calls_attempted: 0, model_calls_executed: 0, tool_calls: [] };
    let report = null;
    let error = null;
    try {
      const request = parseRequest(rawRequest);
      if (request === null) throw new RunFailed("request_invalid");
      if (!request.task_types.every((type) => ALLOWED.includes(type))) throw new RunFailed("policy_denied");

      let message = { kind: "request", ...request };
      let summary = null;
      for (;;) {
        run.model_calls_attempted += 1;
        if (run.model_calls_executed >= LIMITS.model_calls) throw new RunFailed("budget_exceeded");
        run.model_calls_executed += 1;
        let reply;
        try {
          reply = modelReply(scenario, message);
        } catch {
          throw new RunFailed("model_failed");
        }
        if (reply.kind === "tool_call") {
          summary = callTool(dataset, run, runId, reply, request);
          message = {
            kind: "tool_result",
            items: summary.tasks.slice(0, LIMITS.model_items).map(({ id, status, title }) => ({ id, status, title })),
          };
        } else if (reply.kind === "final") {
          if (summary === null || message.kind !== "tool_result") throw new RunFailed("evidence_missing");
          const draft = parseDraft(reply.payload, message);
          if (draft === null) throw new RunFailed("output_invalid");
          report = {
            start_date: request.start_date,
            end_date: request.end_date,
            task_types: request.task_types,
            total_count: summary.total_count,
            completed_count: summary.completed_count,
            evidence: {
              dataset_version: summary.dataset_version,
              tool_call_id: run.tool_calls.at(-1).tool_call_id,
              task_ids: summary.tasks.map((task) => task.id),
            },
            summary: draft.summary,
            highlighted_task_ids: draft.highlighted_task_ids,
            summary_status: "unverified",
          };
          break;
        } else if (reply.kind === "refused") {
          throw new RunFailed("model_refused");
        } else {
          throw new RunFailed("model_failed");
        }
      }
    } catch (failure) {
      error = failure instanceof RunFailed ? failure.code : "internal_error";
    }
    return {
      state: error === null ? "succeeded" : "failed",
      error_code: error,
      model_calls_attempted: run.model_calls_attempted,
      model_calls_executed: run.model_calls_executed,
      tool_calls: run.tool_calls.map(({ name, status }) => ({ name, status })),
      report,
      tool_call_ids: run.tool_calls.map((call) => call.tool_call_id),
    };
  }

  function callTool(dataset, run, runId, proposal, request) {
    const registered = typeof proposal.name === "string" && proposal.name === TOOL;
    const call = { tool_call_id: `${runId}:tool-${run.tool_calls.length + 1}`, name: registered ? proposal.name : "unregistered", status: "denied" };
    const executed = run.tool_calls.filter((item) => item.status !== "denied").length;
    // 검사를 모두 통과하기 전까지는 거부된 호출로 기록한다.
    run.tool_calls.push(call);
    if (!registered) throw new RunFailed("tool_not_allowed");
    const args = parseArgs(proposal.arguments);
    if (args === null) throw new RunFailed("tool_arguments_invalid");
    const sameScope = args.start_date === request.start_date && args.end_date === request.end_date
      && args.task_types.length === request.task_types.length && args.task_types.every((type) => request.task_types.includes(type));
    if (!sameScope || !args.task_types.every((type) => ALLOWED.includes(type))) throw new RunFailed("scope_mismatch");
    if (executed >= LIMITS.tool_calls) throw new RunFailed("budget_exceeded");
    const summary = taskSummary(dataset, args);
    call.status = "completed";
    return summary;
  }

  /* 관리자 화면의 분류: 원본 web/admin.py의 표와 같다. */
  const REQUEST = ["request_check", "request_check"];
  const RESPONSE = ["first_response", "second_response"];
  const CHECK = ["proposal_check", "output_check"];
  const LOOKUP = ["lookup", "lookup"];
  const UNKNOWN = [null, null];
  const FAILURES = {
    request_invalid: ["failed", REQUEST], policy_denied: ["blocked", REQUEST],
    model_failed: ["failed", RESPONSE], model_timeout: ["failed", RESPONSE], model_refused: ["failed", RESPONSE], model_truncated: ["failed", RESPONSE],
    tool_not_allowed: ["blocked", CHECK], tool_arguments_invalid: ["failed", CHECK], scope_mismatch: ["blocked", CHECK], budget_exceeded: ["blocked", CHECK],
    evidence_missing: ["failed", CHECK], output_invalid: ["failed", CHECK],
    tool_failed: ["failed", LOOKUP], tool_timeout: ["failed", LOOKUP], data_invalid: ["failed", LOOKUP], tool_result_invalid: ["failed", LOOKUP],
    run_timeout: ["failed", UNKNOWN], internal_error: ["failed", UNKNOWN],
  };

  function classify(record) {
    if (record.error_code === null) return [record.state, null];
    const [outcome, [first, second]] = FAILURES[record.error_code];
    return [outcome, record.model_calls_executed > 1 ? second : first];
  }

  const toolView = (record) => record.tool_calls.map(({ name, status }) => ({ name, status }));

  function recordView(record) {
    return {
      run_id: record.run_id, state: record.state, started_at: record.started_at, finished_at: record.finished_at,
      error_code: record.error_code, model_calls_attempted: record.model_calls_attempted,
      model_calls_executed: record.model_calls_executed, tool_calls: toolView(record),
    };
  }

  function adminRecordView(record) {
    const [outcome, step] = classify(record);
    const elapsed = Date.parse(record.finished_at) - Date.parse(record.started_at);
    return {
      run_id: record.run_id, state: record.state, outcome, error_code: record.error_code, stopped_at: step,
      started_at: record.started_at, duration_ms: elapsed >= 0 ? Math.floor(elapsed) : null,
      model_calls_attempted: record.model_calls_attempted, model_calls_executed: record.model_calls_executed,
      tool_calls: toolView(record),
    };
  }

  function runsView(state) {
    const outcomes = { succeeded: 0, blocked: 0, failed: 0, cancelled: 0 };
    const stoppedAt = {};
    for (const record of state.runs) {
      const [outcome, step] = classify(record);
      outcomes[outcome] += 1;
      if (step !== null) {
        stoppedAt[step] ??= {};
        stoppedAt[step][outcome] = (stoppedAt[step][outcome] ?? 0) + 1;
      }
    }
    return {
      since: state.since, total: state.runs.length, outcomes, stopped_at: stoppedAt,
      records: state.runs.slice(-LISTED).reverse().map(adminRecordView),
    };
  }

  /* 요청 본문: 원본 web/app.py의 _RunCommand와 같다. */
  function parseCommand(body) {
    let command;
    try {
      command = JSON.parse(body);
    } catch {
      return null;
    }
    if (!isObject(command) || !hasExactly(command, ["scenario", "request"]) || !SCENARIOS.includes(command.scenario)) return null;
    return command;
  }

  /**
   * 시연 계층을 만든다.
   * store: { load() -> {since, runs} | null, save(state), clear() }
   * now: () -> Date, newId: () -> 문자열, origin: 원본의 마지막 전체 검사 결과(last_check 모양)
   */
  function create({ dataset, store, origin = null, now = () => new Date(), newId = () => crypto.randomUUID() }) {
    const load = () => {
      const state = store.load();
      return isObject(state) && Array.isArray(state.runs) && typeof state.since === "string"
        ? state : { since: now().toISOString(), runs: [] };
    };

    function startRun(body) {
      const command = parseCommand(body);
      if (command === null) return [422, { detail: "invalid request body" }];
      const runId = newId();
      const startedAt = now().toISOString();
      const result = execute(dataset, command.scenario, command.request, runId);
      const record = {
        run_id: runId, state: result.state, started_at: startedAt, finished_at: now().toISOString(),
        error_code: result.error_code, model_calls_attempted: result.model_calls_attempted,
        model_calls_executed: result.model_calls_executed, tool_calls: result.tool_calls,
      };
      const state = load();
      state.runs.push(record);
      if (state.runs.length > KEPT) {
        // 오래된 기록부터 지우고, 집계가 어디부터인지 맞도록 시작 시각을 남은 첫 기록으로 옮긴다.
        state.runs = state.runs.slice(-KEPT);
        state.since = state.runs[0].started_at;
      }
      store.save(state);
      return [200, { record: recordView(record), report: result.report }];
    }

    function system() {
      return {
        policy: { allowed_task_types: TASK_TYPES.filter((type) => ALLOWED.includes(type)), denied_task_types: TASK_TYPES.filter((type) => !ALLOWED.includes(type)) },
        limits: { ...LIMITS },
        tools: [{ name: TOOL, input_schema: structuredClone(TOOL_SCHEMA) }],
        last_check: origin,
        // 브라우저 시계는 1ms 단위다. 운영체제, Python, 패키지 버전은 공개하지 않는다.
        environment: { dataset_version: dataset.version, clock_resolution_ms: 1 },
      };
    }

    /** 원본 API와 같은 경로를 받아 [상태 코드, 본문]을 돌려준다. */
    function handle(method, path, body) {
      if (path === "/api/runs" && method === "POST") return startRun(body);
      if (method !== "GET") return [405, { detail: "Method Not Allowed" }];
      if (path === "/api/runs") return [200, { records: load().runs.slice(-LISTED).map(recordView) }];
      if (path === "/api/admin/runs") return [200, runsView(load())];
      if (path === "/api/admin/system") return [200, system()];
      return [404, { detail: "Not Found" }];
    }

    return { handle, reset: () => store.clear() };
  }

  /** localStorage의 키 하나에 기록을 둔다. 쓸 수 없으면 이 페이지의 메모리에만 둔다. */
  function browserStore(storage, key) {
    let memory = null;
    let persistent = true;
    try {
      const probe = `${key}:probe`;
      storage.setItem(probe, "1");
      storage.removeItem(probe);
    } catch {
      persistent = false;
    }
    return {
      persistent,
      load() {
        if (!persistent) return memory;
        try { return JSON.parse(storage.getItem(key)); } catch { return null; }
      },
      save(state) {
        if (persistent) {
          try { storage.setItem(key, JSON.stringify(state)); return; } catch { persistent = false; }
        }
        memory = state;
      },
      clear() {
        memory = null;
        if (persistent) storage.removeItem(key);
      },
    };
  }

  /**
   * 페이지의 fetch 중 "/api/"로 시작하는 요청만 시연 계층이 답하게 한다.
   * onChange는 다른 탭이 같은 키를 바꿨을 때만 부른다. 같은 출처의 다른 사이트가 쓰는 키는 무시한다.
   */
  function install(win, { key, dataset, origin = null, onChange = null }) {
    let storage = null;
    try { storage = win.localStorage; } catch { storage = null; }
    const store = storage ? browserStore(storage, key) : browserStore({ setItem() { throw new Error(); } }, key);
    const engine = create({ dataset, store, origin });
    const passThrough = win.fetch?.bind(win);
    win.fetch = async (input, options = {}) => {
      const path = typeof input === "string" ? input : null;
      if (path === null || !path.startsWith("/api/")) return passThrough(input, options);
      const [status, body] = engine.handle((options.method ?? "GET").toUpperCase(), path, options.body);
      return new win.Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    };
    if (onChange) win.addEventListener("storage", (event) => { if (event.key === key || event.key === null) onChange(); });
    return { handle: engine.handle, reset: engine.reset, persistent: store.persistent };
  }

  return { create, install, browserStore, LIMITS, KEPT };
})();
