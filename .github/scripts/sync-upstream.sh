#!/usr/bin/env bash
# Merges upstream/main into this fork's main. Used by .github/workflows/sync-upstream.yml.
#   merge   Merge, or leave the merge open (outputs auto=true) when only translation catalogs
#           and generated GraphQL modules conflict; anything else opens a conflict PR.
#   finish  After dependencies are installed: resolve those files, verify, commit and push.
set -euo pipefail

# gh treats a remote named "upstream" as the default repo, so without this it targets pingdotgg/t3code.
export GH_REPO="${GITHUB_REPOSITORY:?}"

AUTO_PATTERN='^(apps/web/src/i18n/translations/[^/]+\.json|(apps|packages)/[^/]+/src/.+\.graphql\.ts)$'
today=$(date -u +%Y-%m-%d)

summary() { echo "$1" >>"$GITHUB_STEP_SUMMARY"; }

conflict_pr() {
  local branch="sync/upstream-$today"
  echo "Merge conflicts with upstream ($1). Resolve them in the \`$branch\` PR, or locally with \`git merge upstream/main\`." >"$RUNNER_TEMP/failure-reason"
  git merge --abort 2>/dev/null || true
  git push --force origin "upstream/main:refs/heads/$branch"
  if [ "$(gh pr list --head "$branch" --state open --json number --jq 'length')" = 0 ]; then
    gh pr create --base main --head "$branch" \
      --title "chore: sync upstream ($today)" \
      --body "Automatic upstream sync hit merge conflicts with this fork's changes. Resolve them on this branch (or locally with \`git merge upstream/main\`) and merge."
  fi
  summary "Conflicts with upstream ($1); opened a PR from $branch."
  exit 1
}

case "$1" in
merge)
  git remote add upstream https://github.com/pingdotgg/t3code.git
  git fetch upstream main
  behind=$(git rev-list --count HEAD..upstream/main)
  if [ "$behind" -eq 0 ]; then
    echo "Already up to date with upstream."
    exit 0
  fi
  if git merge --no-edit upstream/main; then
    git push origin main
    summary "Merged $behind upstream commit(s) into main."
    exit 0
  fi
  manual=$(git diff --name-only --diff-filter=U | grep -Ev "$AUTO_PATTERN" || true)
  if [ -n "$manual" ]; then
    conflict_pr "$(echo "$manual" | paste -sd, - | sed 's/,/, /g')"
  fi
  echo "auto=true" >>"$GITHUB_OUTPUT"
  ;;

finish)
  resolve() {
    local conflicted json
    conflicted=$(git diff --name-only --diff-filter=U)
    json=$(echo "$conflicted" | grep '\.json$' || true)
    if [ -n "$json" ]; then
      # shellcheck disable=SC2086
      python3 -I .github/scripts/merge-json-3way.py $json || return 1
    fi
    # Generated modules are rebuilt from their merged .graphql sources below.
    local generated dir
    generated=$(echo "$conflicted" | grep '\.graphql\.ts$' || true)
    for dir in $(echo "$generated" | cut -d/ -f1-2 | sort -u); do
      git checkout --theirs -- $(echo "$generated" | grep "^$dir/") || return 1
      vp run --filter "./$dir" generate || return 1
    done
    (cd apps/web && vp run i18n:generate) || return 1
    if [ -n "$json" ]; then
      # shellcheck disable=SC2086
      vp fmt $json || return 1
    fi
    vp run i18n:check || return 1
    git add -- $conflicted 'apps/web/src/i18n/translations' '*.graphql.ts' || return 1
    [ -z "$(git diff --name-only --diff-filter=U)" ] || return 1
    # shellcheck disable=SC2086
    ! grep -lE '^(<<<<<<<|>>>>>>>)( |$)' $conflicted || return 1
  }
  if ! resolve; then
    conflict_pr "automatic resolution of translations/generated GraphQL failed"
  fi
  git commit --no-edit
  git push origin main
  summary "Merged upstream after resolving translation and generated GraphQL conflicts automatically."
  ;;
esac
