"""Local analysis: parse AimRT-over-MQTT samples (hex) and dump the protobuf wire structure. No network."""
import sys


def varint(b, i):
    v = s = 0
    while True:
        c = b[i]; i += 1
        v |= (c & 0x7F) << s; s += 7
        if not c & 0x80:
            return v, i


def looks_text(x):
    return len(x) > 0 and all(32 <= c < 127 or c in (9, 10, 13) for c in x[:200])


def dump(b, depth=0, maxdepth=4):
    i, out = 0, []
    try:
        while i < len(b):
            key, i = varint(b, i)
            fn, wt = key >> 3, key & 7
            if fn == 0:
                raise ValueError
            pad = "  " * depth
            if wt == 0:
                v, i = varint(b, i); out.append(f"{pad}#{fn} varint {v}")
            elif wt == 1:
                import struct
                v = struct.unpack("<d", b[i:i + 8])[0]; i += 8; out.append(f"{pad}#{fn} f64 {v:.6g}")
            elif wt == 5:
                import struct
                v = struct.unpack("<f", b[i:i + 4])[0]; i += 4; out.append(f"{pad}#{fn} f32 {v:.6g}")
            elif wt == 2:
                n, i = varint(b, i); x = b[i:i + n]; i += n
                if looks_text(x):
                    out.append(f"{pad}#{fn} str[{n}] {x[:300].decode(errors='replace')!r}")
                else:
                    sub = dump(x, depth + 1, maxdepth) if depth < maxdepth else None
                    if sub is not None:
                        out.append(f"{pad}#{fn} msg[{n}]"); out.extend(sub)
                    else:
                        head = x[:8].hex()
                        out.append(f"{pad}#{fn} bytes[{n}] {head}{' (PNG)' if x[:4] == bytes([0x89, 0x50, 0x4E, 0x47]) else ''}")
            else:
                raise ValueError
        return out
    except (IndexError, ValueError):
        return None


def aimrt_split(b):
    """AimRT MQTT payload: [u8 len][serialization type][u8 kv count]([u16le len][key][u16le len][val])*  then message."""
    i = 0
    n = b[i]; i += 1; ser = b[i:i + n].decode(errors="replace"); i += n
    cnt = b[i]; i += 1
    ctx = {}
    for _ in range(cnt):
        kl = int.from_bytes(b[i:i + 2], "little"); i += 2; k = b[i:i + kl].decode(errors="replace"); i += kl
        vl = int.from_bytes(b[i:i + 2], "little"); i += 2; v = b[i:i + vl].decode(errors="replace"); i += vl
        ctx[k] = v
    return ser, ctx, b[i:]


for block in open(sys.argv[1], encoding="utf-8").read().split("## ")[1:]:
    topic, hx = block.strip().split("\n", 1)
    raw = bytes.fromhex(hx.strip())
    print("=" * 100); print(topic, f"({len(raw)} B)")
    try:
        ser, ctx, msg = aimrt_split(raw)
        print("  aimrt header:", ser, ctx, "| payload", len(msg), "B")
    except Exception as e:  # header guess failed
        print("  header parse failed:", e); msg = raw
    d = dump(msg)
    print("\n".join(d[:60]) if d else "  (not plain protobuf) " + msg[:80].hex())
