# marketing — マーケティングエンジニアの司令塔（素案）

顧客のマーケ課題を入力すると、**課題に合ったマーケ用エージェントを編成し（単体 / 複数）、
課題解決までのプロセスを1本に組んで、ドライランで走らせる**層。
既存の `agent-harness`（ハーネス6層）の思想をそのまま使う。

> 「マーケティングエンジニア」= マーケの判断力 × ビルダーの技術力。
> この層は、その人が**課題ごとにエージェントを組み立てる台**を提供する。
> 中身（本物のモデル / スキル）は実運用で差し込む。ここでは**配線と契約**を示す。

## 実行

```bash
# 既定: オフライン（決定的スタブ）。この repo だけで動く
node agent-harness/marketing/run.mjs
node --test agent-harness/test/marketing.test.mjs

# 実モデル結線: この repo の LLM ゲートウェイ(/v1/chat)に繋ぐ
#   先に service を起動し、AI_PLATFORM_API_KEYS でキーを1本発行しておく（README 参照）
AI_PLATFORM_URL=http://localhost:8000 \
AI_PLATFORM_API_KEY=<発行済みキー> \
MARKETING_STRATEGY=balanced \
node agent-harness/marketing/run.mjs
```

## 仕組み（課題 → 編成 → プロセス）

| 層 | 動き | 実装 |
|---|------|------|
| 0 分類 | 顧客課題を type / 必要能力 / risk / mode(single or multi) に仕分け | `challenge.mjs` |
| 1 編成 | 必要能力を**順序付きプロセス**に組む（前段の生成物を次段へハンドオフ） | `compose.mjs` |
| 2/5 実行 | 各 step を生成（実モデル結線 or スタブ）→ 種類別の**証拠ゲート**で検証 | `simulate.mjs` + `providers.mjs` |
| 3 ゲート | **公開 / 送信は自動実行せず承認で停止**（外向きアクションは常に承認） | `run.mjs` + `../src/policy.mjs` |
| 4/6 記録 | `marketing/state/plans.json` と `marketing/runs/traces.jsonl` | `run.mjs` |

- **single / multi は自動**: 必要能力が1つなら single、複数なら multi。人手で切り替えない。
- **プロセス = 一本道**: step 列。各 step に `done_when`（契約）と、外向きなら承認ポイントが付く。
- **安全既定はドライラン**: 公開(`publish_content`)・送信(`send_outreach`)は実行せず、
  ドラフトまでを自動生成して承認待ちで止まる（記事: 公開・送信は人間の承認を残す）。

## エージェント・カタログ（`agents.mjs`）

記事(NoimosAI)の4エージェント＋成果判断用の1体。1体 = 1能力。

| id | 能力 | 外向き | risk | 既存スキル |
|---|---|---|---|---|
| `competitor-watch` | competitor_intel | なし | low | `competitor-profiling` |
| `analytics-readout` | analytics_readout | なし | low | `analytics` |
| `seo-geo-optimizer` | seo_geo | `publish_content` | med | `ai-seo` |
| `content-engine` | content_creative | `publish_content` | med | `content-creation` |
| `crm-outreach` | outreach | `send_outreach` | high | `cold-email` |

## 課題の型 → プレイブック（`challenge.mjs`）

| type | 能力の束（= 実行順） | 例 |
|---|---|---|
| `TRAFFIC_DECLINE` | analytics → seo → content | オーガニック流入が下落 |
| `LEAD_GEN` | analytics → content → outreach | 新機能のリード獲得 |
| `COMPETITOR_MOVE` | competitor → seo → content | 競合が値下げ・新機能 |
| `POSITIONING` | competitor → content | 差別化・比較ページ |
| `AWARENESS` | content | SNS認知（single） |
| `GROWTH_GENERIC` | analytics → content | 既定 |

課題 JSON が `needed: ["seo_geo", ...]` を明示すれば、型より優先してその編成になる。

## 拡張のしかた

- **エージェントを足す**: `agents.mjs` に1体追加（能力・reads・publish・risk・skill・done_when）。
- **課題の型を足す**: `challenge.mjs` の `TYPE_RULES` と `CHALLENGE_PLAYBOOK` に1行ずつ。
- **検証を足す**: `simulate.mjs` の `verifyDeliverable` に生成物の種類を追加。
- **プロンプト（スキル内容）を調整**: `providers.mjs` の `buildPrompt` を直す。各 step は
  前段の成果（ハンドオフ）を受け取り、`done_when` を満たす JSON を返すよう指示している。

## 結線（実モデル / スタブ）— `providers.mjs`

各エージェントの"生成"を、この repo の LLM ゲートウェイ(`/v1/chat`：ルーティング・コスト統制・
mock フォールバックつき)へ繋ぐ。結線先は環境変数で選ぶ:

| 変数 | 意味 |
|---|---|
| `AI_PLATFORM_URL` | ゲートウェイの URL（未設定ならスタブ） |
| `AI_PLATFORM_API_KEY` | `/v1/chat` の `X-API-Key`（`AI_PLATFORM_API_KEYS` で発行済みのもの） |
| `MARKETING_PROVIDER` | `gateway` / `stub` を明示切替（既定は URL+KEY があれば gateway） |
| `MARKETING_STRATEGY` | `balanced`(既定) / `cost` / `latency` / `quality` |

- 実モデル出力は**穴埋めせず証拠ゲートに通す**（契約を満たさなければ retry/escalate）。
- gateway の transport/parse 失敗時だけスタブへフォールバック（repo の mock 思想と同じ）。
- キーは実行時に `process.env` から読むだけ。ログにも戻り値にも出さない（秘密分離）。

> **ここまでが node ハーネスでできる結線**。`competitor-profiling` 等の
> **スキルファイル実体**をそのまま実行する層（Agent SDK / `claude` CLI 経由）は別。
> 設計を固めて Codex に引き継ぐ範囲（`buildPrompt` を「スキル実行アダプタ」に差し替える）。

## 課題 JSON の形（`cases/*.json`）

```json
{
  "id": "traffic-decline",
  "title": "オーガニック流入が3ヶ月で30%下落した",
  "goal": "下落ページを特定し、リライトして流入を回復する",
  "signals": ["検索順位が複数KWで低下"],
  "tags": ["seo", "流入", "下落"],
  "needed": ["analytics_readout", "seo_geo", "content_creative"]
}
```

`needed` は任意（無ければ型から導出）。失敗系を見たい step は `sim` で生成物を差し替える。

## 安全規則（MUST）

- **公開 / 送信は自動実行しない**。ドライランは「編成＋ドラフト生成＋検証＋承認待ち」まで。
- 外向きアクション（`publish_content` / `send_outreach`）は risk に関わらず**承認で停止**。
- アウトリーチ本文に**生PIIを入れない**（`verifyDeliverable` が検出したら escalate）。
- 実運用で本物のモデル / 送信を繋ぐときも、この承認ゲートを外さない。
