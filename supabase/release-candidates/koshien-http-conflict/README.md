# #61 甲子園HTTP競合修正候補（未承認・未適用）

PR #60 の実HTTP検証で 40001 を明示した業務競合がタイムアウトし、PT409 で直ちに409を返すことを確認済み。甲子園本番RPC5件について、実カタログの関数定義から決定的競合コードだけを変更する候補。得点・状態・入力条件・その他のエラーは変更しない。

- apply.sql は関数ごとの既存/変更後のbody hash、所有者、ACL、SECURITY DEFINER、search_path、anon実行不可を検査し、5関数を1 DO文で変更する。既存定義と異なる場合は全体停止。実際のserialization failureは対象外。
- rollback.sql は逆向きの厳密なhash検査。関数の他メタデータの変更も拒否。
- 試験は実関数定義と合成した最小schemaを使用。5つの実競合分岐の変更前後とrollbackを検証。正常保存・確定分岐や本番全schemaの代替ではない。
- フェーズ2の既存状態再取得は旧40001とPT409両方に対応。その他のエラー経路は既存の動作を維持。
- #58の未適用draft-open候補は別途検討し、release manifestを壊さない。既存本番RPCの障害実績は未確認。
- 本番適用はバックアップ・完全schemaでの検証・明示承認後。正式migrationではない。Vercelはこのbranchを無効化。

実HTTP試験: 前後・rollback SQL試験に加え、同じ実関数を使い捨てDBだけに適用し、固定バージョンPostgRESTから5つのstaleリクエストが即時HTTP 409/PT409、別会員・匿名・署名不正JWTが拒否されることを確認。合成DBのデータ指紋を前後比較する。JWTはCIのランダム鍵で署名した合成トークン。本番Auth・メール・ブラウザ・正常保存全経路の試験ではない。

## リリース実施条件（未承認）

- `preflight.sql` は読み取り専用の事前・事後照合。5行すべての `pre_apply_ok=true` を適用前／rollback後に、`post_apply_ok=true` を適用後に要求。混在・欠落・権限差分は停止し、ハッシュを自動更新しない。2026-11-29 本番で事前5/5を確認済み。
- 順序は #62 → #58 → #60。#63 は検証専用でmergeしない。各段階の適用直前に対象PR HEAD・CI・本番状態を再照合する。
- Supabase組織はfree。自動バックアップや有料PITRを前提にしない。公式手順に従い、信頼できるローカル環境のCLI/DockerとDB接続で roles/schema/data の論理バックアップを取得する。DBパスワード・接続文字列・本番データ・Auth情報・Vault情報をGitHub、CIログ、チャットへ置かない。取得したバックアップは暗号化してアクセス制限する。dumpごとの取得時間・同時更新による整合性を確認し、整合性が取れない場合は承認済みの書込停止期間を別途調整する。
- 本番へrestoreしない。外部ネットワーク・cron・Webhook・通知・メールを遮断したローカルの使い捨て環境に復元し、PostgreSQLバージョン、extensions、roles/ACL/RLS、Auth/Storageの独自変更、migration履歴、Edge Functionsの構成とバックアップ対象外を確認する。Storageオブジェクト・暗号鍵・外部設定はDB dumpだけでは保護できない。復元後の件数・整合性・主要関数の指紋を確認し、隔離DBでapply→正常/競合/権限テスト→rollback→事前照合を実行する。バックアップ本体は公開リポジトリに保存しない。
- 現在のChat接続で可能なのはcatalog照合まで。バックアップ取得・完全schema復元・本番認証E2Eは未実施。別途承認されたローカル実行環境が必要。新規有料branch/project、パスワードリセット、本番restore、DB適用を無断で行わない。
- 参考（公式）: https://supabase.com/docs/guides/platform/backups 、https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore 。CLIの版・実際の引数は実行環境の --help で確認する。
