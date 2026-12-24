#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

bindir=$(pg_config --bindir)
tools=(initdb pg_ctl createdb)
if [[ ${1:-} == --restore ]]; then
  tools+=(pg_dump pg_restore psql)
fi
for tool in "${tools[@]}"; do
  if [[ ! -x "$bindir/$tool" ]]; then
    echo "Missing $bindir/$tool. Put the PostgreSQL server's pg_config on PATH." >&2
    exit 1
  fi
done

# Keep socket paths below macOS's limit even when TMPDIR is deeply nested.
umask 077
work=$(mktemp -d /tmp/eval-pg.XXXXXXXX)
data="$work/data"
cleanup() {
  if [[ -f "$data/postmaster.pid" ]]; then
    if ! "$bindir/pg_ctl" -D "$data" -w -m fast stop; then
      echo "PostgreSQL shutdown failed. Preserving $work for recovery." >&2
      exit 1
    fi
  fi
  rm -rf "$work"
  test ! -e "$work"
  echo "Disposable PostgreSQL directory removed"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

# Only this user can reach the private socket. No TCP listener or host auth.
"$bindir/initdb" -D "$data" -U eval_test --encoding=UTF8 --locale=C \
  --auth-local=trust --auth-host=reject --no-sync
"$bindir/pg_ctl" -D "$data" -l "$work/postgres.log" -w \
  -o "-c listen_addresses='' -k $work -p 5432" start || {
  cat "$work/postgres.log" >&2
  exit 1
}

# The default postgres database belongs to this disposable cluster.
export PGHOST="$work" PGPORT=5432 PGUSER=eval_test PGDATABASE=postgres
if [[ ${1:-} == --restore || ${1:-} == --load ]]; then
  # Do not let caller database settings redirect backup or restore commands.
  env -i PATH="$bindir:$PATH" HOME="$work" PGHOST="$work" PGPORT=5432 PGUSER=eval_test \
    node --import tsx "tests/${1#--}-drill.ts"
  exit 0
fi
export EVAL_DISPOSABLE_POSTGRES_URL="postgresql://eval_test@${work//\//%2F}:5432/postgres?sslmode=disable"
"$bindir/createdb" -h "$work" -U eval_test -p 5432 eval_unmanaged
export EVAL_DISPOSABLE_UNMANAGED_URL="postgresql://eval_test@${work//\//%2F}:5432/eval_unmanaged?sslmode=disable"
if [[ ${1:-} == --coverage ]]; then
  npx --no-install vitest run --config coverage.config.ts --coverage
else
  npm test -w @eval/api -- src/postgres.test.ts
fi
