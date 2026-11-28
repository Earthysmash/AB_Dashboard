// Types and calls for the console's local JSON API (x2console/server.py).

export type Readiness = { ok: boolean; text: string };
export type Trip = {
  room: string; x: number; y: number; task_id: string; started: number; state: string;
  ended: number | null; elapsed: number;
};
export type Reloc = {
  map_id: string; name: string; started: number; result: string | null; ended: number | null; elapsed: number;
};
export type MapMeta = { w: number; h: number; res: number; ox: number; oy: number; name?: string; id?: string };
export type Pose = [number, number, number];
export type Realtime = MapMeta & { robot: Pose | null; robot_m: [number, number] | null; path_len: number; at: number };
export type Camera = { id: number; name: string; age: number | null };
export type RobotPose = { x: number; y: number; yaw: number; source: string; at: number; map_id: string | null };
export type Via = [number, number, number];
export type Leg = { path: [number, number][]; via: Via[]; length: number | null; note?: string };
export type Stop = { name: string; x: number; y: number; yaw: number; dwell: number };
export type Job = {
  kind: "trip" | "tour"; name: string; stops: Stop[]; stop_i: number; via_i: number; leg: Leg | null;
  state: "planning" | "running" | "paused" | "dwell" | "done" | "failed" | "cancelled"; message: string;
  started: number; ended: number | null; task_id: string | null; paused: boolean; mode: string; elapsed: number;
  reason?: string; hint?: string;
};
export type Plan = Leg & { ok: true; to: Room; start: RobotPose; snapped_start: boolean; snapped_goal: boolean };
export type Route = { name: string; stops: { waypoint: string; dwell: number }[] };

export type State = {
  version: string;
  now: number;
  read_only: boolean;
  api: { ok: boolean | null; error: string } & Explained;
  live: { status: string; error: string; channels: number } & Explained;
  mode: string;
  control: string;
  robot_state: string;
  battery: number | null;
  main_state: string;
  slam_state: string;
  loc_running: boolean | null;
  build_progress: number | null;
  localized: { id: string | null; name: string };
  working: { id: string | null; name: string };
  maps: { id: string; name: string }[];
  nav: { state: string; task: string };
  trip: Trip | null;
  reloc: Reloc | null;
  reloc_timeout: number;
  readiness: Readiness[];
  ready: boolean;
  pose: RobotPose | null;
  pose_note: string;
  job: Job | null;
  planner: "console" | "robot";
  realtime: Realtime | null;
  bridge: {
    status: string; detail: string; robot_topics: number; cameras: Camera[];
    lidar: { points: number; frame: string; age: number } | null;
  };
  history: [number, number][];
};

export type Room = { name: string; x: number; y: number; yaw: number };
export type LiveOverlay = {
  live: boolean; meta?: MapMeta; robot?: Pose | null; path?: [number, number][]; points?: [number, number][];
};
export type Settings = {
  read_only: boolean; api_host: string; map_port: number; pnc_port: number; loc_state: string; mqtt: string;
  bridge_url: string; planner: "console" | "robot"; plan_inflate_m: number; plan_via_max_m: number;
  version: string; data_dir: string;
};

export const rad = (deg: number) => (deg * Math.PI) / 180;
/** radians -> degrees in -180..180 */
export const deg = (r: number) => {
  let d = Math.round((r * 180) / Math.PI) % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
};

/** Error from the console API, with the server's explanation (title / why / what to try). */
export class ApiError extends Error {
  title?: string;
  reason?: string;
  hint?: string;
  detail?: string;
  constructor(data: { error?: string; title?: string; reason?: string; hint?: string; detail?: string }, status?: number) {
    super(data.error || `HTTP ${status}`);
    this.title = data.title;
    this.reason = data.reason;
    this.hint = data.hint;
    this.detail = data.detail;
  }
}

async function handle(r: Response) {
  const data = await r.json().catch(() => ({}));
  if (!r.ok || data.ok === false) throw new ApiError(data, r.status);
  return data;
}

export type Explained = { reason?: string; hint?: string };

export function getJSON<T>(path: string): Promise<T> {
  return fetch(path, { cache: "no-store" }).then(handle) as Promise<T>;
}

/** POST/DELETE to the console. confirm=true only after the operator confirmed a dialog. */
export function send(method: "POST" | "DELETE", path: string, body?: unknown, confirm = false) {
  return fetch(path, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-X2-Console": "1",
      ...(confirm ? { "X-X2-Confirm": "yes" } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(handle) as Promise<{ ok: true; message: string; [k: string]: unknown }>;
}

export const command = (action: string, body: object = {}) => send("POST", `/api/cmd/${action}`, body, true);

// AimDK map convention: u = ox + x*res, v = oy - y*res (pixels down, metres up)
export const pxToM = (u: number, v: number, m: MapMeta): [number, number] => [(u - m.ox) / m.res, (m.oy - v) / m.res];
export const mToPx = (x: number, y: number, m: MapMeta): [number, number] => [m.ox + x * m.res, m.oy - y * m.res];
