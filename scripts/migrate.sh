#!/bin/sh
# Runs the environment's data migrations after its apply (decision 0068):
# invokes the migrate function at its live alias with the AWS CLI, under the
# role the job holds, and again while it answers that there is more to do,
# writing each invocation's report to the job's summary.
#
# Usage: sh scripts/migrate.sh <function name>   e.g. heat-sb470-migrate
#
# Fails when the function fails, when a migration does, when its answer is
# not the function's (scripts/migrate-report.mjs), and after
# MIGRATE_MAX_INVOCATIONS invocations that each still had more to do.
#
# A function error is not the CLI's: Lambda answers 200 and says so in the
# FunctionError field ("The status code in the API response doesn't reflect
# function errors", the Invoke API reference, read 2026-11-29), so the field
# is read here. The CLI stops reading after 60 seconds by default
# (--cli-read-timeout, the CLI's command line options, read 2026-11-29),
# which is shorter than the function's timeout in manifest.json; AWS asks for
# a read timeout above it ("Invoke a Lambda function synchronously").
set -eu

fn="${1:?usage: sh scripts/migrate.sh <function name>}"
max="${MIGRATE_MAX_INVOCATIONS:-20}"
read_timeout="${MIGRATE_READ_TIMEOUT:-330}"
summary="${GITHUB_STEP_SUMMARY:-/dev/stdout}"
here="$(dirname "$0")"
answer="$(mktemp)"
trap 'rm -f "$answer"' EXIT

invocation=0
while [ "$invocation" -lt "$max" ]; do
  invocation=$((invocation + 1))
  function_error="$(aws lambda invoke \
    --function-name "$fn" \
    --qualifier live \
    --payload '{}' \
    --cli-binary-format raw-in-base64-out \
    --cli-read-timeout "$read_timeout" \
    --query FunctionError \
    --output text \
    "$answer")"
  if [ "$function_error" != "None" ]; then
    {
      echo "#### Data migrations, invocation $invocation"
      echo
      echo "**Failed:** the function answered a $function_error error:"
      echo
      echo '```'
      # An access denial names the role's ARN, and the repository is public.
      head -c 2000 "$answer" | sed -E 's/[0-9]{12}/<account>/g'
      echo
      echo '```'
    } >> "$summary"
    echo "the migrate function failed ($function_error); its answer is in the job's summary" >&2
    exit 1
  fi
  status=0
  node "$here/migrate-report.mjs" "$answer" "$invocation" >> "$summary" || status=$?
  case "$status" in
    0) exit 0 ;;
    10) ;;
    *)
      echo "a data migration failed; the job's summary says which" >&2
      exit 1
      ;;
  esac
done

echo "the migrate function still had more to do after $max invocations" >&2
exit 1
