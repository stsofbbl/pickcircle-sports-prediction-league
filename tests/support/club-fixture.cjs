const fs = require("node:fs");
const path = require("node:path");
const read = (file) => fs.readFileSync(path.join(__dirname, "../..", file), "utf8");

function installClubFixture(sql) {
  sql([
    "tests/sql/club-history-setup.sql",
    "supabase/migrations/20260726150000_add_club_membership_workflow.sql",
    "supabase/migrations/20260727050621_fix_review_club_join_request_ambiguous_conflict.sql",
    "supabase/migrations/20260727144206_add_safe_club_and_account_deletion.sql",
  ].map(read).join("\n"));
}

module.exports = { installClubFixture, read };
