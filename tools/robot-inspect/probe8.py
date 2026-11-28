# READ-ONLY probe #8 for the AgiBot X2: print the protobuf message / enum / service definitions that are
# compiled into the robot's software (serialized FileDescriptorProto blobs inside the binaries), for the
# relocalization, localization-pose and navigation protocols. Only reads files. Writes nothing.
import re
import sys

WANT = re.compile(rb"(relocal|locali|current_pose|pose|pnc|loc_status|heartbeat)", re.I)
TYPES = {1: "double", 2: "float", 3: "int64", 4: "uint64", 5: "int32", 6: "fixed64", 7: "fixed32", 8: "bool", 9: "string",
         10: "group", 11: "message", 12: "bytes", 13: "uint32", 14: "enum", 15: "sfixed32", 16: "sfixed64", 17: "sint32", 18: "sint64"}
LABEL = {1: "", 2: "required ", 3: "repeated "}


def varint(b, i):
    r = s = 0
    while True:
        if i >= len(b):
            raise ValueError("eof")
        c = b[i]
        i += 1
        r |= (c & 0x7F) << s
        if not c & 0x80:
            return r, i
        s += 7
        if s > 63:
            raise ValueError("varint")


def fields(b, start=0, end=None, strict=True):
    """Yield (field_number, wire_type, value) until the buffer ends or the data stops looking like protobuf."""
    i, end = start, len(b) if end is None else end
    while i < end:
        try:
            key, j = varint(b, i)
        except ValueError:
            return
        fn, wt = key >> 3, key & 7
        if fn == 0 or fn > 50 or wt not in (0, 1, 2, 5):
            if strict:
                raise ValueError("bad tag")
            return
        if wt == 0:
            v, j = varint(b, j)
        elif wt == 1:
            v, j = b[j:j + 8], j + 8
        elif wt == 5:
            v, j = b[j:j + 4], j + 4
        else:
            n, j = varint(b, j)
            if j + n > end:
                if strict:
                    raise ValueError("overrun")
                return
            v, j = b[j:j + n], j + n
        yield fn, wt, v
        i = j


def s(v):
    return v.decode("utf-8", "replace")


def show_enum(e, ind):
    name, vals = "", []
    for fn, _, v in fields(e):
        if fn == 1:
            name = s(v)
        elif fn == 2:
            vn = num = None
            for f2, _, v2 in fields(v):
                if f2 == 1:
                    vn = s(v2)
                elif f2 == 2:
                    num = v2
            vals.append(f"{vn}={num}")
    print(f"{ind}enum {name} {{ {', '.join(vals)} }}")


def show_msg(m, ind):
    name, flds, nested, enums = "", [], [], []
    for fn, _, v in fields(m):
        if fn == 1:
            name = s(v)
        elif fn == 2:
            d = {}
            for f2, _, v2 in fields(v):
                d[f2] = v2
            t = TYPES.get(d.get(5), "?")
            tn = s(d[6]) if 6 in d else ""
            flds.append(f"{LABEL.get(d.get(4), '')}{tn or t} {s(d.get(1, b'?'))} = {d.get(3)}")
        elif fn == 3:
            nested.append(v)
        elif fn == 4:
            enums.append(v)
    print(f"{ind}message {name} {{")
    for f in flds:
        print(f"{ind}  {f};")
    for e in enums:
        show_enum(e, ind + "  ")
    for n in nested:
        show_msg(n, ind + "  ")
    print(f"{ind}}}")


def show_file(blob):
    name, pkg = "", ""
    msgs, enums, svcs = [], [], []
    for fn, _, v in fields(blob, strict=False):
        if fn == 1:
            name = s(v)
        elif fn == 2:
            pkg = s(v)
        elif fn == 4:
            msgs.append(v)
        elif fn == 5:
            enums.append(v)
        elif fn == 6:
            svcs.append(v)
    print(f"\n===== {name}  (package {pkg})")
    for e in enums:
        show_enum(e, "")
    for m in msgs:
        show_msg(m, "")
    for sv in svcs:
        sname, meths = "", []
        for fn, _, v in fields(sv):
            if fn == 1:
                sname = s(v)
            elif fn == 2:
                d = {f2: v2 for f2, _, v2 in fields(v)}
                meths.append(f"  rpc {s(d.get(1, b'?'))}({s(d.get(2, b''))}) returns ({s(d.get(3, b''))});")
        print(f"service {sname} {{")
        print("\n".join(meths))
        print("}")


seen = set()
for path in sys.argv[1:]:
    try:
        data = open(path, "rb").read()
    except OSError as exc:
        print(f"(cannot read {path}: {exc})")
        continue
    for m in re.finditer(rb"\x0a([\x08-\x7f])([A-Za-z0-9_/\.\-]{4,120}\.proto)", data):
        if m.group(1)[0] != len(m.group(2)):
            continue
        fname = m.group(2)
        if fname in seen or not WANT.search(fname):
            continue
        blob = data[m.start():m.start() + 200000]
        try:
            ok = any(fn == 4 for fn, _, _ in fields(blob, strict=False))
        except ValueError:
            ok = False
        if not ok:
            continue
        seen.add(fname)
        print(f"\n# from {path}")
        try:
            show_file(blob)
        except ValueError as exc:
            print(f"(parse stopped: {exc})")
print(f"\n{len(seen)} proto files decoded")
