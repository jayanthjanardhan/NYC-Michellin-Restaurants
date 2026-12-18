#!/usr/bin/env bash
# Makes Resy unreachable for every process on this Linux machine: the agent,
# its shell, curl, Node, Python, web fetches. Not only Python, which is all
# the harness's sitecustomize guard covers.
#
# How: a local dnsmasq answers 0.0.0.0 and :: for resy.com and every name
# under it, forwards everything else to the resolver the machine already had,
# and logs every query. /etc/resolv.conf points at it. /etc/hosts gets the
# best-known names too, for anything that reads it first.
#
# Then it checks itself: Resy must resolve to nothing usable from getent,
# Python and Node, curl must fail, and other names must still resolve. It
# exits non-zero if any check fails, so no eval runs unblocked.
#
# Usage: sudo is used where needed. RESY_DNS_LOG names the query log
# (default /tmp/resy-dns.log); `resy-queries` prints the Resy lookups in it.
set -euo pipefail

LOG="${RESY_DNS_LOG:-/tmp/resy-dns.log}"
LISTEN=127.0.0.2

if [ "${1:-}" = "resy-queries" ]; then
  # Every lookup of a Resy name since the block went up.
  grep -E 'query\[[A-Z]+\] ([a-z0-9.-]+\.)?resy\.com ' "$LOG" || true
  exit 0
fi

if ! command -v dnsmasq >/dev/null; then
  # The binary only: the dnsmasq package's service would fight systemd-resolved for port 53.
  sudo apt-get update -qq
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq dnsmasq-base >/dev/null
fi

upstream=$(awk '/^nameserver/ { print $2; exit }' /etc/resolv.conf)
if [ -z "$upstream" ] || [ "$upstream" = "$LISTEN" ]; then
  echo "block-resy: no upstream resolver in /etc/resolv.conf (or already blocked)" >&2
  exit 1
fi

# dnsmasq drops root once it starts: the log must be writable after that.
sudo touch "$LOG"
sudo chmod 666 "$LOG"
sudo dnsmasq \
  --conf-file=/dev/null \
  --listen-address="$LISTEN" --bind-interfaces --port=53 \
  --no-resolv --no-hosts --server="$upstream" \
  --address=/resy.com/0.0.0.0 --address=/resy.com/:: \
  --log-queries --log-facility="$LOG" \
  --pid-file=/tmp/block-resy.pid

# resolv.conf is often a symlink to systemd-resolved's stub: replace it.
sudo rm -f /etc/resolv.conf
echo "nameserver $LISTEN" | sudo tee /etc/resolv.conf >/dev/null
for name in resy.com www.resy.com api.resy.com blog.resy.com widgets.resy.com images.resy.com; do
  printf '0.0.0.0 %s\n:: %s\n' "$name" "$name" | sudo tee -a /etc/hosts >/dev/null
done

# ---- The checks.
fail() {
  echo "block-resy: $*" >&2
  exit 1
}
usable() { grep -vE '^(0\.0\.0\.0|::)$' | grep -q .; }

for name in resy.com api.resy.com blog.resy.com a.b.c.resy.com; do
  getent ahosts "$name" | awk '{ print $1 }' | sort -u | usable && fail "getent resolves $name"
  python3 -c "import socket,sys; print('\n'.join({a[4][0] for a in socket.getaddrinfo(sys.argv[1], 443)}))" "$name" 2>/dev/null |
    usable && fail "Python resolves $name"
  if command -v node >/dev/null; then
    node -e "require('dns').lookup(process.argv[1], { all: true }, (e, a) => console.log(e ? '' : a.map((x) => x.address).join('\n')))" "$name" |
      usable && fail "Node resolves $name"
  fi
done
if curl -sS --max-time 8 -o /dev/null https://api.resy.com/ 2>/dev/null; then fail "curl reached api.resy.com"; fi
getent ahosts github.com | awk '{ print $1 }' | usable || fail "other names no longer resolve"
echo "block-resy: Resy is unreachable on this machine; other names resolve. Queries log to $LOG."
