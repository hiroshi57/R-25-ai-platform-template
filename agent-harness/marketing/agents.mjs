// agents.mjs — マーケティング・エージェント・カタログ（部品）
//
// 「マーケティングエンジニア」が課題に応じて組み合わせる"部品"の定義。
// 1エージェント = 1つの能力(capability) を持ち、
//   - reads   : 読み取り専用で触れるデータ源（層2 文脈）
//   - writes  : 外に影響する操作（空なら読み取り専用のエージェント）
//   - publish : 公開/送信にあたる破壊的アクション（層3 で承認必須にする）
//   - risk    : policy.mjs の権限ラダーに渡すリスク区分
//   - skill   : 実運用で中身を担う既存スキル（.claude/skills 配下）
//   - deliver : 生成物の種類（層5 verify がこの種類で証拠を変える）
//   - done_when: このエージェントの完了条件（層1 契約の部品）
//
// 記事(NoimosAI)の4エージェントに、成果判断用の analytics-readout を足した5体。
// 中身(本物のモデル/スキル)は実運用で差し込む。ここでは配線と契約だけを定義する。

export const AGENTS = {
  "competitor-watch": {
    id: "competitor-watch",
    name: "競合監視エージェント",
    capability: "competitor_intel",
    mission: "競合のサイト・料金・新機能・広告・レビューの変化を監視し、示唆に接続する",
    reads: ["web", "competitor_site", "pricing_page", "ad_library", "reviews"],
    writes: [],
    publish: null,
    risk: "low",
    skill: "competitor-profiling",
    deliver: "REPORT",
    done_when: ["監視対象の変化を検出", "変化を示唆(ポジショニング/比較)に接続", "出典URLを明記"],
  },

  "analytics-readout": {
    id: "analytics-readout",
    name: "成果読み取りエージェント",
    capability: "analytics_readout",
    mission: "GA4 / Search Console から下落・変化しているページや指標を特定する",
    reads: ["ga4", "search_console"],
    writes: [],
    publish: null,
    risk: "low",
    skill: "analytics",
    deliver: "REPORT",
    done_when: ["変化したページ/指標を特定", "指標の出典(GA4/GSC)を明記"],
  },

  "seo-geo-optimizer": {
    id: "seo-geo-optimizer",
    name: "SEO・AI検索 改善エージェント",
    capability: "seo_geo",
    mission: "順位・CVが落ちたページを特定し、競合と検索意図を踏まえてリライト案を作る",
    reads: ["search_console", "ga4", "semrush", "serp", "ai_overview"],
    writes: ["content_patch"],
    publish: "publish_content", // 公開は承認必須
    risk: "med",
    skill: "ai-seo",
    deliver: "CONTENT_PATCH",
    done_when: ["対象ページと要因を特定", "リライト方針をドラフト化", "公開は承認後"],
  },

  "content-engine": {
    id: "content-engine",
    name: "コンテンツ・クリエイティブ エージェント",
    capability: "content_creative",
    mission: "顧客の声・検索需要・過去実績から、記事/SNS/広告のドラフトを作る",
    reads: ["voice_of_customer", "search_demand", "past_performance", "competitor_posts"],
    writes: ["draft"],
    publish: "publish_content", // 公開は承認必須
    risk: "med",
    skill: "content-creation",
    deliver: "CONTENT",
    done_when: ["ターゲット/訴求/CTAを明記", "過去実績を根拠に提示", "公開は承認後"],
  },

  "crm-outreach": {
    id: "crm-outreach",
    name: "CRM・アウトリーチ エージェント",
    capability: "outreach",
    mission: "CRMと購買シグナルを突合し、タイミングの合う相手に合わせた文面を作る",
    reads: ["crm", "intent_signals", "apollo", "firmographics"],
    writes: ["email"],
    publish: "send_outreach", // 送信は承認必須（高リスク）
    risk: "high",
    skill: "cold-email",
    deliver: "OUTREACH",
    done_when: ["購買シグナルで対象を抽出", "状況に合わせた文面を生成", "本文に生PIIを含めない", "送信は承認後"],
  },
};

export function getAgent(id) {
  const a = AGENTS[id];
  if (!a) throw new Error(`未知のエージェント: ${id}`);
  return a;
}

export function listAgents() {
  return Object.values(AGENTS);
}

// capability から担当エージェントを1体引く（カタログ順で最初の1体）
export function agentForCapability(capability) {
  const found = listAgents().find((a) => a.capability === capability);
  if (!found) throw new Error(`capability に対応するエージェントが無い: ${capability}`);
  return found;
}
