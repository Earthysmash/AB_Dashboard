"""READ-ONLY MQTT probe: connect, subscribe to '#', record topics for a while, disconnect.
Publishes nothing. Uses no credentials; if the broker requires them, it stops and reports that.
Sends MQTT keep-alive pings, reconnects if dropped, and saves the latest sample per topic every 30 s.
Usage: python mqtt_probe.py [host] [port] [seconds] [samples_out.txt]"""
import socket
import struct
import sys
import time


def enc_str(s):
    b = s.encode()
    return struct.pack("!H", len(b)) + b


def enc_len(n):
    out = bytearray()
    while True:
        d, n = n % 128, n // 128
        out.append(d | (0x80 if n else 0))
        if not n:
            return bytes(out)


def recv_exact(sock, n):
    data = bytearray()
    while len(data) < n:
        chunk = sock.recv(n - len(data))
        if not chunk:
            raise ConnectionError("closed")
        data += chunk
    return bytes(data)


def read_packet(sock):
    h = recv_exact(sock, 1)[0]
    mult, length = 1, 0
    while True:
        d = recv_exact(sock, 1)[0]
        length += (d & 127) * mult
        mult *= 128
        if not d & 128:
            break
    return h, recv_exact(sock, length)


def connect(host, port):
    s = socket.create_connection((host, port), timeout=5)
    var = enc_str("MQTT") + bytes([4, 0x02]) + struct.pack("!H", 30)
    body = var + enc_str(f"x2-dashboard-readonly-probe-{int(time.time())}")
    s.sendall(bytes([0x10]) + enc_len(len(body)) + body)
    t, d = read_packet(s)
    if t >> 4 != 2 or d[1] != 0:
        raise PermissionError(f"broker refused anonymous connect (code {d[1] if len(d) > 1 else '?'})")
    sub = struct.pack("!H", 1) + enc_str("#") + bytes([0])
    s.sendall(bytes([0x82]) + enc_len(len(sub)) + sub)
    s.settimeout(0.5)
    return s


def save(path, seen, full):
    with open(path, "w", encoding="utf-8") as f:
        for topic in sorted(full):
            n, total, _ = seen[topic]
            f.write(f"## {topic}\n{full[topic].hex()}\n")


def main():
    host = sys.argv[1] if len(sys.argv) > 1 else "10.0.1.40"
    port = int(sys.argv[2]) if len(sys.argv) > 2 else 1883
    secs = float(sys.argv[3]) if len(sys.argv) > 3 else 8
    out = sys.argv[4] if len(sys.argv) > 4 else None
    seen, full, first_seen = {}, {}, {}
    end = time.time() + secs
    s, last_ping, last_save, reconnects = None, 0, time.time(), 0
    while time.time() < end:
        try:
            if s is None:
                s = connect(host, port)
                last_ping = time.time()
                print(f"connected to {host}:{port} anonymously (reconnects: {reconnects})", flush=True)
            if time.time() - last_ping > 20:
                s.sendall(bytes([0xC0, 0]))           # PINGREQ keep-alive
                last_ping = time.time()
            try:
                t, d = read_packet(s)
            except socket.timeout:
                continue
            if t >> 4 != 3:
                continue
            tl = struct.unpack("!H", d[:2])[0]
            topic = d[2:2 + tl].decode(errors="replace")
            qos = (t >> 1) & 3
            msg = d[2 + tl + (2 if qos else 0):]
            e = seen.setdefault(topic, [0, 0, msg[:120]])
            e[0] += 1
            e[1] += len(msg)
            if topic not in first_seen:
                first_seen[topic] = time.strftime("%H:%M:%S")
                print(f"{first_seen[topic]} new topic: {topic} ({len(msg)} B)", flush=True)
            if "hand_state" not in topic:            # skip kinematics payloads; keep the LATEST sample
                full[topic] = msg[:3_000_000]
        except PermissionError as exc:
            print(exc); return
        except (ConnectionError, OSError) as exc:
            print(f"connection lost ({exc}); reconnecting", flush=True)
            reconnects += 1
            try:
                s and s.close()
            except OSError:
                pass
            s = None
            time.sleep(1)
        if out and time.time() - last_save > 30:
            save(out, seen, full); last_save = time.time()
    if s:
        try:
            s.sendall(bytes([0xE0, 0])); s.close()   # DISCONNECT
        except OSError:
            pass
    if out:
        save(out, seen, full); print("samples written to", out)
    print(f"\n{len(seen)} topics in {secs:.0f}s (count, avg bytes, first seen):")
    for topic, (n, total, sample) in sorted(seen.items()):
        print(f"  {topic}  x{n}  ~{total // n}B  first {first_seen.get(topic)}")


if __name__ == "__main__":
    main()
