import { Camera, Check, Copy, Radar } from "lucide-react";
import { useState } from "react";
import { Alert, Badge, Card, CardHeader, Empty, PageHeader, type Tone } from "../components/ui";
import { useApp } from "../context";

const BRIDGE_CMD = `source /opt/ros/humble/setup.bash
source /agibot/data/home/agi/.aima/env/bashrc
ros2 launch foxglove_bridge foxglove_bridge_launch.xml`;

export function Sensors() {
  const { state } = useApp();
  const [copied, setCopied] = useState(false);
  if (!state) return <PageHeader title="Sensors" />;
  const b = state.bridge;
  const tone: Tone = b.status === "live" ? "success" : b.status === "off" ? "light" : b.status === "connecting" ? "primary" : "warning";
  const t = Math.floor(state.now);

  return (
    <>
      <PageHeader title="Sensors" />
      {b.status !== "live" && (
        <Alert variant="warning" title="Live cameras and LiDAR need a bridge on the robot" className="mb-6">
          <p>
            The robot's HTTP API and MQTT do not carry them. AgiBot's documented way is <code className="rounded bg-white/60 px-1 dark:bg-white/10">foxglove_bridge</code> on PC2. Run it in an SSH session to{" "}
            <code className="rounded bg-white/60 px-1 dark:bg-white/10">agi@10.0.1.41</code> (temporary - Ctrl+C stops it). This console connects within 15 s and only subscribes.
          </p>
          <div className="relative mt-3">
            <pre className="overflow-x-auto rounded-lg bg-gray-900 p-4 pr-12 font-mono text-theme-xs leading-6 text-gray-100 dark:bg-gray-950">{BRIDGE_CMD}</pre>
            <button
              type="button"
              title="Copy"
              onClick={() => {
                navigator.clipboard?.writeText(BRIDGE_CMD).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                });
              }}
              className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-md bg-white/10 text-gray-300 hover:bg-white/20"
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            </button>
          </div>
        </Alert>
      )}

      <Card className="mb-6 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-lg font-semibold text-gray-800 dark:text-white/90">Foxglove bridge</h3>
            <p className="mt-1 break-all text-theme-sm text-gray-500 dark:text-gray-400">{b.detail || "Set the bridge URL in Settings"}</p>
          </div>
          <div className="flex items-center gap-3">
            <Badge tone="light">{b.robot_topics} robot topics</Badge>
            <Badge tone={tone} dot>
              {b.status}
            </Badge>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-6 2xl:grid-cols-3">
        {b.cameras.map((c) => (
          <Card key={c.id} className="overflow-hidden">
            <div className="aspect-video bg-gray-100 dark:bg-gray-900">
              {c.age !== null ? (
                <img src={`/api/camera/${c.id}?t=${t}`} alt={c.name} className="h-full w-full object-contain" />
              ) : (
                <Empty icon={<Camera className="h-6 w-6" />} title="No video" />
              )}
            </div>
            <div className="flex items-center justify-between px-5 py-4">
              <span className="text-theme-sm font-medium text-gray-800 dark:text-white/90">{c.name}</span>
              <Badge tone={c.age === null ? "light" : c.age < 3 ? "success" : "warning"} dot>
                {c.age === null ? "waiting" : `${c.age.toFixed(1)} s ago`}
              </Badge>
            </div>
          </Card>
        ))}
        <Card className="overflow-hidden">
          <div className="aspect-video bg-gray-950">
            {b.lidar ? (
              <img src={`/api/lidar.png?t=${t}`} alt="LiDAR" className="h-full w-full object-contain" />
            ) : (
              <Empty icon={<Radar className="h-6 w-6" />} title="No LiDAR data" />
            )}
          </div>
          <div className="px-5 py-4">
            <CardHeader
              title={<span className="text-theme-sm">LiDAR · top view ±8 m</span>}
              subtitle="Sensor frame: up = forward, coloured by height"
              right={b.lidar ? <Badge tone="success" dot>{b.lidar.points} pts</Badge> : <Badge dot>waiting</Badge>}
            />
          </div>
        </Card>
      </div>
    </>
  );
}
