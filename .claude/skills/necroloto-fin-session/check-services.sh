#!/usr/bin/env bash
# Read-only report of what is still running for Necroloto on this machine.
# Changes nothing. Usage: bash .claude/skills/necroloto-fin-session/check-services.sh
set -u

repo="$(cd "$(dirname "$0")/../../.." && pwd)"
# API dev, Vite dev, e2e API, e2e Vite, Vite preview, Playwright report.
ports=(3000 5173 3100 5174 4173 9323)

echo "== Ports of the project (owner, and whether it runs from this repo)"
for port in "${ports[@]}"; do
    pids="$(lsof -nP -t -iTCP:"$port" -sTCP:LISTEN 2>/dev/null | sort -u)"
    [ -z "$pids" ] && continue
    for pid in $pids; do
        cwd="$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')"
        where="elsewhere"
        case "$cwd" in "$repo"*) where="THIS REPO" ;; esac
        printf '  :%s  pid %s  %s  (%s)\n' "$port" "$pid" "$(ps -o comm= -p "$pid")" "$where"
    done
done

echo "== Node, headless Chrome and Codex processes started from this repo"
# pnpm, jest, nest, vite and Playwright all run as node. The editor's Biome
# language server also runs from the repo: it is not ours to stop.
for pid in $(pgrep -x node; pgrep -f 'chrome-headless-shell|codex exec'); do
    cwd="$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')"
    case "$cwd" in
        "$repo"*) printf '  pid %s  ppid %s  %s\n' "$pid" "$(ps -o ppid= -p "$pid" | tr -d ' ')" \
            "$(ps -o command= -p "$pid" | cut -c1-140)" ;;
    esac
done | sort -u

echo "== Docker"
if ! docker info >/dev/null 2>&1; then
    echo "  docker engine not reachable (Colima stopped?)"
else
    # The local Supabase stack of this repo has project_id "api": supabase_<service>_api.
    docker ps --format '{{.Names}}' | awk '
        /^supabase_.*_api$/ { print "  necroloto: " $0; next }
        { print "  OTHER PROJECT: " $0 }'
fi

echo "== Colima"
if command -v colima >/dev/null 2>&1; then
    if colima status >/dev/null 2>&1; then echo "  running"; else echo "  stopped"; fi
else
    echo "  not installed"
fi
