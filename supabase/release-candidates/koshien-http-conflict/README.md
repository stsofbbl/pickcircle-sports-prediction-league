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

## 復元前後のカタログ照合（読み取り専用）

- `restore-catalog-fingerprint.sql` は18分類のオブジェクト件数とMD5のみを出力する。アプリ用schema（public/yoso_admin_finalize_private/ranking_v1_private）の関数、RLS policy、trigger、relation/列/制約/index、ACL、sequence定義、enum等と、Auth/Storage trigger・policy・relation、拡張、主要role/membership、publicationを比較する。関数本体・権限明細・ユーザーデータ・秘密情報は返さない。PostgreSQL 17の本番でREAD ONLY実行し18分類の出力を確認済み。
- 信頼できるローカル端末のpsqlから、承認済みの書込停止期間のsourceと隔離restoreそれぞれに同一SQLを実行する。接続先は利用者がローカル環境で設定し、認証情報は出力しない。例: `psql -X -qAt -v ON_ERROR_STOP=1 -c 'BEGIN READ ONLY; SET LOCAL search_path=pg_catalog;' -f supabase/release-candidates/koshien-http-conflict/restore-catalog-fingerprint.sql -c 'ROLLBACK;' > private-catalog.txt`。両ファイルは暗号化/アクセス制限されたrepo外に置き、差分をローカル比較する。空出力、欠落分類、件数/指紋差異は要レビュー。管理schema/roleの環境差も記録し、安易に一致扱いしない。
- PostgreSQL 16+のcatalogを使用する。元/復元先は原則同じバージョン・拡張・同じsearch_path、同等の権限で比較する。ACLの表現や列番号、内部のdeparse差異でも不一致となり得る。指紋は簡易比較であり、完全schema等価性、テーブルデータ・sequence現在値、全role・全型・cron/job設定・Auth/Storage全設定・Edge/Vault/鍵の検証ではない。既存data-fingerprint、実データ/復元/外部設定の検査を別途実施する。バックアップ作成・復元・本番SQL適用を行うものではない。
- 使い捨て既存CI DBのprobeで同じSQLを2回実行し、一時的なanon EXECUTEとRLS変更による2分類の差異、savepoint rollback後の一致を確認する。実バックアップは未取得。

### 合成データでの論理バックアップ復元リハーサル
既存の使い捨てCI PostgreSQL内で、#62適用済みの合成fixtureを実際の `pg_dump --format=custom` で取得し、別の新規DBへ `pg_restore --single-transaction --exit-on-error` する。18分類のcatalog、全fixture publicテーブルの件数/指紋、5 RPC preflightを比較し、復元側だけでrollback後の5/5とデータ一致を確認する。GitHub-hosted Actionsの固定DB名/ローカルsocketに限定し、本番データ・資格情報・外部DBを使用しない。一時ファイルはCIの非公開一時領域に保存し、終了時に消去する。同一clusterのroleを利用するためroleのbackup/restore、完全Supabase schema、managed services、Auth/Storage、実本番backupの代替ではない。
