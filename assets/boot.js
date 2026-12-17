"use strict";

// 원본 화면이 보내는 /api/ 요청을 브라우저 안의 시연 계층(engine.js)이 받는다.
// 원본 화면의 스크립트보다 먼저 실행해야 첫 요청부터 시연 계층이 답한다.
const demo = (() => {
  const KEY = "ai-agent-demo:runs";
  // 다른 탭에서 실행하거나 기록을 지우면 새로고침 없이 반영한다.
  const refresh = () => {
    if (typeof load === "function") load().then(() => render()).catch(() => {});
    else if (typeof refreshRecents === "function") refreshRecents().catch(() => {});
  };
  const engine = DemoEngine.install(window, { key: KEY, dataset: DATASET, origin: ORIGIN.last_check, onChange: refresh });

  // 사생활 보호 설정 등으로 저장할 수 없으면 이 탭에서만 기록하고 그 사실을 알린다.
  if (!engine.persistent) {
    for (const note of document.querySelectorAll(".side .note")) {
      note.append(" 이 브라우저는 저장을 허용하지 않아 기록이 이 탭에만 남고 새로고침하면 사라집니다.");
    }
  }

  const SAMPLE = { start_date: "2026-12-01", end_date: "2026-12-31", task_types: ["general"] };
  return {
    reset: engine.reset,
    persistent: engine.persistent,
    // 가이드가 방금 실행한 기록의 상세를 바로 열 때 쓴다. 기록은 최신순이다.
    latest(outcome) {
      const [, { records }] = engine.handle("GET", "/api/admin/runs");
      return records.find((record) => record.outcome === outcome) ?? null;
    },
    runAll() {
      for (const scenario of ["normal", "widen_scope", "unknown_tool", "made_up_counts"]) {
        const request = { ...SAMPLE, request_id: `console-${crypto.randomUUID()}` };
        engine.handle("POST", "/api/runs", JSON.stringify({ scenario, request }));
      }
    },
  };
})();
