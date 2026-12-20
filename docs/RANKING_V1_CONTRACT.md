# #59 汎用順位予想 v1 — 検討用契約（未承認・未接続）

既存の `rankingOdds` の計算を基準にした試作。実アプリには import せず、甲子園ルール・得点・DBを変更しない。

## 確認済みの既存挙動

- 正順位は 10 / 7 / 5 / 3 pt、順位違いでも上位4候補なら2pt、圏外0pt。それぞれ予想に保存された倍率を掛ける。空の予想は0。現行ローカルUIでは予想者の倍率入力も可能。
- 本番 events / predictions / results / scores は競技非限定の event_id を持つ。predictions は event_id + user_id、results は event_id、scores は event_id + player_id が一意。現存eventはkoshienのみ。
- events.status は draft/open/resultWait/finalized/archive を許容。現行 is_prediction_open は open、締切NULLまたは未来、現クラブ所属。is_prediction_public は所属かつ resultWait/finalized/archive または締切到達。よって管理者が締切前にstatusを変更すると公開条件が成立する。新形式では絶対締切を必須にし、受付開始後の変更と早期公開をDBで防ぐ必要がある。
- predictions は本人・受付中RLSでDML可能だがpayloadの候補・点数・倍率の検証なし。results と scores はadmin直接DML可。既存のfinalization guardと得点再計算はkoshien限定。これらを汎用化したと見なさない。RLSのみでは不十分。
- スコア保存は player_id を要求するが予想は user_id を使用。新形式のランキングはサーバーで所属・参加者を照合し、会員の改名・退会を含めた保持仕様が必要。

## 提案（承認前・実装本体に反映しない）

- event.rules 内に version付き設定: 候補 {id,label,multiplierTenths}。候補の名称をIDにしない。4〜128候補、ID最大64文字、表示名100文字、重複禁止。倍率0.1〜100（整数tenths）。これら上限は暫定で変更可。
- 管理者が倍率を受付前に設定して固定する方式を提案。旧ローカルUIの自由入力とは異なるため要承認。予想者から倍率・得点・所有者を受け付けない。
- predictions.payload: {version:1,candidateIds:[4つの異なる候補ID]}。結果も同型。4枠完了必須は新形式の提出条件案であり、旧ローカルの部分入力は変更しない。
- 得点基礎は既存式のまま。小数誤差を避け scoreTenths に整数化。検証コードは既存式を抽出して比較し、正常入力の点数一致を検証する。
- 今回は純粋関数のみ。サーバー側を実装する場合は確定済みルール・倍率・締切・候補の不変性、revision、同一クラブの本人ID、ロックと権限の検証を原子的に実行する。ブラウザから送られたscoreを正本にしない。
- 受付前のルール編集、受付後の締切変更不可、結果確定・再開・退会の監査、同点順位、未提出者の扱い、公開範囲は次段階で仕様決定。現状の直接DML経路を放置してオンライン化しない。
- 実DB変更とデプロイはバックアップ確認・明示承認後のみ。新しい有料サービスなし。

検証: `node --test tests/ranking-v1-contract.test.js`。試作は `prototypes/ranking-v1/contract.cjs` に隔離。

## 保存・公開制御の隔離試作（未承認）
`prototypes/ranking-v1/save-visibility.sql` は migration ではない。新しい識別子 ranking_v1 のみ対象とし、既存 rankingOdds ローカル型や甲子園を切り替えない。draft→open→締切後resultWait の最小範囲。直接INSERT/UPDATEでも締切・候補・倍率・本人・所属を検査し、受付開始後はルール・締切を固定する。既存公開RLSにrestrictive SELECTを重ねる。結果・得点の書込および大会削除は暫定的に拒否し、未実装の確定・再開・退会を許可した扱いにしない。
実際の本番RLS条件を反映した合成fixtureで検証。完全な本番schema、並行トランザクション・ロック競合・退会やクラブ削除、実HTTP、確定処理は未検証。draft→open時のレビューrevisionや安定IDによる冪等作成も次段階。新規受付制御の時計はDBのclock_timestampを使用するが、既存RLSのnow()により長時間トランザクションでは公開が遅れる可能性がある。実DBに適用しない。

### 並行処理の検証追加
CIで同じ合成fixtureを専用DBにのみコミットし、独立したpsql接続で実際の親行ロック競合(55P03)、再試行、締切前に開始した長時間トランザクションのnow()と実時計の差、受付済み保存と締切後の状態遷移の直列化を検証する。締切判定は保存時点、確定待ち遷移は親行ロックの解放を待つ。所属変更との競合、結果確定、HTTP統合、完全な本番schemaは引き続き未検証。本番接続なし。

## サーバー側結果確定の隔離試作（未承認）
`finalize.sql` は保存制御に追加する試作。既存 scores.player_id は本番の players(league_id,profile_id) 一意制約を利用して解決する。提出者のみ採点し、退会後も歴史的playerが残る場合は集計対象にする案（未承認）。未提出者・同順位の順位表示は別仕様。締切後 resultWait の管理者にのみレビューrevisionと確定RPCを公開。親行・実行者の所属・対応player行をロック。保存された予想と候補倍率でSQL計算し、結果・点数・private receipt・状態変更を同一トランザクションで書込。同一revision+同一結果の再試行は既存receiptを返す。異なる結果や直接DML、早期確定、監査なしの再開は拒否。強制的な途中失敗で全書込とpermitが消えることを隔離テストする。実アプリ、実Auth/HTTP、全本番制約、所属削除/クラブ削除競合、確定競合試験は未完。削除/再開運用は未承認のためブロックしたまま。正式migrationではない。

### 得点実装の照合・確定競合
`verify-ranking-v1-score-parity.cjs` は実SQLと既存JS試作エンジンの全720ケースの得点・明細一致を確認する（6候補から4つの順列360×結果2パターン、倍率境界を含む）。独立DB接続から同一reviewの確定RPCを同時に実行し、後続が親行ロックを待ち、同一receiptを回収することも検証。DBは使い捨てCIのみ。実アプリには未接続。

## 所属変更・履歴保護（隔離試作）
`membership-integrity.sql` は予想の保存時に現在の有効所属行をロックし、historical playerの複合FKをprivate bindingに保存する案。表示名変更や退会時の匿名化を許容しながら、予想を保持したplayerのID・所属・profile付け替えや削除を拒否する。既存のクラブ削除は未承認につきランキング大会がある場合は引き続き拒否し、部分削除は許さない。本番から取得した5関数（退会匿名化、owner退会拒否、会員削除、owner確認、クラブ削除）を合成fixtureに再現。直接SQLによる架空auth.users削除と所属解除の並行試験で確認する。実Auth endpoint、完全schema、全既存FK/triggerとの互換性、監査付き削除/再開は未検証。実DBに適用しない。

## 接続API試作（未承認・本体未接続）
`api.sql` は同一クラブ・大会・期待actor IDをサーバーで照合し、一覧（上限100、超過通知）、本人予想保存、単一statementの表示snapshot、管理者review/finalizeを提供する。既存RLS・トリガーは維持。snapshotは締切前に他者予想を返さず、結果確定後のランキングはDB保存値を使用。公開予想はhistorical player ID/表示名で返し、他者auth UIDを追加返却しない。同点は競技順位方式（1,1,3）を暫定採用、公開snapshot上限200人は暫定で超過時拒否。`api-client.cjs` は既存契約検証を再利用し、選択世代・actor・club・event IDを前後照合。通信失敗時にローカル保存や自動再試行へ切り替えない。実際のRPCは未公開。新規大会作成・受付開始・締切処理の専用API、実Auth/HTTP、画面接続、監査付き再開/削除は今後。既存の直接DML保護は試作の範囲に限る。

## 大会管理API試作（未承認）
`management.sql` を `api.sql` の後に適用する隔離検証。作成用UUID v4/v8は呼出側が保持し、同一ID・作成者・完全一致するdraft内容のみ復旧。異なる内容や他クラブのID衝突は拒否。管理者の編集・受付開始はDB revisionで確認し、直接DMLをprivate permitで拒否。受付開始後は既存ルール固定を維持し、締切到達後のみclose（resultWait）を実行。同じrevisionの受付開始・同じcloseの再試行は既存状態を返す。名前120文字・競技コード32文字は暫定。作成IDは同一操作内で保持する必要があり、別端末の別IDによる重複を自動排除する仕様ではない。編集通信失敗後は再読込して確認する。管理APIを実際のアプリへ接続していない。監査付き再開・削除、実HTTP/Auth、完全な本番schemaの検証は未完。本番適用不可。

管理APIの並行試験を追加。同一UUID・作成入力の同時createでは一つのdraftのみ生成されること、編集トランザクション中に開始された旧revisionのopenは編集commit後に拒否されること、最新revisionで開いた後の編集は拒否されることを実DBの独立接続で検証する。対象は使い捨てCIのみ。

## 実HTTP統合試作
GitHub Actionsの使い捨てDBで、既存の固定バージョンSDK 2.119.0、PostgREST v12.2.3、GoTrue v2.189.0を再利用。GoTrueは別の使い捨てDBとし、実signup/login発行のUIDをランキングfixtureのauth.users/profiles/membership/playerに合成登録する。10 RPCを実SDKから通し、2人の予想、締切、確定、ランキング、同一ID/revision再試行、別クラブ、署名不正・期限切れJWT、匿名、除名後のアクセス、セッションrefresh/再取得を確認する。既存甲子園fixtureの指紋比較も行う。Auth triggerや実本番のメール/OAuth/完全schema、ブラウザUIはこの試験の対象外。外部ネットワークはSDK/固定Dockerイメージの取得のみ。本番接続なし。

初回HTTP CIで以前のPostgREST digestがregistry not found。v12.2.3タグを取得後、実際のRepoDigestをログに記録して同一実行内で固定する方式に変更。取得できない場合は停止する。恒久的なdigest固定は実際の取得結果を確認後に行う。

## HTTP競合エラーの修正
実HTTPで古いrevisionのopenが10秒でタイムアウトしたログと、PostgRESTの40001再試行仕様を照合した。業務上の決定的な競合（作成内容不一致・編集/開始revision不一致・確定review不一致・確定結果不一致）に限り `PT409` を返す。実際のDB serialization failureは変更しない。https://supabase.com/kb/troubleshooting/high-cpu-and-infinite-transaction-retries-when-using-custom-error-codes-in-rpc-functions-77326b および https://docs.postgrest.org/en/v12/references/errors.html を参照。HTTP拒否応答の速度・状態不変・確定後の異なる結果拒否も検証する。本番未適用。既存甲子園コードは対象外。

## 画面接続準備：表示モデルと操作制御
既存 `app.js:renderRankingOddsForm` は全参加者の予想・倍率を入力でき、`confirmSave` はローカル保存、ランキングは端末計算。オンライン形式にそのまま流用しない。`view-model.cjs` はサーバーのsnapshotから候補、本人予想、公開予想、確定得点と内訳、許可された操作だけを生成。名前はHTMLではなくプレーンテキスト。サーバーの確定得点を再計算しない。`controller.cjs` は scope generation、操作中の重複拒否、明示review（結果とrevisionの固定）、サーバー応答後の再読込、失敗時の画面データ無効化を担当。書込応答確認後に再取得が失敗した場合と、書込そのものが未確認の場合を区別し、自動再送やローカル保存に切替えない。選択変更・ログアウト時にselectを呼ぶ必要あり。作成IDは呼出側が保持する従来契約のまま。単体試験と既存GoTrue/SDK/PostgREST統合試験で同じcontrollerを利用する。既存画面、HTML、CSS、本番DBは変更していない。実ブラウザの描画とイベント結線・認証ライフサイクル・作成ID永続化・仕様承認は未完。

### 独立ブラウザ画面の試作
`panel.cjs` は既存画面に未接続の最小DOMパネル。本人予想（4枠・重複拒否）、公開予想、管理者の受付開始確認・締切処理・結果確認・明示確定、確定ランキングの表示に対応。DOMはtextContentで生成し、候補名や表示名をHTMLとして扱わない。画面側の権限制御はサーバー検証の代替ではない。`verify-ranking-v1-browser.cjs` は同じcontrollerを固定module allowlistで読み込み、実Chromeとmock RPCにより操作・表示・ログアウト後の破棄を検証。実HTTPは別の既存統合試験。新規大会作成・設定編集フォーム、実アプリ内ナビゲーション・認証配線・端末実機E2Eは未完。本番HTML/CSS/JSへの接続やデプロイは行わない。

### 設定編集フォーム
`draft-form.cjs` は候補IDを名称と分離した作成/編集フォーム。倍率は整数tenths、日時は明示タイムゾーン。既存候補の改名でIDを変えず、受付開始review中の編集フォームでは開始ボタンを隠し、保存後はreviewを再取得する。描画世代とDOM所属を照合し、取り外したボタンから旧reviewを実行しない。実Chrome mock RPCで編集と既存操作を検証。実アプリへの接続は未完。

### 独立大会一覧・新規作成
`workspace.cjs` は既存controller/APIを利用する独立の大会一覧・選択・作成パネル。作成の通信失敗時は同一ID・同一入力をメモリに保持し、再取得後のみ同一リクエストを明示再試行。確認中の別大会作成は停止する。ログアウト/クラブ変更/リロードで保持情報を破棄するため、ページをまたぐ復旧や別端末での重複排除は未対応。管理者表示はホストのrole hintであり、サーバー認可を代替しない。実Chrome mock RPCで作成の失敗/再取得/再試行、一覧からの選択、ログアウトを検証する。既存アプリのナビゲーション・Authイベント・本番DBは未変更。

### タブ再読み込み後の作成復旧
`creation-journal.cjs` はsessionStorageにユーザー/クラブ別の作成ID・大会設定のみ保存し、書込確認後に初回RPCを送信。再読込や同タブの再選択時は未解決情報を復元し、再取得後のみ同一ID・内容で再試行する。確定応答と再取得の完了時に該当記録だけを消去。他ユーザー/クラブの記録は画面に出さず、認証トークン・予想・得点は保存しない。タブ内の大会設定はログアウトしても復旧用に残り、タブ終了・storage消去・別端末間での復旧は保証しない。storage不可・破損時は新規作成を停止（勝手に記録を消さない）。同一ブラウザタブの再マウントとscope変更をChrome試験に追加。既存本体未接続。

### 既存アプリとの接続境界
`host-bridge.cjs` は実ソースで確認した `YosoSupabase.client()/sessionUser()` と `YosoDataService.league.listMyClubs()` を再利用し、明示されたオンラインactor/clubに対して前後で実sessionと所属を照合する接続アダプタ。管理UIのrole hintは選択クラブのmembership_roleだけから判定し、他クラブ役割・user_metadata・ローカルログインを使わない。非同期の古いscopeは世代チェックで棄却。ホスト側は `applyOnlineAuthUser` のID変更、`handleSupabaseAuthEvent` のSIGNED_OUT/PASSWORD_RECOVERY、`saveActiveClub` のclub変更、クラブ削除/除名/所属再取得、画面離脱時に同期的invalidateを先に呼び、明示的な画面起動時にopenを呼ぶ契約。既存の認証イベント内から追加認証通信を開始しない。ホストへの実際のhook登録とbundle/画面配置は未実装（現行app.js/index.html/CSSの変更なし）。本番認証/DB変更なし。6件の接続単体試験を追加。

### 既存大会編集ページへの無効状態の接続
`js/ranking-v1.generated.js` は固定module allowlistの決定的生成物（CIで再生成一致を確認）。`index.html` にhiddenの独立sectionを置き、`host-entry.cjs` の定数 RELEASE_ENABLED=false により入口を無効化する。URL、localStorage、環境設定から有効化できない。既存app.jsは有効時のみrenderPageでscopeを同期、ログアウト・パスワード回復・club変更・所属再取得・削除/権限変更の手前でinvalidateする。明示クリックなしにRPCを開始しない。現段階は試験branchのみで本番未反映。実Chrome mock試験で無効時にmountしないこと、有効テスト時の画面離脱/club変更で破棄することを検証。実ブラウザと実DBの一体E2E、外部端末による除名の即時通知、全auth経路、正式UI/仕様は未検証。フラグは認可の代替ではない。リリース時までfalseを維持する。

追加の接続検証: 実index.htmlからhidden sectionを抽出し、実CSS・実生成bundleをChromeで読み込む。無効状態の入口が非表示で、接続も開始しないことを確認する。app.js実関数を抽出したNode試験で無効フラグ時のrenderPage、クラブ不一致、auth ID切替時のinvalidateを確認する。全アプリ起動の実DB E2Eではない。

### 実ブラウザからDBまでの一体検証
既存の使い捨てGoTrue/PostgREST/DBと固定SDKを再利用する `verify-ranking-v1-browser-http.cjs` を追加。Chromeの独立profile3件とローカルHTTP proxyを使用。実生成bundleのコピーだけを有効化し、実indexのsection・CSS・既存Supabase client/data-service・app.jsのhost関数を読み込む。管理者・会員・別クラブで実ログインし、大会作成、受付開始、別ブラウザの予想、締切公開、確定、ランキング一致、除名後の再取得拒否、画面離脱・ログアウトを検証する。周辺の本体画面/認証イベントは合成ホスト、list_my_clubsは合成契約、GoTrue DBは別。完全なアプリ起動や本番schemaの再現ではない。既存の実HTTP/SQL試験とlegacy指紋比較も維持。チェックインされた有効化フラグはfalseのまま。

### 本番生成列との互換性（2026-11-27・未適用）
本番のカタログを読み取り専用で照合し、`scores.total_score` が `numeric(12,3)` の5得点列の和を自動生成するSTORED列であることを確認した。従来の試作はこの列へ直接INSERTしていたため本番互換ではなかった。試作の単一順位得点は既存の `phase1_score` に収納し、他4列は既存のdefault 0、合計はDBに生成させる（収納先は技術的な暫定マッピングであり採点式・倍率・順位仕様は無変更）。生成列を直接書き込む旧方式がSQLSTATE 428C9で拒否されること、正常確定で生成合計と明細が一致すること、実HTTPで書換えが拒否されることを使い捨てfixtureで検証する。実カタログ上の甲子園再計算トリガーは非koshien大会を早期returnする。完全な本番スキーマでの検証および仕様承認は引き続き必要。

### 本番コアテーブル・既存トリガー互換fixture（2026-11-27・未適用）
本番カタログから6テーブル（events/predictions/results/scores/players/league_members）の列順・型・NULL・default・identity・生成式・PK/UK/FK/CHECKを取得し、合成データのfixtureに反映。既存8トリガーと依存する甲子園確定permit・再開監査の2テーブルも定義を取得して組み込む。既存テスト用データのみを先に投入し、甲子園の直接確定拒否を確認した後、同一fixtureで既存のranking SQL・実HTTP・Chrome試験を実行する。非甲子園の得点処理が既存甲子園再計算トリガーに干渉されないことを確認する意図。甲子園固有の全関連テーブル/関数・全RLS・全認証schema・全既存データを復元する試験ではなく、本番適用の代替ではない。データ・シークレットを取得せずDDLのみ。採点や本番DBは変更しない。

### コアRLSと連鎖削除の検証（2026-11-27・未適用）
`07f23f74` の実CIで、本番同様の scores.player_id ON DELETE CASCADE により、プレイヤー削除が外部キーの前に順位得点保護トリガーの42501で拒否されることを確認した。保護は変更せず、テストはこの正確なエラーメッセージまたはFK拒否を受け入れ、直後に予想・得点・結果・確定receipt・player bindingとプレイヤーIDが不変であることを検査する。6主要テーブルの本番17RLS policyとData APIのSELECT/INSERT/UPDATE/DELETE権限を合成fixtureへ反映（その他のACL・全schema・Auth構成は再現しない）。重複していたfixtureのmember read policyを削除し、anonと除名後の6テーブル直接読取拒否を追加。変更はテスト/文書のみ。本番RLS・採点・履歴保護の実装は変更しない。

### 読み取り専用の本番基準チェック（2026-11-27）
`prototypes/ranking-v1/preflight.sql` は、本番で実行済みの単一SELECT（16項目すべてtrue）を固定する。主要6テーブルの列49・制約25・policy17・trigger8（関数本体hash/owner/security設定含む）・role×table権限18組・関連関数9件を件数とfingerprintで照合し、名前衝突/既存ranking event/会員とplayer/profile整合/RLS有効を再確認する。search_pathは実測 `{public,extensions}` と一致必須。DBデータや秘密情報を出力しない。#58/#60適用前の基準であり、#58の承認済み変更後は意図された差分と他のdriftをレビューして再基準化すること。falseの場合は停止、勝手に修復・hash更新しない。全schemaや全関数、認証設定の代替ではない。候補SQLの本番適用を許可するものではなく、復元可能なbackup、完全schema検証、正式仕様承認が別途必要。

### #58 適用後から #60 適用前までの照合（隔離復元用）

1. 変更前に従来の `preflight.sql` で16項目を確認し、結果を保管する。バックアップを非公開の別DBに復元し、適用順と切戻しをリハーサルする。
2. `node scripts/ranking-preflight-after58.cjs` で比較用の単一SELECTを生成する。このコマンドはDBに接続しない。#58 適用後の復元先で `search_path=public,extensions` の読み取り専用トランザクションから実行する。検査トランザクション内で `SET LOCAL row_security = off` を指定し、行の非表示が起こり得る場合はエラーで停止させる。この指定で閲覧権限は増えない。21行すべてが true であることを確認する。欠落・不一致・エラーがあれば停止し、基準値を変更せず差分を調査する。
3. `inspection_visibility` は件数を参照する4表で検査ロールに行単位の制限が有効なら失敗する。残る追加4項目は events の取込用一意制約と、開始条件・組合せ確定・公開許可を守る3トリガー。対象テーブル、列、実行タイミング、関数本体、実行権限などが一致したオブジェクトだけを元の16項目の集計から除く。関数の所有者とテーブル所有者の相違、所有者以外への実行許可も要調査とする。

`node --test tests/ranking-after58-postgres.test.js` は一時DBで #62 の適用SQLと #58 の6ファイルを順に適用し、変更前と変更後のダンプを同じ隔離クラスタの別DBへ復元する。主要6表のデータと検査対象の定義を比較し、両方で順位予想の保存から確定・切戻しを試験する。合成データに含まれる既存の順位予想大会など、本番基準を満たさない項目は失敗のまま維持する。

変更後の復元先では、#60 導入の前後で、#62 の5つの競合処理が PT409 を返し、#58 の日程同期3関数が URL の年だけが違う場合と開始日時の年だけが違う場合をそれぞれ拒否することも確認する。別トランザクション内で日程・取込・公開許可の切戻し候補と #62 の切戻しを実行し、競合処理が 40001 に戻ることを確認してからトランザクションを破棄する。この切戻し候補は #58 の最初の3マイグレーションを撤回しない。

同年度の合成日程34試合では3関数の再送前後で試合・結果・得点が変わらないこと、終了済み2試合の開始時刻と結果欄の一致、得点の維持を確認する。33試合目の結果欄が欠けた場合は先行する書き込みも残らないことを検査する。試験中だけ補助テーブルに列と権限を追加し、検査後に戻す。全スキーマ、クラスタ共通ロールの復元、実認証、外部通信、実際の日程取込の正常系は別途検証が必要。検証専用PRの公開フラグは無効のまま維持する。

### 別クラスタへの復元と認証の照合（隔離試験）

同じ試験で、合成の予想・確定記録を含むダンプを PostgreSQL 16 以上の別クラスタへ復元する。認証用の接続役は NOLOGIN・NOINHERIT とし、匿名と会員への切替だけを許す。同じ接続の次のリクエストに本人情報が残らないことも検査する。実サービスのロール構成を指定するものではない。

- `tests/sql/ranking-restore-identity.sql` は読み取り専用の補助照合。復元元と復元先でバージョンを揃え、読み取り専用トランザクション内で `SET LOCAL search_path=pg_catalog` として実行する。関連ロール・直接および間接の所属・auth スキーマ・本人識別関数・ロールと対象DBの `search_path` と `row_security` 設定の5区分の件数とダイジェストを非公開で比較する。区分欠落・不一致・エラーは停止して調査する。一致だけで権限の妥当性は判断できない。
- 既存18区分の照合では、合成試験のみ非公開2スキーマ・5テーブルの NULL 権限を PostgreSQL の所有者既定値として比較する。明示的な権限は維持し、余分な付与を検出する。公開前の固定SQLに例外を加えない。
- 実バックアップ、認証プロバイダー設定、セッション復旧、既存データを保持した本番相当の切戻しは別途確認が必要。実ユーザー情報や秘密をCI・GitHubに持ち込まない。

### 順位予想の書き込み停止と再開（合成DB専用）

`node --test tests/ranking-after58-postgres.test.js` は、予想提出後のデータを隔離DB `ranking_hold_test` に複製し、`tests/sql/ranking-hold-apply.sql` と `ranking-hold-resume.sql` を検証する。過去のバックアップを上書き復元すると取得後の提出分が失われるため、同じデータを保持したまま書き込みを止める試験とする。

- 大会・予想・結果・得点の4表に対し、順位予想の行変更だけを拒否する。管理者権限で実行される作成・受付・結果確定も対象。確定済みの同一結果の再送は既存の確定記録を返せる。
- 切替時は4表のロックを直ちに取得できなければ中断する。処理中の提出を維持し、再開失敗時は停止状態を維持する。停止中も本人の予想と公開済み順位を読める。甲子園の合成予想の更新試験はロールバックする。
- 両SQLは試験専用。本番向け移行や完全な書き込み停止手順には使わない。切替時は共有表に短時間のロックが必要で、実際の負荷、クラブ退会・アカウント削除に伴う連動更新、外部同期、再開時の締切超過対応は別途検証する。

### 受付後メタデータ固定候補（隔離試作のみ・正式仕様未承認）
既存の draft 限定編集とレビューrevisionを維持するため、management guardに受付開始後の大会行のメタデータ変更拒否を追加する候補。statusとサーバー更新時刻を除く行全体を比較し、既存のclose/finalize RPCとそのpermit検証は変更しない。旧競技・甲子園・得点計算には影響させない。直接UPDATEの拒否をopen/resultWait/finalizedのSQLと実SDK HTTPで検証。並行ロック試験はメタデータ変更ではなくSELECT FOR UPDATEで同じ親行ロックを取得する。正式仕様の決定や本番DB適用ではない。

### スマートフォンの締切入力（隔離UI）
大会作成・編集はブラウザ標準のdatetime-localを使用し、日本時間と明記。端末のタイムゾーンに依存せずUTCの同一instantへ変換し、既存設定の秒・ミリ秒も無編集時に保持する。APIの明示タイムゾーン契約・DBの締切判定は変更しない。日付繰上がり、閏日、不正日付、既存設定の保持を単体/Chrome試験へ追加。既存ローカルUI・甲子園は変更しない。正式仕様未承認、release flag=false。

### 導入後検査の準備（未承認・未適用）
`prototypes/ranking-v1/release-manifest.json` は隔離CIで使う5つのSQLの順序と6ファイルのblobを固定する。 `node scripts/verify-ranking-v1-release.cjs --sql` は外部接続せず、最終26関数の本体ハッシュ・権限・search_path、private schema/4テーブルのACL・RLS、6トリガー、restrictive policy、player一意制約を確認する読み取り専用SQLを出力する。8項目すべてtrueを必要とする。実装済みポリシーの全内容、FK全体、完全schemaの復元、データfingerprint、運用承認の代替ではない。適用順 #62→#58→#60、正式仕様とDB別承認まで実行禁止。試験は使い捨てDBで、意図的なanon権限付与とtrigger無効化を検知しrollbackする。SQLの本番適用、rollbackによるユーザーデータ削除は行わない。

### 現行試作の運用制限を画面へ表示（未承認）
提出者ゼロでは既存finalize SQLが拒否するため、公開snapshotが0件の場合は結果reviewを表示・送信しない。締切前の件数は引き続き非公開。既存snapshotの54000（公開予想200件超）だけを明示的に案内し、書込応答の不確実性分類は優先する。一覧100件の切詰め、大会訂正/削除不可も案内。DB、採点、公開条件、上限、削除/再開の正式仕様は変更せず、救済運用は別途承認が必要。

過去の締切は既存のDB契約で拒否される。フォームの入力時・送信直前に端末時刻で明らかな期限切れを拒否し、作成journal保存前に止める。端末時計が不正確な場合は時計確認を案内。サーバーの期限判定は引き続き正本。時刻経過や通信障害でサーバー拒否が発生した既存pending journalを自動消去する変更ではない。Chromeで過去締切を入力し、直接submitイベントでも送信・journal作成がないことを検査する。

### 作成復旧中の既存大会利用（隔離UI）
通信失敗後に作成確認が未解決でも、新規作成と当該IDの直接選択だけを停止し、既存の別大会への一覧/選択を許可する。復旧画面への復帰時は同一IDへscopeを再選択して確認済みフラグを破棄する。journalを変更・消去せず、同一ID/同内容の再取得/明示retryを従来通り維持。別クラブ/ログアウト時の破棄契約は無変更。過去締切をサーバーが拒否した際のjournal自動消去や正式な大会削除は未承認・未実装。実Chromeで未確認中の別大会閲覧、journal不変、復旧再開を検証する。

実HTTPの障害注入試験も追加する。使い捨てPostgRESTのcreate RPCが成功した時のみ、ローカルproxyがブラウザへの応答を502へ置換する。DB上のdraft 1件、別の確定大会の閲覧、journal不変、元IDの再取得、create RPC送信1回を検証する。本番通信や本番データは利用しない。

### 小規模クラブ先行版の受付定員

1大会の予想受付は先着200人。提出済みの会員は定員到達後も締切まで予想を変更できる。退会・再加入では過去の予想と受付枠を保持し、受付中に本人が予想を取り消すと1枠空く。残席数・他者の予想は締切前に返さない。予想と同じトランザクションで履歴紐付けに1〜200の枠を一意に割り当て、最後の1枠の競合でも上限を守る。本番適用前の検査では新形式の大会が存在しないことを要求する。
