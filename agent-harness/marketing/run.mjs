// run.mjs — マーケティングエンジニア 司令塔（課題 -> 編成 -> プロセス実行）
//
//   層0 分類   顧客課題を型/能力/リスク/mode に仕分ける（challenge.mjs）
//   層1 契約   必要な能力をプロセス(step列)に組む（compose.mjs）
//   層2/5 実行 各 step をドライランで生成 -> 証拠ゲートで検証（simulate.mjs）
//   層3 ゲート 公開/送信は実行せず承認で停止（policy.mjs の権限ラダーを流用）
//   層4/6     marketing/state/plans.json と marketing/runs/traces.jsonl に記録
//
// 実行: node agent-harness/marketing/run.mjs
// 安全既定: ドライラン。公開/送信(publish_content / send_outreach)は自動実行しない。

import { readFileSync, writeFileSync, mkdirSync, appendFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { classifyChallenge } from "./challenge.mjs";
import { composeProcess, describeProcess } from "./compose.mjs";
import { produceDeliverable, verifyDeliverable } from "./simulate.mjs";
import { providerKind } from "./providers.mjs";
import { permissionFor } from "../src/policy.mjs";

const HERE = fileURLToPath(new URL(".", import.meta.url));

function loadCases() {
  const dir = path.join(HERE, "cases");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(path.join(dir, f), "utf8")));
}

function bar(t) {
  console.log("\n" + "─".repeat(66) + "\n" + t + "\n" + "─".repeat(66));
}

function appendTrace(trace) {
  const target = path.join(HERE, "runs/traces.jsonl");
  mkdirSync(path.dirname(target), { recursive: true });
  appendFileSync(target, JSON.stringify(trace) + "\n", "utf8");
}

// 1件の課題を 分類 -> 編成 -> 実行（ドライラン）する
export async function runChallenge(challenge) {
  const cls = classifyChallenge(challenge);
  const process = composeProcess(cls, challenge);

  const executed = [];
  const pendingApprovals = [];
  const upstream = []; // ハンドオフ: 受理済みの前段成果を次段へ渡す
  let stop = "verified"; // 既定: 読み取り/ドラフトのみ完了

  for (const step of process.steps) {
    const deliverable = await produceDeliverable(step, challenge, upstream);
    const v = verifyDeliverable(step, deliverable);
    executed.push({ step: step.n, agent: step.agent, verify: v.status, failed: v.failed.map((f) => f.name) });

    if (v.status !== "accept") {
      // 検証未通過: ここで止める（retry はローカル修復、escalate は人へ）
      stop = v.status === "retry" ? "retry_required" : "escalate";
      break;
    }
    // 受理 -> 次段へハンドオフ
    upstream.push({ agent: step.agent, deliver: deliverable });
    // 生成・検証は通った。公開/送信（外向きアクション）は常に承認ゲートへ積む。
    // リスク区分(med/公開 / high/送信)は摩擦の大きさの注記であり、
    // 外向きアクションそのものは自動実行しない（記事: 公開・送信は人間の承認を残す）。
    if (step.approval) {
      pendingApprovals.push({
        step: step.n,
        action: step.approval.action,
        risk: step.approval.risk,
        // high は policy.mjs でも approval。med も外向きなので承認で止める。
        friction: permissionFor(step.approval.risk) === "approval" ? "送信(high)" : "公開(med)",
        preview: deliverable,
      });
    }
  }

  if (stop === "verified" && pendingApprovals.length) stop = "human_approval_required";

  return { challenge_id: challenge.id, classification: cls, process, executed, pendingApprovals, stop };
}

// --- CLI（全 cases をドライラン実行して表で要約）---
async function main() {
  const results = [];
  console.log(`  [結線] provider=${providerKind()}` + (providerKind() === "gateway" ? ` (${process.env.AI_PLATFORM_URL})` : " (決定的スタブ)"));

  for (const c of loadCases()) {
    bar(`課題: ${c.id}  「${c.title}」`);
    console.log(`  goal: ${c.goal}`);

    const r = await runChallenge(c);
    const { classification: cls, process } = r;

    console.log(`  [層0 分類] type=${cls.type}  mode=${cls.mode}  risk=${cls.risk}`);
    console.log(`            能力: ${cls.needed.join(" -> ")}`);
    console.log(`            理由: ${cls.reason.type} / ${cls.reason.mode} / ${cls.reason.risk}`);
    console.log(`  [層1 編成] ${process.steps.length} step プロセス`);
    for (const line of describeProcess(process)) console.log(line);

    for (const e of r.executed) {
      const tag = e.verify === "accept" ? "✅" : e.verify === "retry" ? "🔧" : "⛔";
      console.log(`  [層5 検証] step ${e.step} ${e.agent} -> ${tag} ${e.verify}` +
        (e.failed.length ? ` 失敗:${e.failed.join(",")}` : ""));
    }

    if (r.pendingApprovals.length) {
      console.log(`  [層3 ゲート] 公開/送信は自動実行しない（承認待ち ${r.pendingApprovals.length}件）`);
      for (const a of r.pendingApprovals) {
        console.log(`            ⏸ step ${a.step}: ${a.action} [${a.friction}]`);
        console.log(`               preview: ${JSON.stringify(a.preview).slice(0, 90)}…`);
      }
    } else if (r.stop === "verified") {
      console.log(`  [層3 ゲート] 公開/送信なし -> 読み取り/ドラフトのみ完了`);
    }

    console.log(`  === stop_reason: ${r.stop} ===`);

    results.push({
      id: c.id, type: cls.type, mode: cls.mode, risk: cls.risk,
      steps: process.steps.length, approvals: r.pendingApprovals.length, stop: r.stop,
    });

    appendTrace({
      run_id: `mkt_${new Date().toISOString().slice(0, 10)}_${c.id}`,
      challenge_id: c.id, type: cls.type, mode: cls.mode, risk: cls.risk,
      steps: process.steps.map((s) => s.agent), stop_reason: r.stop, dry_run: true,
    });
  }

  // 層4 状態の保存
  const statePath = path.join(HERE, "state/plans.json");
  mkdirSync(path.dirname(statePath), { recursive: true });
  writeFileSync(statePath, JSON.stringify({ dry_run: true, plans: results }, null, 2) + "\n", "utf8");

  // サマリ
  bar("サマリ（課題 -> 編成 -> プロセス実行 / ドライラン）");
  console.log("  課題".padEnd(24) + "型".padEnd(18) + "編成".padEnd(8) + "risk".padEnd(7) + "step".padEnd(6) + "承認".padEnd(6) + "停止理由");
  for (const r of results) {
    console.log(
      ("  " + r.id).padEnd(24) +
      r.type.padEnd(18) +
      r.mode.padEnd(8) +
      r.risk.padEnd(7) +
      String(r.steps).padEnd(6) +
      String(r.approvals).padEnd(6) +
      r.stop
    );
  }
  console.log("\n  ※ 公開/送信(publish_content / send_outreach)は承認ゲートで停止。ドラフトまでを自動生成しています。");
}

// 直接実行された時だけ CLI を走らせる（import 時は走らせない）
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
