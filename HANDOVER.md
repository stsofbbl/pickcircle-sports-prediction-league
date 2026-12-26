# YOSO 2.0 — 開発監査・ChatGPT Plus 引き継ぎ

監査日: 2026-12-27 JST。既存ユーザー・正式ルール・過去得点を保護するため、本資料は公開用コードから独立した引き継ぎブランチに保存する。**引き継ぎブランチを本番へマージ・デプロイしない。** 開発の基点は毎回最新の release であり、本資料の固定HEADではない。情報が古くなったら Issue #42 と実コードを優先して再評価する。

## 1. 目的、ユーザー、価値

YOSOは仲間内でスポーツや格闘技の勝敗・順位・試合内容を予想し、締切後に互いの予想を見てポイント・ランキングを楽しむサービス。初期は身内の大会（特に2026夏の甲子園）を実用化することが優先され、2.0では誰でもクラブ・大会を作成し、複数競技・複数端末で楽しめるサービス、継続利用、スマホUX、App Store / Google Play配信、持続可能な収益化、自動結果取得と運営省力化を最終目標とする。

- 主な想定ユーザー: 友人・家族・スポーツ観戦仲間の参加者、クラブの主催者・管理者。将来は一般オンラインユーザーも対象（この拡張は未完）。
- 価値: 分かりやすく手軽な予想、締切まで公平に非公開、結果確定後の明細・順位共有、複数大会を通じた再訪と仲間内の交流。主催者には手動集計・運営の負担削減。
- **現金賭博、金銭の賭け・送金/換金・ブックメーカー連携は禁止。** ゲーム内のオッズ・賭け点に似た語はゲーム内ポイントのみ。既存 CONTEXT は決済も扱わない。将来の広告や有料サービス/サブスクリプションは2.0のビジネス検討目標であり、現在の仕様・承認範囲ではない。ゲームの予想結果やポイントと金銭を結びつけない。規約・年齢・広告・個人情報・ストア要件は公開前に別途確認し、新規費用/契約/金銭判断は事前承認。
- YOSO名称、UIブランド、甲子園正式ルール、既存ユーザー・大会・過去得点を守る。正式ルールの唯一の正本は [KOSHIEN_2026_RULES.md](docs/KOSHIEN_2026_RULES.md)。採点の再定義・既存データの削除・移行は今回も今後も無断で行わない。
- 2026-12-10付ユーザー方針と過去の会話から以上を回収。過去全会話の逐語的復元ではない。仕様が曖昧ならオーナーに確認し、過去AIの成功報告を証拠なしに認定しない。

## 2. 正本と固定した監査対象

| 対象 | 2026-12-27時点の参照 |
|---|---|
| GitHub正本 | https://github.com/stsofbbl/pickcircle-sports-prediction-league （公開リポジトリ） |
| ロードマップ/進捗 | [Issue #42](https://github.com/stsofbbl/pickcircle-sports-prediction-league/issues/42)（142コメント取得、12/21 JST の引き継ぎまで） |
| 実用公開の基点 | `codex/vercel-release-candidate` @ `253d1094c8663673efb253cdd86c12c65fdc7fda`（#93、2026-12-21 JST） |
| 本番 | https://yoso-murex.vercel.app/ |
| 統合検証専用 | Draft PR [#83](https://github.com/stsofbbl/pickcircle-sports-prediction-league/pull/83) `codex/yoso-lifecycle-check` @ `3f2708f229e1c5dacf6a9d8cc5eea7cfccc04842` |
| GitHub既定ブランチ | `main` @ `3298e8e9d4ab79f4199dcb12d2353a694611604f`（2026-07-21、古い。main側固有10 / release側固有365コミット、単純上書き・統合しない） |
| 本資料 | `docs/plus-handover-2026-12-27` ブランチの `HANDOVER.md`（releaseから派生、引き継ぎ専用） |

旧 README や docs/WORKFLOW.md / docs/PROJECT_STATUS.md / docs/HANDOFF_FOR_COLLABORATOR.md の codex/local-app-source、gh-pages、GitHub Pages 主体の記述は歴史的説明で、今の実行基点ではない。GitHub Pagesの現稼働・同期は未検証、勝手に公開先を変えない。検証 #83 は release HEADより1コミット分（#93）遅く、独自226コミットあり。大きな差分の一括マージ禁止。以前の #82/#63 も検証専用。Vercel自動公開を避けるため資料ブランチの vercel.json だけに分岐別停止設定を置く（リモートのstatusも確認し、停止設定と実際のデプロイ結果を区別）。release/main/既存PRは今回変更しない。

### 証拠レベル
- **再確認済み**: 固定SHAのローカルclone、コード・設定・文書、Node/Python実行結果、GitHub APIのCIステップ・Vercel status、HTTP公開配信物の照合、公開ログイン画面の目視。
- **履歴で確認**: Issue/PRの過去の実DB読取調査、合成DB・Chrome結果、旧公開記録。現時点の再実行や本番実アカウント検証とは分ける。
- **未確認**: 本番DBの実スキーマ・RLS・権限・実ユーザーデータ・バックアップ/実復元、Edgeの現行実稼働、クラウド請求/契約、他端末の未コミット、全会話・古いLibrary監査資料、実機登録から予想確定まで。過去の資料 YOSO2_audit_2026-11-14.md は Issue #42 に所在の記録があるが今回Libraryから取得できなかった。

## 3. 機能監査・完成度（公開版と隔離版を混同しない）

判定の区分: 実装あり＝コードに存在、部分実装＝一部経路/隔離試作に留まる、未実装＝releaseに機能がない、未確認＝コード・記録だけで実環境の成立を証明できない。

| 要求 | 現行release | 試作・未公開 / 次のゲート |
|---|---|---|
| ログイン/メール確認/パスワード回復/プロフィール/退会 | 実装あり。Supabase Auth、画面・アカウント削除関数。公開ログイン画面確認済。 | 実メール到達、別端末、実ロール、退会/個人情報の運用は未再確認 |
| クラブ作成・参加・招待共有・管理者承認・クラブ切替 | 実装あり、#89〜#92等で通信断/権限・切替の古い応答対策。 | 本番実アカウントでの複数クラブ受入、退会後の加入審査/復旧は隔離候補 #83 |
| 大会作成・既存大会選択 | **部分実装**。端末内作成とオンライン既存甲子園選択は実装。オンライン新規作成は guardTournamentCreation で停止。 | #56/#58 の新規draft専用APIと正式代表校/日程/受付開始、別クラブ・重複・確定済み保護。新規大会を作れなければMVP不可 |
| 甲子園2026予想・Phase1/2/3 | 実装あり（8校指名、スネークドラフト、決勝予想、敗者復活/ゾンビ等の正式仕様）。 | 正式ルール/既存得点不変、実データ相当のロール・端末再開・締切・全フェーズ回帰を確認 |
| 締切前秘匿・締切後公開・本人の保存 | 甲子園の RLS/RPC/画面に実装。隔離試験あり。 | 実DB非特権ロールで他クラブ/他者アクセス・期限・セッション終了を検証 |
| 結果入力・再開/取消・確定・ランキング・アーカイブ | 実装あり、オンラインは管理者単独確定MVP（#93で選択大会明示、見かけだけの期間切替を整理）。 | half/unanimousは未対応・#47 Draft、認証投票/排他/完全な切戻し未完。全期間集計は未実装。正式ルールと承認要件を混同しない |
| W杯/WBC/格闘技等の多競技 | 部分実装。9プリセット（rankingOdds, playoff, draft, koshien, fightCard, scoreBonus, worldCup, groupStage, composite）。非甲子園は主に端末内処理、オンライン共有済みではない。 | #59/#60/#83 の ranking_v1 共通方式。6競技追加（バレーボール、テニス、卓球、ラグビー、水泳、柔道）は隔離版のみ。W杯複合/ファイトカード等は後段 |
| 自動日程・結果取得 | 甲子園の JHBF取得、パーサー、auto-sync / bracket-sync Edge、cronのコードあり。履歴上の稼働記録あり。 | 実ジョブ設定/更新・失敗通知・公式データ欠損や年度誤りの運用を再確認。一般競技API・全自動運営は未確認/未実装 |
| スマホ | レスポンシブCSS、ホーム画面用 manifest/アイコン、過去320〜430px等の実ブラウザ試験。 | iOS/Android実機の認証・復帰・タッチ・アクセシビリティ、オフラインservice workerなし、ストア配布コード/審査は未確認 |
| 事業化/運営 | プロダクトの核は存在。 | 広告、アプリ内課金、サブスク、継続率計測、公開サービスの規約・プライバシー/モデレーション・サポート・マーケティングの完成証拠なし |

**評価（監査者の定性的判断。正式な進捗率ではない）:** 既存甲子園中心のクローズドWebアプリについては実装が進み、安定化・安全性対策・回帰試験が充実。一般ユーザーが独力で新規クラブ/大会作成、他競技で仲間と共有する2.0 Web MVPには達していない。公開URLの存在＝正式公開完了ではない。ストア配信・収益化まで含めた最終目的は未達。9型の入力画面数や試験数だけで完成率を算出しない。方向性は当初コンセプトに合致するが、現行は「既設甲子園のオンライン化」に偏り「複数競技を継続的に開催するサービス」と差がある。

## 4. システム構成と重要判断

```text
スマホ/PC ブラウザ ── HTTPS ── Vercel 静的配信
 index.html / styles.css / app.js / js/*
   ├─ ローカル保存（明示的な端末内大会）
   └─ Supabase JS SDK → Supabase Auth → PostgREST / RPC → PostgreSQL (RLS)
                         └─ Edge Functions / pg_cron / pg_net
                               └─ 日本高等学校野球連盟公式サイト（JHBF）
GitHub → GitHub Actions（Node、隔離Postgres、Chrome、Deno）→ 検証・履歴
```

- フロント: Vanilla HTML/CSS/JavaScript。ルーティングはハッシュ、静的配信でビルド/ npm install不要。index.html が入口、app.jsが画面、状態、テンプレート、予想、ランキング、保存・認証制御。js/data-service.js はDB/RPC、js/supabase-client.js は接続・SDK・認証。js/koshien-* と jhbf-* は甲子園領域。assets、manifest.jsonはブランド・ホーム画面用設定。
- データ: Supabase Auth/PG、profiles/leagues/league_members/events/event_teams/predictions/results、players/teams/matches/phase1_picks/phase2_draft_picks/final_score_predictions/scores/revenge_picks/zombie_predictions、加入申請等。supabase/schema.sql, rls-policies.sqlは基礎、supabase/migrations/ に追加51ファイル。実環境差分を確認せずにSQLを再実行しない。
- Edge/Deno TypeScript: delete-account、jhbf-results、jhbf-schedule、koshien-auto-sync、koshien-bracket-sync と共有パーサー。実環境のauto-syncは通常のrepo workerと同一とは限らない。supabase/deployments/koshien-auto-sync/README.md の固定worker/import map・認証とPR #46を確認。外部取得は公式サイトHTMLパーサーが変化に弱いため、照合・承認・異常時停止、fixtureを維持する。
- Google Sheets/Apps Script（scripts/google-sheets-web-app.gs、docs/GOOGLE_SHEETS_SYNC_PLAN.md）は以前の試作/保留。削除せず、新たに主要経路にしない。
- 採用理由の根拠: README/CONTEXT/移行計画および#42/#56/#59/#61/#64。ビルド不要の低複雑度静的配信を維持、端末間共有と締切秘匿にAuth+Postgres/RLSを採用。旧localStorageは端末用の互換、オンラインで旧保存を自動移行・削除しない（#92）。公開接続先を配信設定に固定、localhostだけ上書き許容（接続先誤誘導防止）。DBが権限と確定値の正本で、UIの非表示だけでは安全としない。
- オンライン結果確定は当面管理者のみ。未対応の多数決をローカルで確定しない。既存大会保存のID/クラブ/actor/preset/state一致を要求し、未発見時に新規upsertしない。新規専用の明示的作成を別実装とする（#56/#58/#64）。現行の deleteKoshienEvent と saveKoshienSnapshot はクラブ・preset条件や対象一致が追加され、旧 #64 の調査内容を現行未修正と誤認しない。DB側実権限は未再検証。
- 汎用化は version付きranking_v1の独立契約を採用候補とし、甲子園の計算・状態遷移は変更しない。本人UID、クラブ+大会、サーバ締切、結果レビューrevision、固定ルール、冪等な確定、直接DML拒否、既存結果保全を重視。旧40001を業務競合に返すとHTTP再試行され得るため候補はPT409、実DB serialization failureとは区別（#61/#62）。採用決定・本番反映は未完。
- 自律開発は [#65](https://github.com/stsofbbl/pickcircle-sports-prediction-league/issues/65) を守る。定型検証はプログラム/CI、AIの稼働時間やコミット数より成果・安全性、重複や有料実行を避ける。

## 5. 開発環境の再構築（Plus / Codex / 人間共通）

1. GitHubの同一アカウントでrepoへの読取・書込権限を確認。ChatGPT Plusの個人側でGitHub連携を再確認し、必要なら再接続。Business側の会話・プロジェクト指示・ファイル/自律タスク・接続権限が自動移行するとは仮定しない。必要な会話の手元控え、GitHub、Vercel、Supabaseへの本人アクセス、バックアップを解約前に確認する。作業用環境に秘密値を貼らない。
2. 開発用clone（作業中の端末/ブランチを上書きしない）:

```bash
git clone https://github.com/stsofbbl/pickcircle-sports-prediction-league.git
cd pickcircle-sports-prediction-league
git fetch origin --prune
git switch codex/vercel-release-candidate
git pull --ff-only
git status --short --branch
git rev-parse HEAD
git log -5 --oneline
# 作業ごとに最新releaseから専用ブランチを作る。既存PRと重複しないか先に確認
git switch -c codex/your-task-name  # your-task-name を置換
```

3. Node.js 22（CIと揃える）、Python 3、Git、Chrome/Chromium、Deno 2、PostgreSQLサーバ/CLI（隔離試験用）を準備。静的アプリはnpmやパッケージマネージャ不要。CIはubuntu-latest。新規の有料サービス・有料実行環境を自動契約しない。
4. **本番接続事故を防ぐローカル環境**: releaseには承認済み公開クライアント設定が入っているため clone しただけで安全な模擬環境とは限らない。隔離テストは既存fixture/モックの使用を優先。ローカルでUIを開く場合は、`supabase-config.example.js` をgitignore済みの `supabase-config.js` にコピーし、承認済みの隔離先のURLとanon public key・ローカルredirect（または設定を無効にした端末内用コピー）を準備する。SDKの通信先を検査し、本番データ/本番認証情報を使わない。ローカルはhttp://127.0.0.1:4173/。
```bash
python3 -m http.server 4173 --bind 127.0.0.1
```
5. Supabaseの新規空DB構築手順は docs/SUPABASE_SETUP.md / SUPABASE_MIGRATION_PLAN.md / SUPABASE_MANUAL_TASKS.md を参照。基本schema→RLS→必要なmigration→合成seed。既存本番にこれを再適用しない。migrationの適用済み履歴・実DB定義・ロール・バックアップ照合なしに db push / reset / seedを実行しない。

## 6. 連携/設定（値は一切記録しない）

| サービス | 設定/権限・再開時の確認 |
|---|---|
| GitHub | repo、branch、PR、Issue #42、Actions。個人Plus連携の読書き確認。CI権限 contents: read。既存トークンやSSH秘密鍵をコピーしない |
| Vercel | 現行 Git 接続、production branchを release と照合、Root Directory ., Framework Other, Install/Buildなし、Output .、hash routing、supabase-config.jsはplaceholderへrewrite。旧プレビューもあるため本番domainとdeploy IDを照合。実設定はダッシュボードで再確認。今回変更・デプロイしない |
| Supabase Auth/API | Project URL・anon public keyは承認済みブラウザ用のみ。公開設定 js/supabase-public-config.js、ローカル用 supabase-config.js は無追跡、redirectTo/emailRedirectTo/passwordResetRedirectTo、auth.enabled、sync.autoSaveKoshien、選択クラブ等。メール確認とパスワード回復、正しいサイトURL/redirect allowlistを確認 |
| Supabase Edge | 環境名: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY。特権キーはEdge/許可されたサーバのみ。delete-accountはverify_jwt=trueを前提。auto-sync固定版はverify_jwt=falseかつworker内のautomation-token検証が必須（既存README参照）。cron/Vault設定は管理画面で名前・権限・稼働を確認し値は公開しない |
| JHBF | 公式結果・日程ページ取得。利用条件、年度、対象大会、頻度、結果照合、失敗監視を確認。未承認の外部API/課金不要 |
| Google Sheets | 保留。Apps Script URL等は設定画面/既存計画参照。共有・公開設定を勝手に変更しない |

秘密値、個人情報、実招待コード、実データ、DBダンプ、JWT/refresh token、サービスロール・DBパスワード・認証メールをGitHub/Issue/CI/チャットへ出さない。リポジトリは公開されているので、引き継ぎの手順のみ記載。Git履歴全体の秘密スキャンやクラウドの権限監査は今回未実施。「漏洩なし」とは断定しない。

## 7. ビルド・テスト・デプロイ

```bash
# ビルドなし。静的HTML/CSS/JS
node --check app.js
find js -maxdepth 1 -name '*.js' -print0 | xargs -0 -n1 node --check
node --test tests/*.test.js tests/*.test.mjs
python3 -m unittest discover -s yoso-koshien-sim/tests -v
git diff --check
```

CI完全再現には .github/workflows/yoso-tests.yml の各工程（隔離PostgreSQL、権限/競合/cron、スケジュール、実ChromeとSDK、Deno Edge、固定デプロイ検証、Node全件）に従う。ブラウザやPGがないと一部Nodeテストはskipし得るので、合格数・失敗・skipを別々に記録。CIが成功でも本番DBの安全・本番アカウントの利用を保証しない。#83のCIには追加の隔離DB、ranking、復元候補等があり、releaseのCIとは別。検証用SQL・テスト用停止機構をそのままproductionに適用しない。

| 2026-12-27の検証 | 結果 |
|---|---|
| release clone HEAD・origin | 固定SHAと一致、変更前worktree clean |
| release ローカル Node 24.24.0 | 513件中501合格、0失敗、12 skip（PostgreSQL 1、Chrome 11） |
| #83 固定SHA worktree ローカル Node | 717件中694合格、0失敗、23 skip（PG/Chrome/両方） |
| release JavaScript構文 | app.js と js/*.js 成功 |
| release Python simulator | 5/5 合格（実データや正式得点変更の試験ではない） |
| release [Actions 50754162939](https://github.com/stsofbbl/pickcircle-sports-prediction-league/actions/runs/50754162939) | 12/21 push、job success。PostgreSQL、Chrome、Deno、Node含む18工程成功、PR専用whitespace step skip。ジョブログ取得不可、合格件数は直接未確認 |
| #83 [Actions 50751512660](https://github.com/stsofbbl/pickcircle-sports-prediction-league/actions/runs/50751512660) | 12/21、全25ステップsuccess（隔離DB, ranking, Chrome, Deno等）。ジョブログ取得不可、件数は直接未確認 |
| Vercel commit status | 対象releaseで3プロジェクトのsuccess、GitHub test check成功、Supabase Preview checkはskip |
| 本番GET | HTTP 200、index.html, manifest.json, styles.css, app.jsおよび参照JS計15ファイルの内容がreleaseと完全一致。公開/ローカル接続configは比較対象外 |
| 本番ブラウザ | ログイン/新規登録切替ボタン、メール・パスワード入力欄、再設定ボタンと「現金を賭けないポイントゲーム」表示を確認。認証・登録・メール送信・データ操作はしていない |

本番反映（次回以降・必要性と承認ありの場合のみ）: 最新HEAD/作業者とPR照合 → 小さいPR → CI全工程/実機・隔離DB・独立レビュー/必要ならbackup/rollback演習 → releaseに指定SHAで統合 → push CI/Vercel status/公開ファイル照合 → 専用テストアカウント受入 → #42に差分・検証・rollback記録。DB変更は明示承認・実バックアップ/復元手順・大会/競技ごとの正式仕様を確認してから。障害時は対象コミットのrevert（DB変更を含む場合は別の検証済みデータ保全手順が必要）。本資料の作成では機能変更・本番反映をしない。

## 8. 技術品質・不具合・リスク

| 優先 | 評価 / 根拠 | 対処・完了条件 |
|---|---|---|
| P0 | 新規オンライン大会がガードで明示的に停止。#56/#58未公開 | 過去甲子園を不変、新規専用draft作成・再取得・権限、競合、防重複、49校/年度/スケジュール/公開許可を隔離DB/HTTPで確認 |
| P0 | #61の40001による業務競合HTTP再試行リスク。履歴上の隔離再現と本番catalog読取の指摘。現時点の本番障害発生は未確認 | #62のPT409候補を独立検証、実ロール/実DBバックアップ復元、正式適用前承認、真のserialization failureと区別 |
| P0 | 実スキーマ/RLS/Edge/バックアップの確認と総合切戻し未完。#83の合成復元では実本番・全書込停止・バックアップ後更新保全を証明しない | RLS/FK/trigger/権限/cron/auth/関数の実定義照合、元と隔離復元先で一致、受付停止→進行中完了待ち→最新退避→復元・保全→再開、停止時の復旧/監査。実データは持ち出さない |
| P0/P1 | 非甲子園の共有未実装。新旧の保存・削除を混同する危険、#64の旧コードはreleaseでscope強化済み | 甲子園と汎用のactor/club/preset/eventをDBでも分離。別クラブ管理者、期限、退出/再加入/削除/遅延応答/旧UI、結果の保全を確認 |
| P1 | 結果承認のhalf/unanimousは本番未対応。#47大規模Draft（丸ごと適用不可） | admin方式でMVPを定義。多数承認が必要なら独立の小PR、競合・ロック順・性能、認証投票/取消・監査 |
| P1 | app.js 9,042行、styles.css 4,401行、data-service.js 1,525行。グローバル状態・DOM描画・テンプレート・複数非同期状態が密結合。innerHTML箇所が多い（app.jsで34行一致、escapeHtml等の対策もあり） | 大改変を避け、テストと境界単位で分割/型・入力契約を追加。XSS・CSP・セッション・直接RPC権限の独立監査。これは構造に基づく潜在リスク、侵害の認定ではない |
| P1 | ブラウザlocalStorageとオンライン経路、承認済SDK/CDNへの依存、実DBmigration履歴。51 migrationと基礎SQLの二重管理。古いドキュメントの基点 | 正式構成確認、SDKバージョン固定/更新管理、旧端末移行の手順と復旧試験、migration ledger/適用順・現状を更新。秘密・ユーザーデータ保持 |
| P1 | フリー/有料枠・運用コスト未確認。Vercel 3 deployment statusはコストゼロの根拠ではない。Supabaseメール/ストレージ/転送/Edge/cron、GitHub Actions、外部API・ストア費用 | オーナーが契約/請求画面で現利用と上限を確認。課金・上限変更は承認、不要な定期実行を見直す。cronはactive Koshienで絞る履歴（20261124060000）を確認 |
| P2 | 端末用Web/PWA manifestあり、service workerなし、ストア配布・規約/プライバシー、通報・個人情報削除の運用ポリシー、収益計測、サポートの完成証拠なし | モバイル実機、アクセシビリティ、障害時案内・ユーザー支援、ストア/事業化レビュー。ポイント制を維持し新規費用/契約の承認を得る |

## 9. 既存Issue/PRと取り扱い

取得したオープンPR10件を照合（全件assigneeなし。PRの作成者・最新HEAD・進捗確認の上、再開時に重複作業を防ぐ）。

| PR/Issue | 状態・対応 |
|---|---|
| #42 | 正本ロードマップ、今回の資料リンクを追記する |
| #56 / #58 | オンライン新規甲子園draft、未公開・Draft。#58 head 6a6ed4ce |
| #61 / #62 | 業務競合HTTP、未公開・Draft。#62 head 40612063 |
| #59 / #60 | 汎用順位予想MVP、未公開・Draft。#60 head 0ed9bacd。契約・SQL試作・画面統合/復元を#83で検証 |
| #63 / #82 / #83 | 検証専用・マージ禁止。#63 26c0ee0b、#82 2683d13b、#83上記SHA。#83は#92まで取り込み済み、最新#93を未取り込み。別コピーで差分・競合を解消 |
| #64 | 保存/削除スコープ。現行コードに既修正部分あり、実権限/旧UI/汎用を再検証 |
| #47 | オンライン共有承認、Draft 0b37fc9b。多数決は別段階。大規模一括マージ不可 |
| #31 | 1e325f8f、過去報告では目的の本番SQL反映済み。実catalog/履歴を照合するまでSQL重複適用禁止 |
| #5 / #2 | 92b91795 / ddb57e6b、旧 codex/supabase-mvp 向けドラフトUI。現行コード/履歴と比較、未統合と未実装を同一視しない |
| #65 | AI/CI効率化。承認条件と安全性を最優先 |

## 10. MVP完成・正式公開ロードマップ（推奨、工期は未見積）

### P0 — 安全な開発再開・Web MVPの必須条件
1. Plus環境でGitHub読書き、clone、ランナー制限を確認。#42/全PR/CI/本番/HEADを再取得。既存作業と排他。release固定点でNode 22、PG/Chrome/Denoまで再実行。障害、skip、判定を残す。
2. **最優先の具体タスク**: release #93（253d1094）と #83（3f2708f2）の差分を隔離作業枝で照合し、#92までの表示保全＋#93ランキング選択/同名識別を #83 の汎用順位・甲子園回帰と両立できるか検証。検証側の新機能フラグは無効のまま。#83担当者による更新と重複時は読み取りに留め次へ。既存公開・保存・score不変、全CI成功が完了条件。#83/他PRを一括マージしない。
3. #62→#58→#60の順で差分を独立レビュー（#83記録に従う）。実バックアップと別隔離DB/ロール/旧新API、全書込経路停止・現行処理の待機・退避後の更新保全・復旧を確認。必要なDB変更前にオーナーの明示承認を得る。保存/公開フラグを急がない。
4. #58の新規大会・49校/年度・受付・締切・確定が安全に成立。#60のranking_v1 1形式だけを多競技MVPとして承認/具体化。6競技を初期対応として採用するかは仕様レビューで決める。固定済みルールで別端末/本人・他者の権限、2会員の予想、締切後公開、管理者結果確定、同一ランキング。過去の甲子園結果・得点・利用者データが不変。
5. 限定利用者によるテスト: 2クラブ、管理者/会員/退会者、同名、招待、再読込、期限、通信断、切替、登録/復帰、実機、公式結果異常、復旧。各ケース証跡とリリース/rollback手順を揃え、テスト専用アカウントで実施（実ユーザーデータを変更しない）。

### P1 — 正式Web公開、運用
- 障害・エラー・同期遅延検知、料金警戒・バックアップ/リストア、管理者手順・サポート。公開範囲/規約・プライバシー/アカウント削除、荒らし対策/通報、スポーツデータ利用条件。実機で導線・アクセシビリティ、他競技テンプレート・主催者運営負担の改善。KPIは招待→参加→初回予想→結果閲覧→次大会参加、運営工数、障害率を推奨（実測はまだない）。
- 完了条件: 上のP0を承認済の実環境で受入、RLS/データ保全証跡、対応範囲・利用条件・サポート、運用・費用上限・切戻し承認。単にURLが存在することではない。

### P2 — ストア・事業化
- Web MVPを安定させてからiOS/Androidの配布方法/技術選定（PWA改善・ラッパー等は未決）、ストア用設定/審査・プライバシー・年齢/決済/広告の審査要件を確認。現金賭博なし、ポイント換金なし。収益化は広告/有料付加機能等を別企画として、費用・契約・法令/規約はオーナー承認。継続率・安全性と実収益で判断する。

## 11. 文書マップ・再開時プロンプト

| 資料 | 場所 |
|---|---|
| エージェント作業規則/コンテキスト | AGENTS.md, CONTEXT.md, README.md（古い公開先は注意） |
| 甲子園正式ルール唯一の正本 | docs/KOSHIEN_2026_RULES.md（過去会話の未決記述で上書きしない。決勝の近似30点等は最新版の正式仕様を読み、追加解釈が必要な場合は確認） |
| 設計/試験 | docs/KOSHIEN_2026_LIFECYCLE_SPEC.md, KOSHIEN_2026_PHASE2_DRAFT_SPEC.md, KOSHIEN_2026_E2E_TEST_PLAN.md, KOSHIEN_2026_DELIVERY_PLAN.md |
| Supabase/移行/運用 | docs/SUPABASE_SETUP.md, SUPABASE_MIGRATION_PLAN.md, SUPABASE_MANUAL_TASKS.md, SUPABASE_KOSHIEN_MATCH_RESULTS_RUNBOOK.md, SUPABASE_KOSHIEN_PHASE2_DRAFT_RUNBOOK.md, supabase/deployments/koshien-auto-sync/README.md |
| Vercel/共同開発 | docs/VERCEL_DEPLOYMENT.md, docs/WORKFLOW.md（後者のブランチ記載は旧） |
| 汎用順位契約・試作 | #83 branch の docs/RANKING_V1_CONTRACT.md、prototypes/ranking-v1/、supabase/release-candidates/、tests/sql、scripts/。同branchはマージ禁止 |
| 継続進捗・理由・検証 | GitHub Issue #42, #56/#58, #59/#60, #61/#62, #64, #65と各PRコメント・Actions。旧資料は資料名/所在を#42で照合 |
| この引き継ぎ | docs/plus-handover-2026-12-27 ブランチの HANDOVER.md |

Plusの新しいチャット/プロジェクトに以下を貼り付ける。環境が異なる場合、連携と権限が利用できるか実際に確認する。定期タスクは自動移行を前提にせず、利用可能性・使用枠/費用・以前の実行の停止/重複を確認してオーナーが再設定する。

> あなたをYOSO 2.0のCTO、CPO、事業開発責任者に任命します。GitHub stsofbbl/pickcircle-sports-prediction-league を正本とし、docs/plus-handover-2026-12-27 ブランチの HANDOVER.md、最新 Issue #42、release codex/vercel-release-candidate、AGENTS.md、CONTEXT.md、正式ルール docs/KOSHIEN_2026_RULES.md を読み、最新のIssues/PR/CI/本番 https://yoso-murex.vercel.app と実コード・HEADを照合してください。既存作業者・担当・ブランチ・HEADを先に確認し重複や上書きを避けてください。ポイントのみのスポーツ予想サービスとして、まず安全なWeb MVP完成を優先。既存ユーザー・得点・甲子園正式ルール・YOSOブランドを保全。#83/#82/#63は検証専用でマージ禁止。最初のタスクはHANDOVERのP0から現状に合う最優先一件。小さい作業枝で実装・必要な試験・レビュー・修正・安全な統合を進め、根拠・検証・限界・切戻し・次を#42に記録。許可のない本番DB変更、追加費用・契約・秘密の保存/開示、破壊的変更、金銭賭博や換金は禁止。AGENTS.mdに従いcommit/push/merge/deployに必要な明示許可を確認。高リスク変更は実バックアップ・隔離復元・データ保全・切戻しを事前に検証し承認を得る。実現できない検証は成功と記録しない。利用枠・料金に配慮して定型処理はGitHub Actionsへ、作業の成果を優先し、障害時は安全な独立タスクへ切り替える。
