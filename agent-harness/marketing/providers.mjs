// providers.mjs — 生成の結線（実モデル / スタブ）
//
// マーケ各エージェントの"生成"を、この repo の LLM ゲートウェイ(`/v1/chat`)へ結線する。
// ゲートウェイはルーティング・コスト統制・mock フォールバックを持つ（README 参照）ので、
// ここは「スキル内容を契約つきプロンプトに落として投げ、JSONで受け取る」ことに専念する。
//
// 結線先の選択（環境変数）:
//   AI_PLATFORM_URL        例: http://localhost:8000   （未設定ならスタブ）
//   AI_PLATFORM_API_KEY    /v1/chat の X-API-Key（AI_PLATFORM_API_KEYS で発行済みのもの）
//   MARKETING_PROVIDER     "gateway" | "stub"（明示切替。既定は URL+KEY があれば gateway）
//   MARKETING_STRATEGY     "balanced"(既定) | "cost" | "latency" | "quality"
//
// 安全: ここが結ぶのは"生成(ドラフト)"だけ。公開/送信は run.mjs の承認ゲートが止める。
// 秘密: キーは実行時に process.env から読むだけ。ログにも戻り値にも出さない。

// 生成物スキーマ（verifyDeliverable と一致させる。モデルにはこの形だけ返させる）
const SCHEMAS = {
  REPORT: `{"kind":"REPORT","findings":["…"],"sources":["https://…","https://…"],"contradiction":false}`,
  CONTENT_PATCH: `{"kind":"CONTENT_PATCH","target_page":"/…","reason":"…","target":"…","angle":"…","cta":"…"}`,
  CONTENT: `{"kind":"CONTENT","target":"…","angle":"…","cta":"…","evidence_of_past":"…"}`,
  OUTREACH: `{"kind":"OUTREACH","segment":"…","body":"…","personalization":"…","pii_in_body":false}`,
};

export function providerKind() {
  const forced = (process.env.MARKETING_PROVIDER || "").toLowerCase();
  if (forced === "stub") return "stub";
  if (forced === "gateway") return "gateway";
  return process.env.AI_PLATFORM_URL && process.env.AI_PLATFORM_API_KEY ? "gateway" : "stub";
}

// エージェント = スキルの"役割と契約"をプロンプトに落とす（本物のスキル実体は別層＝Codex 引継ぎ）
export function buildPrompt(agent, challenge, upstream = []) {
  const prior = upstream.length
    ? upstream.map((u) => `- ${u.agent}: ${JSON.stringify(u.deliver)}`).join("\n")
    : "(なし。あなたが最初の step)";
  const schema = SCHEMAS[agent.deliver] || `{"kind":"${agent.deliver}"}`;
  return [
    `あなたは「${agent.name}」。担当スキル: ${agent.skill}。`,
    `ミッション: ${agent.mission}`,
    `完了条件(必ず満たす): ${agent.done_when.join(" / ")}`,
    ``,
    `# 顧客課題`,
    `title: ${challenge.title}`,
    `goal: ${challenge.goal}`,
    `signals: ${(challenge.signals || []).join(" / ") || "(なし)"}`,
    ``,
    `# 前段エージェントの成果（ハンドオフ。これを踏まえて作る）`,
    prior,
    ``,
    `# 出力`,
    `次の JSON だけを返す（コードブロックや説明文を付けない）:`,
    schema,
    `制約: 公開/送信は行わない（ドラフトのみ）。本文に実在の個人名・メール・電話などの生PIIを入れない。`,
  ].join("\n");
}

// `/v1/chat` のテキストから JSON を取り出す（コードフェンスが付いても剥がす）
function parseDeliverable(text, kind) {
  let t = String(text || "").trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const s = t.indexOf("{");
  const e = t.lastIndexOf("}");
  if (s === -1 || e === -1 || e < s) throw new Error("no-json-in-response");
  const obj = JSON.parse(t.slice(s, e + 1));
  if (!obj.kind) obj.kind = kind;
  return obj;
}

// ゲートウェイへ生成を依頼（transport / parse 失敗時だけ throw -> 呼び元がスタブへ）
export async function gatewayProduce(agent, challenge, upstream = []) {
  const url = process.env.AI_PLATFORM_URL;
  const key = process.env.AI_PLATFORM_API_KEY;
  if (!url || !key) throw new Error("no-gateway-config");
  const strategy = process.env.MARKETING_STRATEGY || "balanced";
  const prompt = buildPrompt(agent, challenge, upstream);

  const res = await fetch(url.replace(/\/$/, "") + "/v1/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-Key": key },
    body: JSON.stringify({ prompt, strategy, max_output_tokens: 700 }),
  });
  if (!res.ok) throw new Error(`gateway-${res.status}`);
  const data = await res.json();
  return parseDeliverable(data.text, agent.deliver);
}
