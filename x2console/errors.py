"""Explain errors for the operator: a short title, WHY it happened and WHAT TO TRY.

The raw message (kept as `detail`) comes from aimdk.py / live.py / server.py. Patterns cover what the X2 and
Windows actually return: timeouts, refused connections, no route, HTTP 404/5xx from the robot's API, the robot
declining a command (header.code != 0), readiness checks, planning errors and the console's own safety rules.
"""
import re

TITLES = {
    "start-mapping": "Couldn't start mapping",
    "discard-mapping": "Couldn't discard the mapping run",
    "save-mapping": "Couldn't save the map",
    "set-working": "Couldn't set the working map",
    "relocalize": "Couldn't start relocalization",
    "relocalize-at": "Couldn't relocalize at that position",
    "stop-reloc": "Couldn't stop relocalization",
    "navigate": "Couldn't start the trip",
    "tour": "Couldn't start the tour",
    "nav-pause": "Couldn't pause the robot",
    "nav-resume": "Couldn't resume the robot",
    "nav-cancel": "Couldn't stop the robot's navigation",
}

CONNECT_HINT = ("Check the robot is switched on and the LAN cable is plugged in (this PC must be 10.0.1.100/24). "
                "If you use Wi-Fi or the robot's hotspot, check the addresses in Settings.")


def _target(msg):
    m = re.search(r"(?:at|from|MQTT)\s+(\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?)", msg)
    return m.group(1) if m else "the robot"


def _method(msg):
    m = re.search(r"/rpc/aimdk\.protocol\.(\w+/\w+)", msg) or re.match(r"(\w+):", msg)
    return m.group(1) if m else "this command"


def explain(message, robot_code=None, command=False):
    """-> {"reason", "hint"}. command=True: the failed call was meant to change the robot."""
    msg = str(message or "")
    low = msg.lower()
    where = _target(msg)

    if "read-only mode" in low:
        return {"reason": "Read-only mode is on, so the console blocks every command that changes the robot.",
                "hint": "Turn it off in Settings → Safety if you mean to control the robot."}
    if "needs operator confirmation" in low:
        return {"reason": "The command was not confirmed in the console's dialog, so it was not sent.",
                "hint": "Use the buttons in the console; each one asks for confirmation first."}
    if "not allowed by this console" in low:
        return {"reason": "This console only sends map, localization and navigation commands - never joint or motion commands.",
                "hint": ""}
    if msg.startswith("Not ready:"):
        checks = [c.strip() for c in msg[len("Not ready:"):].split(";") if c.strip()]
        hints = []
        joined = " ".join(checks).lower()
        if "api not reachable" in joined:
            hints.append(CONNECT_HINT)
        if "live robot state offline" in joined:
            hints.append("The live state comes over MQTT from 10.0.1.40:1883 - check the connection to the robot.")
        if "no working map" in joined:
            hints.append("Set a working map in Mapping → Map library (★).")
        if "not localized" in joined:
            hints.append("Relocalize in Mapping, or point the robot position in Navigation → Robot position.")
        if "motion mode" in joined:
            hints.append("Put the robot in STAND_DEFAULT (standing) with its remote.")
        if "navigation running" in joined or "already running" in joined:
            hints.append("Wait for the current trip, or stop it with STOP NAVIGATION.")
        return {"reason": "Some checks before guiding failed: " + "; ".join(checks) + ".", "hint": " ".join(hints)}
    if "already running" in low:
        return {"reason": "Another trip or tour is still running; the console runs one at a time.",
                "hint": "Wait for it to finish, or stop it with STOP NAVIGATION in the top bar."}

    # ---- planning (console planner)
    if "robot position unknown" in low or "robot position is" in low:
        return {"reason": "The console doesn't know where the robot stands, so it can't plan a route from there.",
                "hint": "Navigation → Robot position → Set on map (press where the robot is, drag the way it faces)."}
    if "too close to a wall" in low or "outside the explored area" in low:
        return {"reason": "The waypoint is within the safety distance of a wall, or in an area the map never explored.",
                "hint": "Move the waypoint into open space (Navigation → edit), or lower the wall clearance in Settings."}
    if msg.startswith("No route"):
        return {"reason": "No path on the map connects the robot to the waypoint while keeping the wall clearance.",
                "hint": "Check the robot position is right, the waypoint is in a reachable room, and doors were open while mapping."}
    if "outside the map" in low:
        return {"reason": "The position is outside the working map.",
                "hint": "Pick a point inside the map, or check that the right working map is set."}

    # ---- network / transport
    if "timed out" in low or "timeout" in low:
        out = (" The command may or may not have reached the robot - check its state before trying again." if command else "")
        return {"reason": f"The robot did not answer at {where} within the time limit.{out}",
                "hint": CONNECT_HINT + " The service can also be busy right after boot - try again in a moment."}
    if "10061" in msg or "connection refused" in low or "actively refused" in low or "connectionrefused" in low:
        return {"reason": f"The robot refused the connection at {where}: nothing is listening on that port "
                          "(the robot is still booting, its software is restarting, or the port is wrong).",
                "hint": "Wait a minute after the robot boots and try again. Check the ports in Settings → Robot connection."}
    if any(s in msg for s in ("10065", "10051", "10060")) or "no route to host" in low or "network is unreachable" in low:
        return {"reason": f"This PC has no network path to {where}.", "hint": CONNECT_HINT}
    if "getaddrinfo" in low or "name or service not known" in low:
        return {"reason": "The robot address in Settings is not a valid host name or IP.",
                "hint": "Use an IP address such as 10.0.1.41 (Settings → Robot connection)."}
    if any(s in low for s in ("10054", "10053", "connection reset", "connectionreset", "connection aborted",
                              "connectionaborted", "connection closed", "broken pipe")):
        return {"reason": f"The connection to {where} was cut while talking to the robot.",
                "hint": "Check the cable or Wi-Fi; the robot's software may also have restarted."}

    # ---- HTTP answers from the robot's API
    m = re.search(r"HTTP (\d{3})", msg)
    if m:
        code = int(m.group(1))
        if code == 404:
            return {"reason": f"The robot's API at {where} does not offer {_method(msg)} right now.",
                    "hint": "The robot's map/navigation service may still be starting after a reboot - wait 1-2 minutes. "
                            "If it stays, the robot software may serve it on another port."}
        if code >= 500:
            return {"reason": f"The robot's API at {where} had an internal error while handling {_method(msg)}.",
                    "hint": "Try again. If it repeats, restart the robot's software (or the robot)."}
        return {"reason": f"The robot's API at {where} rejected the request (HTTP {code}).",
                "hint": "The request format may not match this firmware (v1.0.0.31)."}

    # ---- the robot answered but declined
    if robot_code is not None or "robot answered" in low or "robot code" in low:
        detail = msg.split(":", 1)[1].strip() if ":" in msg else msg
        if "no map is stored" in low:
            return {"reason": "The robot has no saved maps.", "hint": "Build a map in Mapping first."}
        if "map not found" in low:
            return {"reason": "The robot doesn't have that map (deleted, or a wrong map ID).",
                    "hint": "Pick a map from Mapping → Map library."}
        if "commonstate_" in low or "robot answered" in low:
            return {"reason": f"The robot's navigation refused the goal ({detail}).",
                    "hint": "Check the robot is localized and standing (STAND_DEFAULT), and that the goal is in open space."}
        return {"reason": f"The robot declined the command: {detail}.",
                "hint": "Check the robot's state on the Dashboard (mode, SLAM state) and try again."}
    if "invalid response" in low:
        return {"reason": "The robot answered with data the console can't read.",
                "hint": "The robot firmware may differ from v1.0.0.31 that this console was built for."}
    if "map not available" in low:
        return {"reason": msg, "hint": "The robot's map service may be busy or offline - try again in a moment."}
    return {"reason": msg, "hint": ""}


def describe(message, title, robot_code=None, command=False):
    return {"title": title, **explain(message, robot_code, command), "detail": str(message or "")}
