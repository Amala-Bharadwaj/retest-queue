import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import NumberFlow from "@number-flow/react";
import { invoke, router, view } from "@forge/bridge";
import ElasticSlider from "./rb/ElasticSlider";
import ClickSpark from "./rb/ClickSpark";
import Web from "./Web.jsx";
import { openStore, sameGraph, weekGraph } from "./relate.js";

const MAX_LIST = 20;
const SPARKS = ["#ff4f8b", "#8b7dff", "#ffc35c"];
const pct = (x) => `${Math.round(x * 100)}%`;
const day = (t) => new Date(t).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const INSET = { top: 120, right: 340, bottom: 30, left: 400 };
const INSET_OPEN = { ...INSET, right: 370 };
const ROLE = { assignee: "Assigned to", reporter: "Reported by", component: "In component" };

function Label({ children, id }) {
  return <p id={id} className="font-mono text-[11.5px] font-semibold tracking-[0.12em] text-ink-soft uppercase">{children}</p>;
}

function Card({ children, className = "" }) {
  return <div className={`glass rounded-2xl ${className}`}>{children}</div>;
}

function SizePicker({ k, setK }) {
  return (
    <section aria-labelledby="picker-label" className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <Label id="picker-label">Issues you can re-test this week</Label>
        <ElasticSlider
          value={k} startingValue={1} maxValue={MAX_LIST} isStepped stepSize={1}
          onChange={(v) => setK(Math.min(MAX_LIST, Math.max(1, Math.round(v))))}
          valuePosition="none"
          leftIcon={<span className="font-mono text-xs font-bold">1</span>}
          rightIcon={<span className="font-mono text-xs font-bold">20</span>}
          trackColor="#2b2450" rangeColor="#ff4f8b" thumbColor="#ffc35c" iconColor="#a7a0c8"
          thickness={7} activeThickness={12} ariaLabel="Issues you can re-test this week" className="mt-1 w-full"
        />
      </div>
      <output aria-live="polite" className="tabular grid size-14 shrink-0 place-items-center rounded-full bg-sun font-display text-2xl font-extrabold text-paper shadow-[0_0_28px_-4px_var(--color-sun)]">
        <NumberFlow value={k} />
      </output>
    </section>
  );
}

function Toggle({ checked, onChange, children }) {
  return (
    <ClickSpark sparkColor={SPARKS} sparkCount={10} sparkRadius={24} className="!inline-block !h-auto !w-auto">
      <label className="glass flex min-h-11 cursor-pointer items-center gap-2.5 rounded-full py-1.5 pr-4 pl-1.5 text-sm font-semibold">
        <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="relative h-6 w-11 shrink-0 rounded-full bg-white/10 ring-1 ring-white/20 transition-colors peer-checked:bg-pink peer-checked:shadow-[0_0_16px_-2px_var(--color-pink)] after:absolute after:top-1 after:left-1 after:size-4 after:rounded-full after:bg-ink after:transition-transform peer-checked:after:translate-x-5" aria-hidden="true" />
        {children}
      </label>
    </ClickSpark>
  );
}

function ListItem({ item, active, hovered, checked, reveal, onSelect, onHover, onCheck }) {
  const back = reveal && item.reopenedLater;
  return (
    <motion.li layout initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24, transition: { duration: 0.15 } }}
      transition={{ type: "spring", stiffness: 300, damping: 28, delay: Math.min(item.rank - 1, 9) * 0.03 }}
      onPointerEnter={() => onHover(item.key)} onPointerLeave={() => onHover(null)}
      className={`flex items-start gap-1 rounded-xl border transition ${active ? "border-sun/70 bg-sun/12 shadow-[0_0_30px_-10px_var(--color-sun)]" : hovered ? "border-white/15 bg-white/5" : "border-transparent"}`}>
      <button type="button" data-key={item.key} onClick={() => onSelect(item.key)} aria-pressed={active}
        className="flex min-w-0 flex-1 items-start gap-3 rounded-xl px-3 py-2.5 text-left">
        <span className={`tabular grid size-8 shrink-0 place-items-center rounded-full font-mono text-sm font-bold text-white transition-colors ${checked ? "bg-mint text-paper" : item.rank <= 3 ? "bg-pink shadow-[0_0_14px_-2px_var(--color-pink)]" : "bg-white/10 ring-1 ring-white/20"}`}>{item.rank}</span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 font-mono text-[13px] font-semibold">
            {item.key}
            {back && <span className="rounded bg-pink px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-white">CAME BACK</span>}
          </span>
          <span className={`mt-0.5 line-clamp-2 block text-[14px] leading-snug ${checked ? "text-ink-soft line-through decoration-white/30" : ""}`}>{item.summary}</span>
        </span>
      </button>
      <button type="button" onClick={() => onCheck(item.key)} aria-pressed={checked} aria-label={`Mark ${item.key} as re-tested`}
        title={checked ? "Re-tested" : "Mark as re-tested"}
        className={`mt-3 mr-2.5 grid size-7 shrink-0 place-items-center rounded-full border transition ${checked ? "border-mint bg-mint shadow-[0_0_16px_-3px_var(--color-mint)]" : "border-white/30 hover:border-mint hover:bg-mint/15"}`}>
        {checked && <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="#0d0a1c" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>}
      </button>
    </motion.li>
  );
}

function connections(graph, key) {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const id = `issue:${key}`;
  const out = graph.edges.filter((e) => e.source === id).map((e) => {
    const target = nodes.get(e.target);
    const back = graph.edges.filter((b) => b.source === e.target && b.kind === "reopened-before").map((b) => nodes.get(b.target).key);
    return { ...e, target, back };
  });
  return out;
}

function Connection({ c }) {
  if (c.kind === "link") {
    return (
      <li className="flex gap-2.5">
        <span className={`mt-1.5 size-3 shrink-0 rotate-45 ${c.open ? "bg-sun" : "bg-mint"}`} aria-hidden="true" />
        <span>{c.relation[0].toUpperCase() + c.relation.slice(1)} <b className="font-mono text-[13px]">{c.target.key}</b>, {c.open ? "still open" : "resolved"} when the list was made.</span>
      </li>
    );
  }
  const person = c.target.kind === "person";
  return (
    <li className="flex gap-2.5">
      <span className={`mt-1 size-3.5 shrink-0 ${person ? "rounded-full bg-blue shadow-[0_0_10px_-1px_var(--color-blue)]" : "bg-mint"}`} aria-hidden="true" />
      <span>
        {ROLE[c.kind]} <b>{c.target.name}</b>: {c.reopened} of {c.past} earlier closes came back
        {c.back.length > 0 && <> (<span className="font-mono text-[13px]">{c.back.join(", ")}</span>)</>}.
      </span>
    </li>
  );
}

function Cypher({ calls }) {
  const [open, setOpen] = useState(false);
  const total = calls.reduce((n, c) => n + (c.ms ?? 0), 0);
  return (
    <div className="mt-4 rounded-xl border border-blue/40 bg-blue-soft">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left text-[13px] font-semibold">
        <span><span className="mr-1.5 inline-block size-2 rounded-full bg-mint shadow-[0_0_8px_var(--color-mint)]" />
          Read from Relate: {calls.length} Cypher queries, {total.toFixed(1)} ms</span>
        <span className="font-mono text-ink-soft">{open ? "hide" : "show"}</span>
      </button>
      {open && (
        <div className="space-y-3 border-t border-white/10 px-3 pt-2 pb-3">
          {calls.map((c) => (
            <div key={c.label}>
              <p className="font-mono text-[11px] tracking-wider text-ink-soft uppercase">{c.label} · {c.rows} {c.rows === 1 ? "row" : "rows"} · {(c.ms ?? 0).toFixed(1)} ms</p>
              <pre className="mt-1 rounded-lg whitespace-pre-wrap break-words bg-paper/80 p-2 font-mono text-[11px] leading-relaxed text-ink">{c.query}</pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Detail({ item, rank, graph, reveal, demo, checked, onCheck, trace }) {
  const links = useMemo(() => connections(graph, item.key), [graph, item.key]);
  return (
    <motion.div key={item.key} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}>
      <Label>Rank {rank} · closed {day(item.closed)}</Label>
      <button type="button" onClick={() => router.open(demo ? `https://issues.apache.org/jira/browse/${item.key}` : `/browse/${item.key}`)}
        className="mt-1 font-mono text-[15px] font-bold text-sun underline decoration-sun/40 decoration-2 underline-offset-4 hover:decoration-pink">{item.key}</button>
      <h2 className="mt-1 font-display text-[21px] leading-tight font-bold text-pretty">{item.summary}</h2>
      {item.reasons.length > 0 && (
        <>
          <div className="mt-4"><Label>Why it is on the list</Label></div>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {item.reasons.map((r) => (
              <li key={r} className="rounded-full border border-pink/40 bg-pink-soft px-2.5 py-1 text-[13px] leading-tight">{r}</li>
            ))}
          </ul>
        </>
      )}
      {links.length > 0 && (
        <>
          <div className="mt-4"><Label>Connected context</Label></div>
          <ul className="mt-2 space-y-2 text-[14px] leading-snug">{links.map((c) => <Connection key={c.target.id + c.kind} c={c} />)}</ul>
        </>
      )}
      {trace && <Cypher calls={trace} />}
      <button type="button" onClick={() => onCheck(item.key)} aria-pressed={checked}
        className={`mt-5 flex min-h-11 w-full items-center justify-center gap-2 rounded-full border font-semibold transition active:translate-y-0.5 ${checked ? "border-mint bg-mint text-paper shadow-[0_0_26px_-6px_var(--color-mint)]" : "border-white/25 hover:border-mint hover:bg-mint/15"}`}>
        {checked ? "Re-tested" : "Mark as re-tested"}
      </button>
      {reveal && (
        <p className={`mt-4 rounded-xl border px-3 py-2 text-[14px] font-semibold ${item.reopenedLater ? "border-pink bg-pink text-white shadow-[0_0_30px_-8px_var(--color-pink)]" : "border-mint/50 bg-mint/10"}`}>
          {item.reopenedLater ? "What happened next: it was reopened within 30 days." : "What happened next: it stayed closed for 30 days."}
        </p>
      )}
    </motion.div>
  );
}

function Evidence({ check, horizon }) {
  const held = check.heldOut;
  return (
    <div className="space-y-2 text-[13px] leading-snug text-ink-soft">
      {check.weeks > 0 && (
        <p>
          On this project's own past weeks, a list of {check.k} caught <b className="text-ink">{pct(check.recall)}</b> of reopens within {horizon} days,
          against {pct(check.randomRecall)} for a random pick ({check.weeks} weeks, {check.reopens} reopens).
        </p>
      )}
      {held && (
        <p>
          On {held.projects} public projects it never trained on: <b className="text-ink">{pct(held.recall)}</b> against {pct(held.randomRecall)} for random.
        </p>
      )}
    </div>
  );
}

function Hold({ title, children }) {
  return (
    <Card className="p-5">
      <span className="inline-block -rotate-2 rounded-md bg-pink px-3 py-1 font-display text-lg font-extrabold text-white">No list this week</span>
      <h2 className="mt-3 font-display text-xl font-bold">{title}</h2>
      <p className="mt-1.5 text-[14px] leading-relaxed text-ink-soft">{children}</p>
    </Card>
  );
}

const hasHistory = (queue) => queue.candidates > 0 && queue.byK[1].weeks > 0;

export default function App() {
  const [project, setProject] = useState("");
  const [queues, setQueues] = useState({});
  const [error, setError] = useState("");
  const [demo, setDemo] = useState(import.meta.env.MODE === "demo");
  const [k, setK] = useState(10);
  const [picked, setPicked] = useState(null);
  const [reveal, setReveal] = useState(false);
  const [hovered, setHovered] = useState(null);
  const [checked, setChecked] = useState(() => new Set());
  const [relate, setRelate] = useState(null);
  const mode = demo ? "demo" : "real";
  const queue = queues[mode];
  const shownProject = demo ? queue?.project ?? "DELTASPIKE" : project;

  useEffect(() => {
    view.getContext().then((c) => setProject(c.extension.project.key));
  }, []);

  useEffect(() => {
    if (queues[mode]) return;
    setError("");
    invoke(demo ? "getDemoQueue" : "getQueue").then(
      (q) => setQueues((all) => ({ ...all, [mode]: q })),
      (e) => setError(e.message),
    );
  }, [mode]);

  useEffect(() => {
    if (!demo || !queue || relate) return;
    openStore(`${import.meta.env.BASE_URL}relate-seed.json`).then(
      (store) => {
        const graph = weekGraph(store, queue.items, queue.listMadeAt);
        setRelate({ ...store, graph, matches: sameGraph(graph, queue.graph) });
      },
      () => setRelate({ failed: true }),
    );
  }, [demo, queue]);

  const graph = demo && relate?.graph ? relate.graph : queue?.graph;
  const backtest = queue?.byK[k];
  const listed = queue && backtest?.beatsRandom ? queue.items.slice(0, k) : [];
  const items = listed.map((item, i) => ({
    ...item,
    rank: i + 1,
    reopenedLater: graph?.nodes.find((n) => n.id === `issue:${item.key}`)?.reopenedLater,
  }));
  const selected = items.find((i) => i.key === picked) ? picked : null;
  const select = (key) => setPicked((now) => (now === key ? null : key));
  const storeKey = queue ? `retest:${shownProject}:${queue.listMadeAt ?? ""}` : null;

  useEffect(() => {
    if (!storeKey) return;
    try {
      setChecked(new Set(JSON.parse(localStorage.getItem(storeKey) ?? "[]")));
    } catch {
      setChecked(new Set());
    }
  }, [storeKey]);

  const check = (key) => setChecked((now) => {
    const next = new Set(now);
    next.has(key) ? next.delete(key) : next.add(key);
    try {
      localStorage.setItem(storeKey, JSON.stringify([...next]));
    } catch {}
    return next;
  });

  const onListKey = (e) => {
    if (!items.length) return;
    const at = items.findIndex((i) => i.key === selected);
    const move = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (move) {
      e.preventDefault();
      const next = items[Math.min(items.length - 1, Math.max(0, at + move))];
      setPicked(next.key);
      document.querySelector(`[data-key="${next.key}"]`)?.focus();
    } else if (e.key === "Escape") {
      setPicked(null);
    } else if (e.key.toLowerCase() === "x" && selected) {
      check(selected);
    }
  };

  return (
    <main className="sky relative grain min-h-[680px] overflow-hidden md:h-[max(680px,100dvh)]">
      <div className="relative h-[420px] md:absolute md:inset-0 md:h-auto">
        {graph && items.length > 0 && (
          <Web graph={graph} visible={items.map((i) => i.key)} selected={selected} hovered={hovered} checked={checked} reveal={reveal}
            onSelect={select} onHover={setHovered} inset={selected ? INSET_OPEN : INSET} />
        )}
      </div>

      <header className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-start justify-between gap-3 p-4 md:p-5">
        <div className="pointer-events-auto">
          <h1 className="glow-title font-display text-[clamp(2rem,4.2vw,3rem)] leading-[0.9] font-extrabold tracking-tight">Re-test Queue</h1>
          <p className="mt-1.5 max-w-md text-[14px] leading-snug text-ink-soft">
            {queue ? (
              <><b className="font-mono text-ink">{shownProject}</b>: {queue.candidates} issues closed as Fixed or Done in the last 7 days, ranked by how likely they are to come back within {queue.horizonDays} days.</>
            ) : "Recently closed issues most likely to come back."}
          </p>
        </div>
        <div className="pointer-events-auto flex flex-wrap gap-2">
          {demo && <Toggle checked={reveal} onChange={setReveal}>Show what happened next</Toggle>}
          <Toggle checked={demo} onChange={setDemo}>Demo: Apache DeltaSpike</Toggle>
        </div>
      </header>

      <aside className="relative z-10 m-4 md:absolute md:top-[150px] md:bottom-5 md:left-5 md:m-0 md:w-[360px]">
        <Card className="flex h-full flex-col p-4">
          {error && <Hold title="Could not read this project">{error}</Hold>}
          {!queue && !error && <p className="text-ink-soft">Reading {demo ? "the DeltaSpike snapshot" : "this project's closes and reopens from the past year"}.</p>}
          {queue && (
            <>
              <SizePicker k={k} setK={setK} />
              <div className="mt-3 border-t border-rule pt-3" />
              {queue.candidates === 0 ? (
                <Hold title="Nothing closed this week">No issues in this project were closed as Fixed or Done in the last 7 days.</Hold>
              ) : !backtest.beatsRandom ? (
                <Hold title="The ranking does not beat a random pick here">{backtest.reason}</Hold>
              ) : (
                <ol onKeyDown={onListKey} className="-mx-1 min-h-0 flex-1 space-y-1 overflow-y-auto px-1" aria-label={`Top ${k} issues to re-test. Arrow keys move, X marks re-tested.`}>
                  <AnimatePresence initial mode="popLayout">
                    {items.map((item) => (
                      <ListItem key={item.key} item={item} active={item.key === selected} hovered={item.key === hovered} checked={checked.has(item.key)}
                        reveal={reveal} onSelect={select} onHover={setHovered} onCheck={check} />
                    ))}
                  </AnimatePresence>
                </ol>
              )}
              {backtest && <div className="mt-3 border-t border-rule pt-3"><Evidence check={backtest} horizon={queue.horizonDays} /></div>}
            </>
          )}
        </Card>
      </aside>

      {queue && !demo && !hasHistory(queue) && (
        <div className="absolute right-5 bottom-5 z-10 max-w-sm">
          <Card className="p-4">
            <p className="text-[14px] leading-relaxed">This project has no Fixed or Done issues reopened in the past year yet, so the ranking cannot be checked here.</p>
            <button type="button" onClick={() => setDemo(true)} className="mt-3 min-h-11 rounded-full bg-pink px-5 font-semibold text-white shadow-[0_0_26px_-6px_var(--color-pink)]">
              Show the DeltaSpike demo
            </button>
          </Card>
        </div>
      )}

      <AnimatePresence>
        {selected && (
          <motion.aside key="detail" initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 40 }}
            transition={{ type: "spring", stiffness: 260, damping: 28 }}
            className="relative z-10 m-4 md:absolute md:top-[150px] md:right-5 md:bottom-5 md:m-0 md:w-[330px]">
            <Card className="h-full overflow-y-auto p-5">
              <Detail item={items.find((i) => i.key === selected)} rank={items.findIndex((i) => i.key === selected) + 1}
                graph={graph} reveal={reveal} demo={demo} checked={checked.has(selected)} onCheck={check}
                trace={demo ? relate?.graph?.trace?.[selected] : null} />
            </Card>
          </motion.aside>
        )}
      </AnimatePresence>

      {demo && relate && !relate.failed && (
        <div className="glass pointer-events-none absolute bottom-5 left-1/2 z-10 hidden -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2 text-[12.5px] md:flex">
          <span className="size-2 rounded-full bg-mint shadow-[0_0_10px_var(--color-mint)]" />
          <span>Web read from <b>Relate</b> running in this page: {relate.nodes.toLocaleString()} nodes, {relate.relationships.toLocaleString()} relationships{relate.matches ? ", same as the app's own graph" : ""}.</span>
        </div>
      )}

      {!selected && items.length > 0 && (
        <div className="pointer-events-none absolute right-5 bottom-5 z-10 hidden max-w-[300px] md:block">
          <Card className="p-4 text-[13px] leading-snug">
            <Label>Reading the web</Label>
            <ul className="mt-2 space-y-1.5">
              <li className="flex items-center gap-2"><span className="size-3 shrink-0 rounded-full bg-blue shadow-[0_0_10px_var(--color-blue)]" />People who worked on this week's closes</li>
              <li className="flex items-center gap-2"><span className="size-3 shrink-0 rounded-full bg-pink shadow-[0_0_10px_var(--color-pink)]" />Their earlier closes that came back</li>
              <li className="flex items-center gap-2"><span className="size-3 shrink-0 rotate-45 bg-sun" />Linked issues still open</li>
              <li className="flex items-center gap-2"><span className="size-3 shrink-0 rounded-full bg-mint" />Issues you have re-tested</li>
            </ul>
            <p className="mt-2 font-mono text-[11px] text-ink-soft">Keys: arrows move, X ticks, Esc closes.</p>
          </Card>
        </div>
      )}
    </main>
  );
}
