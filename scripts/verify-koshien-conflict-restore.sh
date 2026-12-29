#!/usr/bin/env bash
# Synthetic GitHub-hosted CI databases only. No external host or production data.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "${1:-}" = yoso_koshien_conflict_test
source_db=yoso_koshien_conflict_test
restore_db=yoso_koshien_conflict_restore_test
socket=/var/run/postgresql
work="$(mktemp -d)"
chmod 700 "$work"
created=false
cleanup(){
  # Closing stdin aborts the uncommitted lock transaction on early exit.
  if [[ -n ${lock_in:-} ]]; then
    exec {lock_in}>&-
    wait "$lock_pid" || true
  fi
  if [[ "$created" == true ]]; then
    sudo -u postgres dropdb -h "$socket" --if-exists "$restore_db"
  fi
  rm -rf -- "$work"
}
trap cleanup EXIT
psql_local(){
  sudo -u postgres psql -h "$socket" -X -qAt -v ON_ERROR_STOP=1 -d "$1"
}
# Prove the input is the expected synthetic fixture.
test "$(printf '%s\n' "SELECT count(*)=1 AND bool_and(id='conflict-event') FROM public.events;" | psql_local "$source_db")" = t
sudo -u postgres createdb -h "$socket" "$restore_db"
created=true
catalog(){
  { echo 'BEGIN READ ONLY; SET LOCAL search_path=pg_catalog;'
    cat supabase/release-candidates/koshien-http-conflict/restore-catalog-fingerprint.sql
    echo 'ROLLBACK;'
  } | psql_local "$1"
}
data(){
  psql_local "$1" <<'SQL'
BEGIN READ ONLY;
SET LOCAL search_path=pg_catalog;
SELECT format('SELECT %L, count(*), md5(coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text COLLATE "C"), ''[]''::jsonb)::text) FROM %I.%I t;',
 n.nspname||'.'||c.relname,n.nspname,c.relname)
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind='r' ORDER BY c.relname
\gexec
ROLLBACK;
SQL
}
gate(){
  cat supabase/release-candidates/koshien-http-conflict/preflight.sql | psql_local "$1"
}
# Keep one psql transaction open across dump, restore and verification.
# SHARE allows pg_dump reads. Never queue behind an in-flight writer.
coproc FREEZE { psql_local "$source_db"; }
lock_pid=$FREEZE_PID
lock_in=${FREEZE[1]}
lock_out=${FREEZE[0]}
cat >&"$lock_in" <<'SQL'
BEGIN;
SET LOCAL idle_in_transaction_session_timeout = '90s';
LOCK TABLE public.events, public.matches, public.players, public.phase2_drafts,
  public.phase2_draft_picks, public.koshien_later_rounds,
  public.koshien_later_prediction_requests, public.final_score_predictions,
  public.revenge_picks, public.zombie_predictions IN SHARE MODE NOWAIT;
SELECT 'locked';
SQL
IFS= read -r -t 10 reply <&"$lock_out"
test "$reply" = locked
psql_local "$source_db" < tests/sql/koshien-conflict-writer-check.sql
catalog "$source_db" > "$work/source.catalog"
data "$source_db" > "$work/source.data"
gate "$source_db" > "$work/source.gate"
test "$(wc -l < "$work/source.catalog")" -eq 18
test "$(wc -l < "$work/source.data")" -eq 10
test "$(wc -l < "$work/source.gate")" -eq 5
test "$(grep -c '|after|t|f|t$' "$work/source.gate")" -eq 5
# Retain ownership, ACLs, constraints and data. Roles remain in the same disposable cluster.
sudo -u postgres pg_dump -h "$socket" --format=custom "$source_db" > "$work/synthetic.dump"
test -s "$work/synthetic.dump"
sudo -u postgres pg_restore -h "$socket" --exit-on-error --single-transaction -d "$restore_db" < "$work/synthetic.dump"
catalog "$restore_db" > "$work/restore.catalog"
data "$restore_db" > "$work/restore.data"
gate "$restore_db" > "$work/restore.gate"
catalog "$source_db" > "$work/after.catalog"
data "$source_db" > "$work/after.data"
gate "$source_db" > "$work/after.gate"
cmp -s "$work/source.data" "$work/after.data" || { echo "source synthetic data changed" >&2; exit 1; }
cmp -s "$work/source.gate" "$work/after.gate" || { echo "source candidate gate changed" >&2; exit 1; }
node scripts/check-restore-catalog.cjs "$work/source.catalog" "$work/after.catalog" "$work/restore.catalog"
cmp -s "$work/source.data" "$work/restore.data" || { echo 'restore synthetic data differs' >&2; exit 1; }
cmp -s "$work/source.gate" "$work/restore.gate" || { echo 'restore candidate gate differs' >&2; exit 1; }
# Exercise the reverse release SQL against the restored copy only.
cat supabase/release-candidates/koshien-http-conflict/rollback.sql | psql_local "$restore_db"
gate "$restore_db" > "$work/rollback.gate"
test "$(grep -c '|before|t|t|f$' "$work/rollback.gate")" -eq 5
data "$restore_db" > "$work/rollback.data"
cmp -s "$work/source.data" "$work/rollback.data"
psql_local "$source_db" < tests/sql/koshien-conflict-writer-check.sql
# A lost lock session must fail the rehearsal, even if snapshots match.
cat >&"$lock_in" <<'SQL'
SELECT count(*) FROM pg_locks
WHERE pid = pg_backend_pid() AND locktype = 'relation' AND mode = 'ShareLock' AND granted;
SQL
IFS= read -r -t 10 reply <&"$lock_out"
test "$reply" = 10
# Let the parent consume the response before Bash closes the coprocess pipe.
printf '%s\n' 'ROLLBACK;' '\q' >&"$lock_in"
wait "$lock_pid"
unset lock_in
echo 'PASS: 10 synthetic tables blocked concurrent writers across backup and verification'
echo 'PASS: real synthetic pg_dump/pg_restore, 18 catalog categories, all fixture table digests, 5 candidate gates and restored-copy rollback'
