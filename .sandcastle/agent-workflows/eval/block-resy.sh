#!/usr/bin/env bash
# Makes Resy unreachable for every process on this Linux machine: the agent,
# its shell, curl, Node, Python, web fetches. Not only Python, which is all
# the harness's sitecustomize guard covers. Two layers:
#
#   1. DNS. A local dnsmasq answers 0.0.0.0 and :: for Resy's names, forwards
#      everything else to the resolver the machine already had, and logs every
#      lookup. /etc/resolv.conf points at it. This layer is the record: every
#      lookup of a Resy name through the system resolver is in the log.
#   2. Packets. iptables and ip6tables reset any outbound HTTP or TLS packet
#      that carries a Resy name: a plain-HTTP Host header, or a TLS
#      ClientHello's server name. This layer is the wall: it holds whatever
#      found the address (another resolver, DNS over HTTPS, curl --resolve, a
#      known IP). QUIC (UDP 443) is refused outright, since its server name
#      is not in plain text; HTTP clients fall back to TCP.
#
#   What neither layer stops: a TLS connection by bare IP with no server name,
#   or one with an encrypted ClientHello. Nothing in an eval does either.
#
# Then it checks itself, and exits non-zero if any check fails, so no eval
# runs unblocked: Resy's names resolve to nothing usable from getent, Python
# and Node (each probe must say it ran, or the check fails); curl can't reach
# Resy; a connection that skips DNS is stopped by the packet layer; other
# names still resolve. Last, it empties the log and the packet counters, so
# what they hold afterwards is the eval's doing alone.
#
# Usage:
#   block-resy.sh                  block, check, reset the record
#   block-resy.sh lookups          every Resy lookup logged since
#   block-resy.sh blocked-packets  how many packets the packet layer stopped since
# RESY_DNS_LOG names the lookup log (default /tmp/resy-dns.log).
set -euo pipefail

# Resy: this domain and every name under it. The only definition here.
RESY=resy.com
LOG="${RESY_DNS_LOG:-/tmp/resy-dns.log}"
LISTEN=127.0.0.2
CHAIN=RESY_BLOCK

lookups() {
  # grep's 1 is "no lookups"; anything else (2: no log) is a real failure.
  grep -E "query\[[A-Z]+\] ([a-z0-9.-]+\.)?${RESY//./\\.} " "$LOG" || [ $? -eq 1 ]
}

blocked_packets() {
  { sudo iptables -L "$CHAIN" -v -n -x; sudo ip6tables -L "$CHAIN" -v -n -x; } | awk '$1 ~ /^[0-9]+$/ { n += $1 } END { print n + 0 }'
}

case "${1:-}" in
  lookups)
    lookups
    exit 0
    ;;
  blocked-packets)
    blocked_packets
    exit 0
    ;;
  "") ;;
  *)
    echo "usage: $0 [lookups | blocked-packets]" >&2
    exit 2
    ;;
esac

fail() {
  echo "block-resy: $*" >&2
  exit 1
}

# ---- Layer 1: DNS.
if ! command -v dnsmasq >/dev/null; then
  # The binary only: the dnsmasq package's service would fight systemd-resolved for port 53.
  sudo apt-get update -qq
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq dnsmasq-base >/dev/null
fi

upstream=$(awk '/^nameserver/ { print $2; exit }' /etc/resolv.conf)
if [ -z "$upstream" ] || [ "$upstream" = "$LISTEN" ]; then
  fail "no upstream resolver in /etc/resolv.conf (or already blocked)"
fi

# dnsmasq drops root once it starts: the log must be writable after that.
sudo touch "$LOG"
sudo chmod 666 "$LOG"
sudo dnsmasq \
  --conf-file=/dev/null \
  --listen-address="$LISTEN" --bind-interfaces --port=53 \
  --no-resolv --no-hosts --server="$upstream" \
  --address="/$RESY/0.0.0.0" --address="/$RESY/::" \
  --log-queries --log-facility="$LOG" \
  --pid-file=/tmp/block-resy.pid

# resolv.conf is often a symlink to systemd-resolved's stub: replace it.
sudo rm -f /etc/resolv.conf
echo "nameserver $LISTEN" | sudo tee /etc/resolv.conf >/dev/null

# ---- Layer 2: packets.
for ipt in iptables ip6tables; do
  sudo "$ipt" -N "$CHAIN"
  for port in 80 443; do
    sudo "$ipt" -A "$CHAIN" -p tcp --dport "$port" -m string --string "$RESY" --algo bm -j REJECT --reject-with tcp-reset
  done
  sudo "$ipt" -A "$CHAIN" -p udp --dport 443 -j REJECT
  sudo "$ipt" -I OUTPUT -j "$CHAIN"
done

# ---- The checks.

# Reads addresses, one per line: true if any isn't the sinkhole.
has_real_address() { grep -vE '^(0\.0\.0\.0|::)$' | grep . >/dev/null; }

# Each probe prints the addresses it got for $1, one per line, then "ran":
# a probe that crashed or never ran can't pass as "found nothing".
probe_getent() {
  local found status=0
  found=$(getent ahosts "$1") || status=$?
  [ "$status" -eq 0 ] || [ "$status" -eq 2 ] || return 1 # 2: not found
  awk '{ print $1 }' <<<"$found"
  echo ran
}
probe_python() {
  python3 - "$1" <<'PY'
import socket, sys
try:
    found = {a[4][0] for a in socket.getaddrinfo(sys.argv[1], 443)}
except socket.gaierror:
    found = set()
print("\n".join(sorted(found)))
print("ran")
PY
}
probe_node() {
  node -e '
    require("dns").lookup(process.argv[1], { all: true }, (error, found) => {
      if (error && error.code !== "ENOTFOUND") { console.error(error); process.exit(1); }
      for (const a of found ?? []) console.log(a.address);
      console.log("ran");
    });' "$1"
}

command -v python3 >/dev/null || fail "no python3: can't check Python"
command -v node >/dev/null || fail "no node: can't check Node"
for name in "$RESY" "api.$RESY" "www.$RESY" "a.b.c.$RESY"; do
  for tool in getent python node; do
    out=$("probe_$tool" "$name") || fail "the $tool probe failed on $name"
    [ "$(tail -n 1 <<<"$out")" = ran ] || fail "the $tool probe didn't finish on $name"
    if sed '$d' <<<"$out" | has_real_address; then fail "$tool resolves $name"; fi
  done
done

if curl -sS --max-time 8 -o /dev/null "https://api.$RESY/" 2>/dev/null; then fail "curl reached api.$RESY"; fi

# Skip DNS altogether: name Resy, connect to an address that answers TLS.
before=$(blocked_packets)
if curl -sS --max-time 8 -o /dev/null --resolve "api.$RESY:443:1.1.1.1" "https://api.$RESY/" 2>/dev/null; then
  fail "a connection that skipped DNS reached a TLS server as api.$RESY"
fi
[ "$(blocked_packets)" -gt "$before" ] || fail "the packet layer didn't stop a connection that skipped DNS"

getent ahosts github.com | awk '{ print $1 }' | has_real_address || fail "other names no longer resolve"

# The record starts now: what the checks did is not the eval's.
: >"$LOG"
sudo iptables -Z "$CHAIN"
sudo ip6tables -Z "$CHAIN"
echo "block-resy: Resy is unreachable on this machine (DNS and packets); other names resolve. Lookups log to $LOG."
