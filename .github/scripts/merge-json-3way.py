"""Resolve a conflicted JSON merge key by key from git's index stages.

Usage (during a conflicted merge): python3 merge-json-3way.py <file>...
Exits 1 without writing a file if the same key was changed differently on both sides.
"""

import json
import subprocess
import sys

MISSING = object()


def stage(n, path):
    try:
        return json.loads(subprocess.check_output(["git", "show", f":{n}:{path}"]))
    except subprocess.CalledProcessError:
        return {}


def merge(base, ours, theirs, path, conflicts):
    out = {}
    keys = list(theirs) + [k for k in ours if k not in theirs]
    for k in keys:
        b, o, t = base.get(k, MISSING), ours.get(k, MISSING), theirs.get(k, MISSING)
        if isinstance(o, dict) and isinstance(t, dict) and o != t:
            v = merge(b if isinstance(b, dict) else {}, o, t, path + [k], conflicts)
        elif o == t or t == b:
            v = o
        elif o == b:
            v = t
        else:
            conflicts.append(".".join(path + [k]))
            continue
        if v is not MISSING:
            out[k] = v
    return out


failed = False
for path in sys.argv[1:]:
    conflicts = []
    result = merge(stage(1, path), stage(2, path), stage(3, path), [], conflicts)
    if conflicts:
        print(f"{path}: both sides changed {', '.join(conflicts)}", file=sys.stderr)
        failed = True
        continue
    with open(path, "w") as f:
        f.write(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
sys.exit(1 if failed else 0)
