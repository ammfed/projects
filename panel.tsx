import type { PanelProject, PanelProps, PanelTaskRow } from "@infinitary/contracts";
import { Disclosure, MicroLabel, Row } from "@infinitary/ui";
import { Fragment, useEffect, useState } from "react";
import { corner, RefreshButton } from "./refresh";

const STALL_MS = 15 * 60_000;

// "now", "3m", "2h", "1d": how long ago a task last moved.
const ago = (ms: number) =>
  ms < 60_000 ? "now" : ms < 3_600_000 ? `${Math.floor(ms / 60_000)}m` : ms < 86_400_000 ? `${Math.floor(ms / 3_600_000)}h` : `${Math.floor(ms / 86_400_000)}d`;

// Not started, or stopped by the captain and waiting in the backlog.
const parkedTask = (t: PanelTaskRow) => t.status === "open" || !!t.backlogSince;

// Running now, not parked.
const running = (t: PanelTaskRow) => t.status === "active" && !parkedTask(t) && (t.activity === "running" || t.activity === "starting");

// The phases in order, each with its own theme color.
const PHASES: [string, string][] = [
  ["Set up", "--idle"],
  ["Research", "--captain"],
  ["Prototype", "--accent-strong"],
  ["Plan", "--wire-dim"],
  ["Build", "--accent"],
  ["Test", "--hot"],
  ["Ship", "--danger"],
  ["Improve", "--fg-2"],
];
const phaseRank = (t: PanelTaskRow) =>
  Math.min(PHASES.length, ...(t.tags ?? []).map((g) => PHASES.findIndex(([name]) => name === g.name)).filter((i) => i >= 0));

// Keys of the tasks it waits on.
const waitsOn = (t: PanelTaskRow) =>
  new Set([...t.blockedBy, ...(t.waitChain ? [t.waitChain.on] : []), ...(t.waits ?? []).filter((w) => w.kind === "dependency").flatMap((w) => w.taskKeys ?? [])]);

// Each task after every task it waits on, set under the task it waits on; ties by phase, then board order.
const byDependency = (list: PanelTaskRow[]) => {
  const keys = new Set(list.map((t) => t.key));
  const left = list.map((t, i) => ({ t, i, rank: phaseRank(t), on: [...waitsOn(t)].filter((k) => keys.has(k) && k !== t.key) }));
  const done = new Set<string>();
  const out: { t: PanelTaskRow; depth: number }[] = [];
  const chain: string[] = [];
  while (left.length) {
    const ready = left.filter((x) => x.on.every((k) => done.has(k)));
    const pool = ready.length ? ready : left; // a loop of waits falls back to phase order
    let under: typeof pool = [];
    while (chain.length && !(under = pool.filter((x) => x.on.includes(chain[chain.length - 1]))).length) chain.pop();
    const next = (under.length ? under : pool).reduce((a, b) => (b.rank < a.rank || (b.rank === a.rank && b.i < a.i) ? b : a));
    left.splice(left.indexOf(next), 1);
    done.add(next.t.key);
    out.push({ t: next.t, depth: chain.length });
    chain.push(next.t.key);
  }
  return out;
};

// The task's short title without the project's name in front, since the project row above already says it.
const label = (t: PanelTaskRow, project: string) => {
  const s = t.shortTitle ?? t.title;
  const rest = s.toLowerCase().startsWith(project.toLowerCase() + " ") ? s.slice(project.length + 1).trim() : "";
  return rest ? rest[0].toUpperCase() + rest.slice(1) : s;
};

const toneOf = (t: PanelTaskRow) =>
  parkedTask(t) ? "idle" : t.activity === "running" || t.activity === "starting" ? "busy" : t.activity === "interrupted" ? "danger" : "ok";

// Active: a project with a task running, or started and waiting on one that runs. Quiet: every other open project.
export default function Panel({ reads, rail, point, store }: PanelProps) {
  const [projects, setProjects] = useState<PanelProject[]>([]);
  const [tasks, setTasks] = useState<PanelTaskRow[]>([]);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [now, setNow] = useState(() => Date.now());
  // Raised by the Refresh button: a new subscription reads the board again at once.
  const [round, setRound] = useState(0);
  useEffect(
    () =>
      reads.subscribe("tasks.board", { closed: false }, (b) => {
        setProjects(b?.projects ?? []);
        setTasks((b?.tasks ?? []).filter((t) => t.status === "active" || t.status === "open"));
        setNow(Date.now());
      }),
    [reads, round],
  );
  useEffect(() => {
    const read = () => void store.get("open").then((v) => setOpen((v as Record<string, boolean> | null) ?? {}));
    read();
    return store.subscribe(read);
  }, [store]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const live = projects.filter((p) => !p.archived);
  const byKey = new Map(tasks.map((t) => [t.key, t]));
  const underway = (t: PanelTaskRow) => {
    const on = t.waitChain && byKey.get(t.waitChain.on);
    return running(t) || (t.status === "active" && !parkedTask(t) && on !== undefined && running(on));
  };
  const openOf = (p: PanelProject) => tasks.filter((t) => t.projectId === p.id);
  const active = live.filter((p) => openOf(p).some(underway));
  const quiet = live.filter((p) => !active.includes(p));
  const stalled = tasks.filter((t) => !parkedTask(t) && now - t.updatedAt >= STALL_MS).length;

  useEffect(() => {
    const parts = [];
    if (active.length) parts.push({ text: `${active.length} active` });
    if (stalled) parts.push({ text: `${stalled} stalled`, strong: true });
    rail?.summarize(parts.length ? parts : null);
  }, [rail, active.length, stalled]);

  // Open unless the captain closed it; an active project starts open.
  const isOpen = (p: PanelProject) => open[p.id] ?? active.includes(p);
  const toggle = (p: PanelProject) => {
    const next = { ...open, [p.id]: !isOpen(p) };
    setOpen(next);
    void store.set("open", next);
  };

  const project = (p: PanelProject) => {
    const isActive = active.includes(p);
    return (
      <Fragment key={p.id}>
        <Row
          title={p.name}
          tone={isActive ? "busy" : "idle"}
          trailing={isActive ? String(openOf(p).filter(underway).length) : undefined}
          onClick={() => toggle(p)}
        />
        {isOpen(p) && byDependency(openOf(p)).map(({ t, depth }) => taskRow(t, depth, p.name))}
      </Fragment>
    );
  };

  const chip = (g: { id: string; name: string }) => {
    const c = `var(${PHASES.find(([name]) => name === g.name)?.[1] ?? "--fg-3"})`;
    return (
      <span
        key={g.id}
        style={{
          flexShrink: 0,
          fontSize: "var(--text-xs)",
          lineHeight: 1.5,
          padding: "0 var(--space-2)",
          borderRadius: "var(--radius-pill)",
          border: `1px solid color-mix(in srgb, ${c} 60%, transparent)`,
          background: `color-mix(in srgb, ${c} 18%, transparent)`,
          color: "var(--fg-1)",
        }}
      >
        {g.name}
      </span>
    );
  };

  // The label gives way to the rail's width; the phase chips beside it always show whole.
  const taskRow = (t: PanelTaskRow, depth: number, project: string) => (
    <div key={t.id} style={{ paddingLeft: `calc(var(--space-3) + (var(--space-5) + var(--space-1)) * ${depth})` }}>
      <Row
        title={
          <span style={{ display: "flex", alignItems: "center", gap: "var(--space-2)", minWidth: 0 }}>
            <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label(t, project)}</span>
            {t.tags?.map(chip)}
          </span>
        }
        tone={toneOf(t)}
        word={t.status === "open" ? undefined : t.backlogSince ? "parked" : undefined}
        trailing={ago(now - t.updatedAt)}
        onClick={() => void point.openTask(t.id)}
      />
    </div>
  );

  return (
    <div style={{ position: "relative", display: "flex", flexDirection: "column", gap: "var(--space-1)" }}>
      <div style={corner}>
        <RefreshButton onClick={() => setRound((n) => n + 1)} />
      </div>
      {/* With no Active label beside the button, the Quiet row starts below it. */}
      {active.length === 0 && <div style={{ height: 16 }} />}
      {active.length > 0 && <MicroLabel count={active.length}>Active</MicroLabel>}
      {active.map(project)}
      {quiet.length > 0 && (
        <Disclosure label="Quiet" count={quiet.length}>
          {quiet.map(project)}
        </Disclosure>
      )}
    </div>
  );
}
