"""Decode ROS 2 CDR messages using the 'ros2msg' schema text sent by Foxglove-protocol bridges.

Python port of the dashboard's js/cdr.js. uint8/byte/char arrays come back as bytes; other arrays as lists.
"""
import re
import struct

SIZE = {"bool": 1, "byte": 1, "char": 1, "int8": 1, "uint8": 1, "int16": 2, "uint16": 2, "int32": 4, "uint32": 4,
        "int64": 8, "uint64": 8, "float32": 4, "float64": 8}
FMT = {"bool": "?", "byte": "B", "char": "B", "int8": "b", "uint8": "B", "int16": "h", "uint16": "H",
       "int32": "i", "uint32": "I", "int64": "q", "uint64": "Q", "float32": "f", "float64": "d"}
BUILTIN = {"builtin_interfaces/Time": [("sec", "int32", False, -1), ("nanosec", "uint32", False, -1)]}
BUILTIN["builtin_interfaces/Duration"] = BUILTIN["builtin_interfaces/Time"]
_FIELD = re.compile(r"^(\S+)\s+([A-Za-z_]\w*)\s*(=)?")
_TYPE = re.compile(r"^([A-Za-z0-9_/]+)(?:<=\d+)?(?:\[(<=)?(\d*)\])?$")


def _is_prim(t):
    return t in SIZE or t in ("string", "wstring")


def _norm(n):
    return n.strip().replace("/msg/", "/")


def _fields(lines):
    out = []
    for raw in lines:
        line = raw.split("#", 1)[0].strip()
        if not line:
            continue
        m = _FIELD.match(line)
        if not m or m.group(3):
            continue
        t = _TYPE.match(m.group(1))
        if not t:
            raise ValueError("Unsupported field type: " + m.group(1))
        arr = "[" in m.group(1)
        fixed = int(t.group(3)) if arr and not t.group(2) and t.group(3) else -1
        out.append((m.group(2), t.group(1), arr, fixed))
    return out


def parse_schema(root, text):
    defs = {}
    for i, chunk in enumerate(re.split(r"^\s*={3,}\s*$", text, flags=re.M)):
        lines = chunk.splitlines()
        name = _norm(root)
        if i > 0:
            idx = next((k for k, l in enumerate(lines) if l.strip()), None)
            m = re.match(r"^MSG:\s*(\S+)", lines[idx].strip()) if idx is not None else None
            if not m:
                continue
            name, lines = _norm(m.group(1)), lines[idx + 1:]
        defs[name] = _fields(lines)
    return _norm(root), defs


def _resolve(defs, t, pkg):
    if "/" in t:
        n = _norm(t)
        if n in defs or n in BUILTIN:
            return n
    else:
        for cand in (f"{pkg}/{t}", "std_msgs/Header" if t == "Header" else "", f"builtin_interfaces/{t}"):
            if cand and (cand in defs or cand in BUILTIN):
                return cand
        for k in defs:
            if k.endswith("/" + t):
                return k
    raise ValueError("Unknown message type in schema: " + t)


class _Reader:
    def __init__(self, buf, offset):
        if offset + 4 > len(buf):
            raise ValueError("Truncated CDR payload")
        rep = buf[offset + 1]
        self.buf, self.e = buf, "<" if rep & 1 else ">"
        self.max_align = 4 if rep >= 6 else 8
        self.base = self.pos = offset + 4

    def align(self, n):
        n = min(n, self.max_align)
        r = (self.pos - self.base) % n
        if r:
            self.pos += n - r

    def prim(self, t):
        if t in ("string", "wstring"):
            n = self.prim("uint32")
            if t == "wstring":
                s = "".join(chr(self.prim("uint32")) for _ in range(n))
                return s.rstrip("\x00")
            if self.pos + n > len(self.buf):
                raise ValueError("Truncated CDR payload")
            s = bytes(self.buf[self.pos:self.pos + max(0, n - 1)]).decode("utf-8", "replace")
            self.pos += n
            return s
        size = SIZE[t]
        self.align(size)
        if self.pos + size > len(self.buf):
            raise ValueError("Truncated CDR payload")
        v = struct.unpack_from(self.e + FMT[t], self.buf, self.pos)[0]
        self.pos += size
        return v

    def array(self, t, n):
        if t in ("uint8", "byte", "char"):
            if self.pos + n > len(self.buf):
                raise ValueError("Truncated CDR payload")
            v = bytes(self.buf[self.pos:self.pos + n]); self.pos += n
            return v
        if t in SIZE and n > 0:
            self.align(SIZE[t])
            if self.pos + n * SIZE[t] > len(self.buf):
                raise ValueError("Truncated CDR payload")
            v = list(struct.unpack_from(f"{self.e}{n}{FMT[t]}", self.buf, self.pos)); self.pos += n * SIZE[t]
            return v
        return [self.prim(t) for _ in range(n)]


def compile(root_name, schema_text, schema_encoding="ros2msg"):
    if schema_encoding and schema_encoding != "ros2msg":
        raise ValueError(f"Schema encoding {schema_encoding} not supported (only ros2msg)")
    root, defs = parse_schema(root_name, schema_text)
    for name, fields in defs.items():                     # validate references up front
        for _, t, _, _ in fields:
            if not _is_prim(t):
                _resolve(defs, t, name.split("/")[0])

    def read_struct(r, name):
        fields = defs.get(name) or BUILTIN.get(name)
        if fields is None:
            raise ValueError("Missing definition for " + name)
        if not fields:
            r.prim("uint8")                               # empty struct: one dummy byte
            return {}
        pkg, obj = name.split("/")[0], {}
        for fname, t, arr, fixed in fields:
            prim = _is_prim(t)
            sub = None if prim else _resolve(defs, t, pkg)
            if not arr:
                obj[fname] = r.prim(t) if prim else read_struct(r, sub)
                continue
            n = fixed if fixed >= 0 else r.prim("uint32")
            obj[fname] = r.array(t, n) if prim else [read_struct(r, sub) for _ in range(n)]
        return obj

    return lambda buf, offset=0: read_struct(_Reader(buf, offset), root)
