// Synthetic schedules only. Exercise the captured RPCs in the disposable hold DB.
const assert = require("node:assert/strict");

function rows(hour) {
  return Array.from({ length: 34 }, (_, i) => ({
    round_key: i < 17 ? "R1" : i < 33 ? "R2" : "R3",
    match_no: i < 17 ? i + 1 : i < 33 ? i - 16 : 1,
    tournament_day_no: 1 + Math.floor(i / 4),
    daily_match_no: 1 + i % 4,
    starts_at: `2026-08-${10 + Math.floor(i / 4)}T${String(hour + 2 * (i % 4)).padStart(2, "0")}:00:00+09:00`,
  }));
}

function schedule(name, input) {
  return `public.${name}('legacy','${JSON.stringify(input)}'::jsonb,
    'https://www.jhbf.or.jp/sensyuken/2026/schedule/','2026-08-01T00:00:00Z')`;
}

function seedSchedule(sql) {
  sql(`BEGIN;
    ALTER TABLE public.matches ADD COLUMN status text, ADD COLUMN starts_at timestamptz,
      ADD COLUMN metadata jsonb DEFAULT '{}', ADD COLUMN updated_at timestamptz;
    -- Match table is a stub. This grant only models the invoker RPC's fixture dependencies.
    GRANT SELECT, UPDATE ON public.matches TO authenticated;
    UPDATE public.events SET season='2026' WHERE id='legacy';
    INSERT INTO public.matches(id,event_id,round_key,match_no,status,starts_at)
    SELECT gen_random_uuid(),'legacy',round_key,match_no,
      CASE WHEN round_key='R1' AND match_no=1 THEN 'completed' ELSE 'scheduled' END,
      CASE WHEN round_key='R1' AND match_no=1 THEN '2026-08-10T07:00:00+09:00'::timestamptz END
    FROM jsonb_to_recordset('${JSON.stringify(rows(8))}') AS fixture(round_key text,match_no integer);
    UPDATE public.results SET payload=payload || jsonb_build_object('matches',(
      SELECT jsonb_agg(jsonb_build_object('round',round_key,'match_no',match_no,'status',status,
        'metadata',jsonb_build_object('fixture_marker',match_no))
        ORDER BY round_key,match_no) FROM public.matches WHERE event_id='legacy'
    )) WHERE event_id='legacy';
    COMMIT;`);
}

// Dates must match in both storage locations; completed games keep their actual start.
function checkSchedule(sql, expected) {
  const actual = JSON.parse(sql(`SELECT jsonb_agg(jsonb_build_array(
      m.round_key,m.match_no,extract(epoch FROM m.starts_at),
      extract(epoch FROM (slot->>'starts_at')::timestamptz)) ORDER BY m.round_key,m.match_no)
    FROM public.matches m JOIN public.results r ON r.event_id=m.event_id
    CROSS JOIN LATERAL jsonb_array_elements(r.payload->'matches') slot
    WHERE m.event_id='legacy' AND m.round_key=slot->>'round' AND m.match_no=(slot->>'match_no')::int;`));
  assert.deepEqual(actual, expected.map(({ round_key, match_no, starts_at }, i) => {
    const time = Date.parse(i === 0 ? "2026-08-10T07:00:00+09:00" : starts_at) / 1000;
    return [round_key, match_no, time, time];
  }));
}

// Preserve the other result fields, including completed-game status and
// pre-existing slot metadata. Only the schedule fields may be rewritten.
function resultHistory(sql) {
  return sql(`SELECT (payload - 'matches') || jsonb_build_object('matches',(
    SELECT jsonb_agg((slot - 'starts_at') || jsonb_build_object('metadata',
      (slot->'metadata') - ARRAY['daily_match_no','tournament_day_no','schedule_source_url',
        'schedule_fetched_at','schedule_auto_synced']) ORDER BY n)
    FROM jsonb_array_elements(payload->'matches') WITH ORDINALITY AS slots(slot,n)
  )) FROM public.results WHERE event_id='legacy';`);
}

async function verifySchedule(sql, { actor, script, contend, history, save }) {
  seedSchedule(sql);
  const before = history();
  const original = resultHistory(sql);
  const manual = schedule("sync_koshien_official_schedule", rows(8).slice(0, 33));
  const early = schedule("auto_sync_koshien_official_schedule", rows(9).slice(0, 33));
  const late = schedule("auto_sync_koshien_late_schedule", rows(9).slice(33));
  const service = "BEGIN; SET LOCAL ROLE service_role;";
  const run = (rpc) => JSON.parse(sql(service + `SELECT ${rpc}; COMMIT;`));

  // Never interrupt an in-flight schedule commit to apply or remove the hold.
  await contend(`SELECT (${manual}->>'changed')::int=33;`, "apply", actor(1));
  sql(script("apply"));
  assert.throws(() => sql(actor(2) + `SELECT ${manual};`), /league admin permission/);
  assert.throws(() => sql(actor(1) + `SELECT ${early};`), /permission denied/);
  assert.throws(() => run(late.replace("2026-08-18", "2027-08-18")), /year must match/);
  assert.deepEqual(run(early), { ok: true, count: 33, changed: 32, idempotent: false });
  assert.equal(run(early).idempotent, true);
  await contend(`SELECT (${late}->>'changed')::int=1;`, "resume", service);
  assert.throws(() => sql(actor(1) + save), /ranking writes paused/);
  checkSchedule(sql, rows(9));
  assert.equal(run(late).idempotent, true);
  sql(script("resume"));
  checkSchedule(sql, rows(9));
  assert.equal(sql("SELECT total_score=25 FROM public.scores WHERE event_id='legacy';"), "t");
  assert.equal(resultHistory(sql), original);
  assert.equal(history(), before);
}

module.exports = { verifySchedule, rows, schedule, checkSchedule, resultHistory };
