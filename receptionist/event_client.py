"""Import EventClient from the on-robot ASR/perception adapter. No fake sensor data."""
import json
import os
import time
import urllib.request


class EventClient:
    def __init__(self, port=8766):
        self.url = f"http://127.0.0.1:{port}/events"
        self.token = os.environ["RECEPTIONIST_TOKEN"]
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def send(self, kind, *, sampled_at, **fields):
        # Source timestamp must come from acquisition, never from a cached frame resend.
        event = dict(fields, type=kind, sent_at=sampled_at)
        if kind != "speech": event.setdefault("seq", time.monotonic_ns())
        req = urllib.request.Request(self.url, json.dumps(event).encode(), headers={
            "Content-Type": "application/json", "Authorization": "Bearer " + self.token})
        with self.opener.open(req, timeout=0.5) as response:
            return json.load(response)


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="Send an operator transcript to the local supervisor")
    parser.add_argument("text")
    parser.add_argument("--port", type=int, default=8766)
    args = parser.parse_args()
    print(EventClient(args.port).send("speech", sampled_at=time.time(), text=args.text))
