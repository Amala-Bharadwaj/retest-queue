import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import NumberFlow from "@number-flow/react";
import { invoke, router, view } from "@forge/bridge";
import ElasticSlider from "./rb/ElasticSlider";
import ClickSpark from "./rb/ClickSpark";
import Web from "./Web.jsx";

const MAX_LIST = 20;
const SPARKS = ["#ff3d7f", "#2f4bd8", "#ffc533"];
const pct = (x) => `${Math.round(x * 100)}%`;
const day = (t) => new Date(t).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const INSET = { top: 120, right: 330, bottom: 24, left: 400 };
const ROLE = { assignee: "Assigned to", reporter: "Reported by", component: "In component" };

function Label({ children, id }) {
  return <p id={id} className="font-mono text-[11.5px] font-semibold tracking-[0.12em] text-ink-soft uppercase">{children}</p>;
}

function Card({ children, className = "" }) {
  return <div className={`rounded-2xl border-2 border-ink bg-card shadow-[4px_4px_0_var(--color-ink)] ${className}`}>{children}</div>;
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
          trackColor="#ddd6c4" rangeColor="#ff3d7f" thumbColor="#1b1a2e" iconColor="#55536b"
          thickness={7} activeThickness={12} ariaLabel="Issues you can re-test this week" className="mt-1 w-full"
        />
      </div>
      <output aria-live="polite" className="tabular grid size-14 shrink-0 place-items-center rounded-full border-2 border-ink bg-sun font-display text-2xl font-extrabold">
        <NumberFlow value={k} />
      </output>
    </section>
  );
}

function Toggle({ checked, onChange, children }) {
  return (
    <ClickSpark sparkColor={SPARKS} sparkCount={10} sparkRadius={24} className="!inline-block !h-auto !w-auto">
      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-full border-2 border-ink bg-card py-1.5 pr-4 pl-1.5 text-sm font-semibold shadow-[2px_2px_0_var(--color-ink)]">
        <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="relative h-6 w-11 shrink-0 rounded-full border-2 border-ink bg-paper transition-colors peer-checked:bg-pink after:absolute after:top-0.5 after:left-0.5 after:size-4 after:rounded-full after:bg-ink after:transition-transform peer-checked:after:translate-x-5" aria-hidden="true" />
        {children}
      </label>
    </ClickSpark>
  );
}

function ListItem({ item, rank, active, reveal, onSelect }) {
  const back = reveal && item.reopenedLater;
  return (
    <motion.li layout initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24, transition: { duration: 0.15 } }}
      transition={{ type: "spring", stiffness: 300, damping: 28, delay: Math.min(rank - 1, 9) * 0.03 }}>
      <button type="button" onClick={() => onSelect(item.key)} aria-pressed={active}
        className={`group flex w-full items-start gap-3 rounded-xl border-2 px-3 py-2.5 text-left transition ${active ? "border-ink bg-sun shadow-[3px_3px_0_var(--color-ink)]" : "border-transparent hover:border-ink/30 hover:bg-card"}`}>
        <span className={`tabular grid size-8 shrink-0 place-items-center rounded-full font-mono text-sm font-bold text-white ${rank <= 3 ? "bg-pink" : "bg-ink"}`}>{rank}</span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 font-mono text-[13px] font-semibold">
            {item.key}
            {back && <span className="rounded bg-pink px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-white">CAME BACK</span>}
          </span>
          <span className="mt-0.5 line-clamp-2 block text-[14px] leading-snug">{item.summary}</span>
        </span>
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
        <span className={`mt-1.5 size-3 shrink-0 rotate-45 border-[1.5px] border-ink ${c.open ? "bg-sun" : "bg-mint"}`} aria-hidden="true" />
        <span>{c.relation[0].toUpperCase() + c.relation.slice(1)} <b className="font-mono text-[13px]">{c.target.key}</b>, {c.open ? "still open" : "resolved"} when the list was made.</span>
      </li>
    );
  }
  const person = c.target.kind === "person";
  return (
    <li className="flex gap-2.5">
      <span className={`mt-1 size-3.5 shrink-0 border-[1.5px] border-ink ${person ? "rounded-full bg-blue" : "bg-mint"}`} aria-hidden="true" />
      <span>
        {ROLE[c.kind]} <b>{c.target.name}</b>: {c.reopened} of {c.past} earlier closes came back
        {c.back.length > 0 && <> (<span className="font-mono text-[13px]">{c.back.join(", ")}</span>)</>}.
      </span>
    </li>
  );
}

function Detail({ item, rank, graph, reveal, demo }) {
  const links = useMemo(() => connections(graph, item.key), [graph, item.key]);
  return (
    <motion.div key={item.key} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}>
      <Label>Rank {rank} · closed {day(item.closed)}</Label>
      <button type="button" onClick={() => router.open(demo ? `https://issues.apache.org/jira/browse/${item.key}` : `/browse/${item.key}`)}
        className="mt-1 font-mono text-[15px] font-bold text-blue underline decoration-2 underline-offset-4 hover:decoration-pink">{item.key}</button>
      <h2 className="mt-1 font-display text-[21px] leading-tight font-bold text-pretty">{item.summary}</h2>
      {item.reasons.length > 0 && (
        <>
          <div className="mt-4"><Label>Why it is on the list</Label></div>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {item.reasons.map((r) => (
              <li key={r} className="rounded-full border-[1.5px] border-ink bg-pink-soft px-2.5 py-1 text-[13px] leading-tight">{r}</li>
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
      {reveal && (
        <p className={`mt-4 rounded-xl border-2 border-ink px-3 py-2 text-[14px] font-semibold ${item.reopenedLater ? "bg-pink text-white" : "bg-card"}`}>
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

  const check = queue?.byK[k];
  const listed = queue && check?.beatsRandom ? queue.items.slice(0, k) : [];
  const items = listed.map((item) => ({
    ...item,
    reopenedLater: queue.graph?.nodes.find((n) => n.id === `issue:${item.key}`)?.reopenedLater,
  }));
  const selected = items.find((i) => i.key === picked) ? picked : null;
  const select = (key) => setPicked((now) => (now === key ? null : key));

  return (
    <main className="relative grain dots min-h-[680px] overflow-hidden bg-paper md:h-[max(680px,100dvh)]">
      <div className="relative h-[420px] md:absolute md:inset-0 md:h-auto">
        {queue?.graph && items.length > 0 && (
          <Web graph={queue.graph} visible={items.map((i) => i.key)} selected={selected} onSelect={select} reveal={reveal} inset={INSET} />
        )}
      </div>

      <header className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-start justify-between gap-3 p-4 md:p-5">
        <div className="pointer-events-auto">
          <h1 className="riso font-display text-[clamp(2rem,4.2vw,3rem)] leading-[0.9] font-extrabold tracking-tight">Re-test Queue</h1>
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
              <div className="mt-3 border-t-2 border-dashed border-rule pt-3" />
              {queue.candidates === 0 ? (
                <Hold title="Nothing closed this week">No issues in this project were closed as Fixed or Done in the last 7 days.</Hold>
              ) : !check.beatsRandom ? (
                <Hold title="The ranking does not beat a random pick here">{check.reason}</Hold>
              ) : (
                <ol className="-mx-1 min-h-0 flex-1 space-y-1 overflow-y-auto px-1" aria-label={`Top ${k} issues to re-test`}>
                  <AnimatePresence initial mode="popLayout">
                    {items.map((item, i) => (
                      <ListItem key={item.key} item={item} rank={i + 1} active={item.key === selected} reveal={reveal} onSelect={select} />
                    ))}
                  </AnimatePresence>
                </ol>
              )}
              {check && <div className="mt-3 border-t-2 border-dashed border-rule pt-3"><Evidence check={check} horizon={queue.horizonDays} /></div>}
            </>
          )}
        </Card>
      </aside>

      {queue && !demo && !hasHistory(queue) && (
        <div className="absolute right-5 bottom-5 z-10 max-w-sm">
          <Card className="p-4">
            <p className="text-[14px] leading-relaxed">This project has no Fixed or Done issues reopened in the past year yet, so the ranking cannot be checked here.</p>
            <button type="button" onClick={() => setDemo(true)} className="mt-3 min-h-11 rounded-full border-2 border-ink bg-pink px-5 font-semibold text-white shadow-[3px_3px_0_var(--color-ink)]">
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
                graph={queue.graph} reveal={reveal} demo={demo} />
            </Card>
          </motion.aside>
        )}
      </AnimatePresence>

      {!selected && items.length > 0 && (
        <div className="pointer-events-none absolute right-5 bottom-5 z-10 hidden max-w-[300px] md:block">
          <Card className="p-4 text-[13px] leading-snug">
            <Label>Reading the web</Label>
            <ul className="mt-2 space-y-1.5">
              <li className="flex items-center gap-2"><span className="size-3 rounded-full border-[1.5px] border-ink bg-blue" />People who worked on this week's closes</li>
              <li className="flex items-center gap-2"><span className="size-3 rounded-full border-[1.5px] border-ink bg-pink" />Their earlier closes that came back</li>
              <li className="flex items-center gap-2"><span className="size-3 rotate-45 border-[1.5px] border-ink bg-sun" />Linked issues still open</li>
              <li className="flex items-center gap-2"><span className="h-1.5 w-5 rounded-full bg-pink" />Pink ring: share of a person's closes that came back</li>
            </ul>
            <p className="mt-2 text-ink-soft">Pick an issue to follow its connections.</p>
          </Card>
        </div>
      )}
    </main>
  );
}
