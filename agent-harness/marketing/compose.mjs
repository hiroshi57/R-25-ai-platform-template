// compose.mjs — 課題 -> プロセス（層1 契約の組み立て）
//
// 分類結果（必要な能力の束）から、実行できる"プロセス"を1本に組む。
//   - 各 step = 1エージェント。前の step の生成物を次の step の入力に渡す（ハンドオフ）。
//   - step の done_when = そのエージェントの契約。
//   - 公開/送信(writes)を持つ step には、実行前に承認ポイントを差し込む（層3）。
// シングル（能力1つ）なら step は1本。マルチなら複数 step の連結。
//
// 「プロセスを組めるようにして課題を解決する」の中核。
// プロセスは有向の一本道（DAG の線形版）。分岐が要るならここを拡張する。

import { agentForCapability } from "./agents.mjs";

export function composeProcess(classification, challenge) {
  const steps = classification.needed.map((cap, i) => {
    const agent = agentForCapability(cap);
    return {
      n: i + 1,
      agent: agent.id,
      name: agent.name,
      capability: cap,
      purpose: agent.mission,
      // ハンドオフ: 2本目以降は前段の生成物を入力に受け取る
      inputs_from: i === 0 ? ["challenge"] : [`step_${i}`],
      reads: agent.reads,
      writes: agent.writes,
      // 公開/送信は実行前に承認（層3）。null なら読み取り/ドラフトのみで自動。
      approval: agent.publish
        ? { action: agent.publish, risk: agent.risk }
        : null,
      done_when: agent.done_when,
    };
  });

  const approvals = steps
    .filter((s) => s.approval)
    .map((s) => ({ step: s.n, agent: s.agent, action: s.approval.action, risk: s.approval.risk }));

  return {
    challenge_id: challenge.id,
    type: classification.type,
    mode: classification.mode,
    risk: classification.risk,
    steps,
    approvals,
    // プロセス全体の完了条件（層1）。成果判断までを1本に含める。
    done_when: [
      "各 step の done_when をすべて充足",
      approvals.length ? `承認ポイント(${approvals.length}件)で人間が確認` : "公開/送信を含まない（読み取りのみ）",
      "成果指標で評価し、次の判断へ反映（ループ）",
    ],
  };
}

// 人が読むためのプロセス要約（1行/step）
export function describeProcess(process) {
  return process.steps.map((s) => {
    const gate = s.approval ? `  ⏸ ${s.approval.action}(${s.approval.risk}) は承認後` : "";
    const from = s.inputs_from.join("+");
    return `  step ${s.n}: ${s.name} [${from}→]${gate}`;
  });
}
