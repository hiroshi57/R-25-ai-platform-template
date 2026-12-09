// marketing.test.mjs — マーケ層の配線をテストする（node --test）
import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyChallenge } from "../marketing/challenge.mjs";
import { composeProcess } from "../marketing/compose.mjs";
import { runChallenge } from "../marketing/run.mjs";
import { verifyDeliverable, produceDeliverable } from "../marketing/simulate.mjs";
import { providerKind, buildPrompt } from "../marketing/providers.mjs";
import { getAgent } from "../marketing/agents.mjs";

test("分類: 流入低下は multi（分析→SEO→制作）", () => {
  const cls = classifyChallenge({ id: "x", title: "オーガニック流入が下落", goal: "回復", tags: ["流入", "下落"] });
  assert.equal(cls.type, "TRAFFIC_DECLINE");
  assert.equal(cls.mode, "multi");
  assert.deepEqual(cls.needed, ["analytics_readout", "seo_geo", "content_creative"]);
});

test("分類: SNS認知は single（制作のみ）", () => {
  const cls = classifyChallenge({ id: "x", title: "SNSの認知を増やす", goal: "認知", tags: ["認知", "sns"] });
  assert.equal(cls.mode, "single");
  assert.deepEqual(cls.needed, ["content_creative"]);
});

test("分類: outreach を含む課題は risk=high", () => {
  const cls = classifyChallenge({ id: "x", title: "リード獲得", goal: "商談増", tags: ["リード", "アウトリーチ"] });
  assert.equal(cls.risk, "high");
  assert.ok(cls.needed.includes("outreach"));
});

test("編成: 送信を持つ step に承認ポイントが差し込まれる", () => {
  const challenge = { id: "lead", title: "リード獲得", goal: "商談", tags: ["リード", "アウトリーチ"] };
  const process = composeProcess(classifyChallenge(challenge), challenge);
  const sendGate = process.approvals.find((a) => a.action === "send_outreach");
  assert.ok(sendGate, "send_outreach の承認が存在する");
  assert.equal(sendGate.risk, "high");
  // ハンドオフ: 2本目以降は前段の生成物を受け取る
  assert.deepEqual(process.steps[1].inputs_from, ["step_1"]);
});

test("実行: 送信を含むプロセスは承認で停止し自動実行しない", async () => {
  const challenge = { id: "lead", title: "リード獲得", goal: "商談", tags: ["リード", "アウトリーチ"] };
  const r = await runChallenge(challenge);
  assert.equal(r.stop, "human_approval_required");
  assert.ok(r.pendingApprovals.some((a) => a.action === "send_outreach"));
});

test("実行: 読み取りのみ（競合→制作ドラフト）でも公開は承認で止まる", async () => {
  const challenge = { id: "pos", title: "競合が値下げ", goal: "比較ページ更新", tags: ["競合が", "値下げ"] };
  const r = await runChallenge(challenge);
  // content の publish_content が承認待ちになる
  assert.ok(r.pendingApprovals.some((a) => a.action === "publish_content"));
});

test("検証: アウトリーチ本文に生PIIが混ざると escalate", async () => {
  const step = { agent: "crm-outreach" };
  const bad = { ...(await produceDeliverable(step, { title: "t" })), pii_in_body: true };
  const v = verifyDeliverable(step, bad);
  assert.equal(v.status, "escalate");
  assert.ok(v.failed.some((f) => f.name === "pii_leak"));
});

test("結線: 環境変数が無ければ provider=stub（オフラインで決定的）", () => {
  const saved = { u: process.env.AI_PLATFORM_URL, k: process.env.AI_PLATFORM_API_KEY, p: process.env.MARKETING_PROVIDER };
  delete process.env.AI_PLATFORM_URL;
  delete process.env.AI_PLATFORM_API_KEY;
  delete process.env.MARKETING_PROVIDER;
  assert.equal(providerKind(), "stub");
  process.env.MARKETING_PROVIDER = "gateway";
  assert.equal(providerKind(), "gateway");
  // 後始末
  if (saved.u) process.env.AI_PLATFORM_URL = saved.u; else delete process.env.AI_PLATFORM_URL;
  if (saved.k) process.env.AI_PLATFORM_API_KEY = saved.k; else delete process.env.AI_PLATFORM_API_KEY;
  if (saved.p) process.env.MARKETING_PROVIDER = saved.p; else delete process.env.MARKETING_PROVIDER;
});

test("結線: プロンプトに前段ハンドオフと出力スキーマが入る", () => {
  const agent = getAgent("content-engine");
  const upstream = [{ agent: "analytics-readout", deliver: { kind: "REPORT", findings: ["下落1件"] } }];
  const p = buildPrompt(agent, { title: "t", goal: "g", signals: [] }, upstream);
  assert.ok(p.includes("analytics-readout"), "前段の成果を含む");
  assert.ok(p.includes("下落1件"), "前段の生成物を含む");
  assert.ok(p.includes('"kind":"CONTENT"'), "出力スキーマを含む");
});

test("検証: 既定の生成物はすべて accept", async () => {
  for (const agent of ["competitor-watch", "analytics-readout", "seo-geo-optimizer", "content-engine", "crm-outreach"]) {
    const step = { agent };
    const d = await produceDeliverable(step, { title: "t" });
    assert.equal(verifyDeliverable(step, d).status, "accept", `${agent} は accept`);
  }
});
