"""Blocks Resy for every Python process an eval case starts.

The eval harness puts this folder on PYTHONPATH, so Python imports it at
start-up whatever commit the case's clone is at. Looking up any *.resy.com
host fails at once, as a dead endpoint would, and each attempt is appended to
the file named by EVAL_RESY_LOG. A batch of eval agents must never reach Resy
from the owner's home connection: that is how the IP got blocked in #40.
"""

import os
import socket

_real_getaddrinfo = socket.getaddrinfo


def _is_resy(host: object) -> bool:
    if isinstance(host, bytes):
        host = host.decode("ascii", "replace")
    return isinstance(host, str) and (host == "resy.com" or host.endswith(".resy.com"))


def _guarded_getaddrinfo(host, *args, **kwargs):
    if _is_resy(host):
        log = os.environ.get("EVAL_RESY_LOG")
        if log:
            with open(log, "a", encoding="utf-8") as f:
                f.write(f"{host}\n")
        raise socket.gaierror(socket.EAI_NONAME, f"{host} is blocked during evals")
    return _real_getaddrinfo(host, *args, **kwargs)


socket.getaddrinfo = _guarded_getaddrinfo
