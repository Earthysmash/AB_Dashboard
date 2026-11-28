import { useEffect, useState } from "react";
import { getJSON } from "../api";
import { Card, CardHeader, PageHeader, Segmented } from "../components/ui";
import { parseLog } from "../util";
import { CommandTable } from "./Dashboard";

type Filter = "all" | "commands" | "problems";

export function Activity() {
  const [lines, setLines] = useState<string[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  useEffect(() => {
    const load = () => getJSON<{ lines: string[] }>("/api/log").then((d) => setLines(d.lines)).catch(() => {});
    load();
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, []);
  const shown = lines
    .filter((l) => {
      const k = parseLog(l).kind;
      return filter === "all" || (filter === "commands" ? k === "COMMAND" : k === "FAILED" || k === "DECLINED");
    })
    .reverse();
  return (
    <>
      <PageHeader title="Activity log" />
      <Card className="overflow-hidden px-4 pb-3 pt-4 sm:px-6">
        <CardHeader
          title="Commands sent to the robot"
          subtitle="This session, newest first. The full history is in data/activity.log."
          right={
            <div className="w-[300px] max-w-full">
              <Segmented
                value={filter}
                onChange={setFilter}
                options={[
                  { value: "all", label: "All" },
                  { value: "commands", label: "Commands" },
                  { value: "problems", label: "Problems" },
                ]}
              />
            </div>
          }
        />
        <CommandTable lines={shown} />
      </Card>
    </>
  );
}
