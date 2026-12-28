# Business -> Plus continuity handoff (2026-12-28 JST)

Project: YOSO 2.0
Repository: stsofbbl/pickcircle-sports-prediction-league
Working branch at handoff: codex/vercel-release-candidate

## Continuation
Issue #42; production https://yoso-murex.vercel.app; inspect PR/CI and production before integration; do not change scoring rules or apply DB migrations twice.

## Migration checklist
- Log into GitHub as stsofbbl from the personal ChatGPT account and reconnect GitHub if needed.
- Verify repository read/write permissions, branch heads, open PRs, CI, workflows, secrets availability (without revealing secrets), and running tasks before modifying anything.
- Existing ChatGPT Business scheduled tasks and chats may not migrate automatically; recreate only after checking duplicates and execution scope.
- Treat repository code and recorded tests as canonical; do not assume unverified backtests or production success.
- Preserve data provenance, trial history, holdouts, rejection decisions, and pending approvals.
- No paid resources, real-money orders, destructive production operations, or notification sends without separately required owner approval.

This document records continuity requirements, not a claim that the Plus migration or production verification has completed.
