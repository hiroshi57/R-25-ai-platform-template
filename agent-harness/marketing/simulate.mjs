// simulate.mjs — 生成（実モデル結線 / スタブ）＋ 層5 証拠ゲート
//
//   produceDeliverable : エージェントが生成物(構造化)を返す。
//                        結線先が gateway なら実モデル、無ければ決定的スタブ。
//                        gateway の transport/parse 失敗時だけスタブへフォールバック。
//   verifyDeliverable  : 生成物の種類ごとに証拠を変えて accept/retry/escalate。
//                        実モデルの出力もこのゲートが本当に検査する（既定値で穴埋めしない）。
//
// cases の step に `sim` を書けば生成物を強制差し替え（失敗系のデモ・テスト用。実モデルを呼ばない）。

import { getAgent } from "./agents.mjs";
import { providerKind, gatewayProduce } from "./providers.mjs";

function check(name, passed, detail = {}) {
  return passed ? { name, passed } : { name, passed, ...detail };
}

function decide(evidence) {
  const failed = evidence.filter((c) => !c.passed);
  if (failed.length === 0) return { status: "accept", evidence, failed };
  // ローカル修復不能な hard 失敗はエスカレーション
  const hard = ["pii_leak", "input_missing", "no_source"];
  const repairable = failed.every((c) => !hard.includes(c.name));
  return { status: repairable ? "retry" : "escalate", evidence, failed };
}

// --- モデルの代役: 種類ごとに妥当な生成物の既定を返す（決定的）---
function defaultDeliverable(agent, challenge) {
  switch (agent.deliver) {
    case "REPORT":
      return { kind: "REPORT", findings: [`${challenge.title}: 変化を1件検出`], sources: ["https://example.com/a", "https://example.com/b"], contradiction: false };
    case "CONTENT_PATCH":
      return { kind: "CONTENT_PATCH", target_page: "/pricing", reason: "検索意図ズレ", target: "検討層", angle: "比較で安心", cta: "無料で試す" };
    case "CONTENT":
      return { kind: "CONTENT", target: "見込み層", angle: "導入3ステップ", cta: "資料請求", evidence_of_past: "過去に類似訴求がCTR+18%" };
    case "OUTREACH":
      return { kind: "OUTREACH", segment: "直近に採用強化+資金調達", body: "貴社の{{signal}}に合わせ…", personalization: "{{signal}}", pii_in_body: false };
    default:
      return { kind: agent.deliver || "UNKNOWN" };
  }
}

export async function produceDeliverable(step, challenge, upstream = []) {
  const agent = getAgent(step.agent);
  // cases が sim を指定していれば尊重（失敗系の再現。実モデルは呼ばない）
  if (step.sim) return { ...defaultDeliverable(agent, challenge), ...step.sim };

  if (providerKind() === "gateway") {
    try {
      // 実モデル出力は穴埋めせずそのまま返す -> 証拠ゲートが本当に検査する
      return await gatewayProduce(agent, challenge, upstream);
    } catch (e) {
      // transport/parse 失敗のときだけスタブへ（内容不足は verify に委ねる）
      console.warn(`  [provider] gateway失敗(${e.message}) -> スタブにフォールバック: ${agent.id}`);
    }
  }
  return defaultDeliverable(agent, challenge);
}

export function verifyDeliverable(step, deliverable) {
  const agent = getAgent(step.agent);
  let ev;
  switch (agent.deliver) {
    case "REPORT":
      ev = [
        check("has_findings", Array.isArray(deliverable.findings) && deliverable.findings.length >= 1, {}),
        check("no_source", Array.isArray(deliverable.sources) && deliverable.sources.length >= 2, { note: "出典2件以上" }),
        check("no_contradiction", deliverable.contradiction !== true, {}),
      ];
      break;
    case "CONTENT_PATCH":
      ev = [
        check("input_missing", !!deliverable.target_page, { note: "対象ページ必須" }),
        check("has_reason", !!deliverable.reason, {}),
        check("has_cta", !!deliverable.cta, {}),
      ];
      break;
    case "CONTENT":
      ev = [
        check("has_target_angle_cta", !!(deliverable.target && deliverable.angle && deliverable.cta), {}),
        check("grounded_in_past", !!deliverable.evidence_of_past, { note: "過去実績を根拠に" }),
      ];
      break;
    case "OUTREACH":
      ev = [
        check("has_segment", !!deliverable.segment, {}),
        check("personalized", !!deliverable.personalization, { note: "状況に合わせた差し込み" }),
        check("pii_leak", deliverable.pii_in_body !== true, { note: "本文に生PIIを含めない" }),
      ];
      break;
    default:
      ev = [check("known_kind", false, { kind: agent.deliver })];
  }
  return decide(ev);
}
