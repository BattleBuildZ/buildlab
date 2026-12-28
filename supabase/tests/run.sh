#!/bin/bash
# Builds a scratch database from the stub, every migration and every behaviour test, in order. Never point this at a real project.
# Usage (from the repo root): PGHOST=127.0.0.1 PGPORT=5544 PGUSER=postgres bash supabase/tests/run.sh [scratch-db-name] [--cleanup]
#   --cleanup also applies supabase/pending/0014_cleanup_legacy.sql (twice, to prove it is repeatable) and runs 12_cleanup.sql.
set -u
DB=${1:-scratch_buildlab}; CLEAN=${2:-}
psql -d postgres -qc "drop database if exists $DB" -c "create database $DB" 2>&1 | grep -v NOTICE
run() { out=$(psql -d "$DB" -v ON_ERROR_STOP=1 -q -f "$1" 2>&1 | grep -iE "error|assert|fatal" | head -2); echo "$1: ${out:-ok}"; [ -n "$out" ] && FAIL=1; }
FAIL=0
run supabase/tests/00_supabase_stub.sql
for f in supabase/migrations/*.sql; do run "$f"; done
for f in supabase/tests/0[1-9]_*.sql supabase/tests/1[01]_*.sql; do
  case "$f" in *05_electronics_projects.sql) continue;; esac   # checks the 0007 defaults, which 0008 changes: run on its own database below
  run "$f"
done
# Pending migration 0022 (project memory) and its test run on top of the finished scratch database.
run supabase/pending/0022_project_memory.sql
run supabase/pending/0022_project_memory.sql   # twice, to prove it is repeatable
run supabase/tests/13_project_memory.sql
# 05 runs after migrations 0001-0007 only.
psql -d postgres -qc "drop database if exists ${DB}_05" -c "create database ${DB}_05" 2>&1 | grep -v NOTICE
DB_SAVE=$DB; DB=${DB}_05
run supabase/tests/00_supabase_stub.sql
for f in supabase/migrations/000[1-7]_*.sql supabase/tests/01_behavior.sql supabase/tests/05_electronics_projects.sql; do run "$f"; done
DB=$DB_SAVE
if [ "$CLEAN" = "--cleanup" ]; then
  run supabase/tests/11b_pre_cleanup.sql
  run supabase/pending/0014_cleanup_legacy.sql
  run supabase/pending/0014_cleanup_legacy.sql
  run supabase/tests/12_cleanup.sql
fi
exit $FAIL
