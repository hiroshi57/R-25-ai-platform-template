// challenge.mjs — 層0 課題分類器（マーケ版トリアージ）
//
// 顧客のマーケ課題を受け取り、決定的なキーワード規則で
//   - type              : 課題の型（必要な能力の束が決まる）
//   - needed            : 必要な capability の順序付きリスト
//   - mode              : single（1能力）/ multi（複数能力）
//   - risk              : 層3 の承認要否（policy.mjs に渡す）
// を返す。説明可能・再現可能であることを優先する（LLM 推論に頼らない）。
//
// 「シングルでもマルチでも良い」= needed.length が1なら single、複数なら multi。
// どちらになるかは課題の型が決める（人手で切り替えない）。

// 課題の型 -> 必要な能力（順序 = 実行順の既定）
// 読み取り/分析を前に、制作を中、公開/送信を後ろに置く。
export const CHALLENGE_PLAYBOOK = {
  TRAFFIC_DECLINE: ["analytics_readout", "seo_geo", "content_creative"],
  LEAD_GEN: ["analytics_readout", "content_creative", "outreach"],
  COMPETITOR_MOVE: ["competitor_intel", "seo_geo", "content_creative"],
  POSITIONING: ["competitor_intel", "content_creative"],
  AWARENESS: ["content_creative"], // single
  GROWTH_GENERIC: ["analytics_readout", "content_creative"], // 既定
};

// 判定順に意味がある（先にマッチした type を採用）
const TYPE_RULES = [
  ["TRAFFIC_DECLINE", ["流入", "トラフィック", "検索順位", "順位", "アクセス", "下落", "低下", "オーガニック", "seo"]],
  ["LEAD_GEN", ["リード", "獲得", "商談", "新規顧客", "アウトバウンド", "アウトリーチ", "cvr", "コンバージョン"]],
  ["COMPETITOR_MOVE", ["競合が", "値下げ", "新機能", "参入", "シェア"]],
  ["POSITIONING", ["ポジショニング", "差別化", "強み", "比較ページ", "打ち出し"]],
  ["AWARENESS", ["認知", "sns", "バズ", "フォロワー", "再生", "ugc"]],
];

const RISK_HIGH = ["送信", "メール送信", "本番", "個人情報", "pii", "決済", "顧客データ"];
const RISK_MED = ["公開", "外部", "配信", "投稿"];

function haystack(c) {
  return [c.title, c.goal, ...(c.signals || []), ...(c.tags || [])].join(" ").toLowerCase();
}

function detectType(h) {
  for (const [type, kws] of TYPE_RULES) {
    if (kws.some((k) => h.includes(k.toLowerCase()))) return type;
  }
  return "GROWTH_GENERIC";
}

function detectRisk(h, needed, c) {
  // outreach を含むプロセスは最低でも送信を伴う -> high
  if (needed.includes("outreach")) return "high";
  if (c.final_action === "send_outreach") return "high";
  if (RISK_HIGH.some((k) => h.includes(k.toLowerCase()))) return "high";
  // content/seo を含むなら公開(med)を伴う
  if (needed.includes("content_creative") || needed.includes("seo_geo")) return "med";
  if (RISK_MED.some((k) => h.includes(k.toLowerCase()))) return "med";
  return "low";
}

export function classifyChallenge(c) {
  const h = haystack(c);
  const type = detectType(h);
  // 課題が能力を明示していれば尊重する。無ければ型から導く。
  const needed = Array.isArray(c.needed) && c.needed.length
    ? c.needed
    : CHALLENGE_PLAYBOOK[type];
  const risk = detectRisk(h, needed, c);
  const mode = needed.length > 1 ? "multi" : "single";
  return {
    type,
    needed,
    mode,
    risk,
    reason: {
      type: `keyword-match(${type})`,
      needed: c.needed ? "課題が能力を明示" : `型 ${type} の既定プレイブック`,
      mode: `${needed.length} 能力 -> ${mode}`,
      risk: needed.includes("outreach") ? "outreach を含む(送信)" : `signal(${risk})`,
    },
  };
}
