import { useEffect, useId, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import NumberFlow from "@number-flow/react";
import { invoke, router, view } from "@forge/bridge";
import ElasticSlider from "./rb/ElasticSlider";
import SpotlightCard from "./rb/SpotlightCard";
import ClickSpark from "./rb/ClickSpark";
import TextRollButton from "./skiper/TextRoll.jsx";

const MAX_LIST = 20;
const pct = (x) => `${Math.round(x * 100)}%`;
const day = (t) => new Date(t).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
const stampDate = (t) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" }).toUpperCase();
const TILT = [-14, 9, -6, 12, -10, 7];
const SPARKS = ["#e2412a", "#1f45b5", "#f2b33d"];

function Eyebrow({ children, id, className = "" }) {
  return (
    <p id={id} className={`font-type text-[13px] font-bold tracking-[0.08em] text-ink-soft uppercase ${className}`}>
      {children}
    </p>
  );
}

function Postmark({ top, bottom, middle, size = 92, className = "", style }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className={className} style={style} aria-hidden="true">
      <defs>
        <path id={`${id}t`} d="M 14 50 A 36 36 0 0 1 86 50" />
        <path id={`${id}b`} d="M 12 50 A 38 38 0 0 0 88 50" />
      </defs>
      <circle cx="50" cy="50" r="46" fill="none" stroke="currentColor" strokeWidth="3" />
      <circle cx="50" cy="50" r="27" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <g fill="currentColor" fontFamily="Courier Prime, monospace" fontWeight="700">
        <text fontSize="12.5" letterSpacing="2" textAnchor="middle">
          <textPath href={`#${id}t`} startOffset="50%">{top}</textPath>
        </text>
        <text fontSize="12.5" letterSpacing="2" textAnchor="middle" dominantBaseline="hanging">
          <textPath href={`#${id}b`} startOffset="50%">{bottom}</textPath>
        </text>
        <text x="50" y="55" fontSize={middle.length > 8 ? 9.5 : middle.length > 5 ? 11 : 14} textAnchor="middle">{middle}</text>
      </g>
    </svg>
  );
}

function SizePicker({ k, setK }) {
  return (
    <section aria-labelledby="picker-label">
      <Eyebrow id="picker-label">Issues you can re-test this week</Eyebrow>
      <div className="mt-3 flex items-center gap-4">
        <div className="perforated w-[124px] shrink-0 rotate-[-2deg] drop-shadow-[0_6px_10px_rgba(20,44,120,0.25)]">
          <div className="relative flex h-[132px] flex-col items-center justify-center overflow-hidden bg-cobalt text-envelope">
            <div className="absolute inset-1.5 border-2 border-envelope/70" />
            <span className="font-type text-[11px] font-bold tracking-[0.2em] uppercase">Re-test</span>
            <output aria-live="polite" className="tabular font-display text-[64px] leading-none">
              <NumberFlow value={k} />
            </output>
            <span className="font-type text-[11px] font-bold tracking-[0.2em] uppercase">per week</span>
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => setK(Math.min(MAX_LIST, k + 1))}
            aria-label="One more"
            className="grid size-11 place-items-center rounded-full border-2 border-cobalt bg-envelope font-display text-xl text-cobalt transition hover:bg-cobalt hover:text-envelope"
          >
            +
          </button>
          <button
            type="button"
            onClick={() => setK(Math.max(1, k - 1))}
            aria-label="One fewer"
            className="grid size-11 place-items-center rounded-full border-2 border-cobalt bg-envelope font-display text-xl text-cobalt transition hover:bg-cobalt hover:text-envelope"
          >
            -
          </button>
        </div>
      </div>
      <ElasticSlider
        value={k}
        startingValue={1}
        maxValue={MAX_LIST}
        isStepped
        stepSize={1}
        onChange={(v) => setK(Math.min(MAX_LIST, Math.max(1, Math.round(v))))}
        valuePosition="none"
        leftIcon={<span className="font-type text-xs font-bold">1</span>}
        rightIcon={<span className="font-type text-xs font-bold">20</span>}
        trackColor="#c9d4f2"
        rangeColor="#e2412a"
        thumbColor="#142c78"
        iconColor="#4d5268"
        thickness={8}
        activeThickness={14}
        ariaLabel="Issues you can re-test this week"
        className="mt-5 w-full"
      />
    </section>
  );
}

function Meter({ label, value, tone }) {
  return (
    <div className="grid grid-cols-[92px_1fr_44px] items-center gap-3">
      <span className="text-sm font-semibold">{label}</span>
      <span className="h-3.5 overflow-hidden rounded-full bg-manila/70">
        <motion.span
          className={`block h-full rounded-full ${tone === "queue" ? "bg-vermilion" : "hatch"}`}
          initial={false}
          animate={{ width: `${value * 100}%` }}
          transition={{ type: "spring", stiffness: 140, damping: 22 }}
        />
      </span>
      <span className="tabular text-right font-type text-[15px] font-bold">
        <NumberFlow value={value} format={{ style: "percent", maximumFractionDigits: 0 }} />
      </span>
    </div>
  );
}

function Evidence({ check, horizon }) {
  const held = check.heldOut;
  return (
    <SpotlightCard
      theme="light"
      spotlightColor="rgba(31, 69, 181, 0.22)"
      className="!rounded-2xl !p-5"
      style={{ "--spotlight-card-surface": "#fffaf0" }}
      aria-label="How well a list this size has worked"
    >
      <Eyebrow>Checked on this project's own history</Eyebrow>
      {check.weeks > 0 ? (
        <>
          <div className="mt-4 space-y-3">
            <Meter label={`Top ${check.k}`} value={check.recall} tone="queue" />
            <Meter label="Random pick" value={check.randomRecall} tone="random" />
          </div>
          <p className="mt-4 text-sm leading-relaxed text-ink-soft">
            Share of reopens within {horizon} days that a weekly list of {check.k} would have caught,
            over {check.weeks} past weeks with reopens ({check.reopens} reopens in all).
          </p>
        </>
      ) : (
        <p className="mt-3 text-sm leading-relaxed text-ink-soft">No reopens in the past year to check against.</p>
      )}
      {held && (
        <div className="mt-5 border-t-2 border-dashed border-ink/15 pt-4">
          <Eyebrow>On {held.projects} public projects the model never saw</Eyebrow>
          <p className="mt-2 text-sm leading-relaxed text-ink-soft">
            A list of {check.k} caught <strong className="text-vermilion-deep">{pct(held.recall)}</strong> of reopens ({pct(held.ci[0])} to {pct(held.ci[1])}),
            against {pct(held.randomRecall)} for a random pick. It beat random on {held.projectsBeatingRandom} of
            the {held.projects} projects.
          </p>
        </div>
      )}
    </SpotlightCard>
  );
}

function Envelope({ item, rank, demo }) {
  const hot = rank <= 3;
  return (
    <motion.li
      layout
      initial={{ opacity: 0, x: 48, rotate: 1.5 }}
      animate={{ opacity: 1, x: 0, rotate: 0 }}
      exit={{ opacity: 0, x: 48, transition: { duration: 0.18 } }}
      transition={{ type: "spring", stiffness: 260, damping: 26, delay: Math.min(rank - 1, 9) * 0.035 }}
      className="group relative flex overflow-hidden rounded-xl bg-envelope shadow-[0_1px_0_rgba(25,28,44,0.08),0_10px_24px_-14px_rgba(20,44,120,0.45)] transition-transform hover:-translate-y-0.5"
    >
      <div className="airmail-v w-2.5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 py-4 pr-4 pl-4 sm:py-5 sm:pr-[136px] sm:pl-6">
        <div className="min-h-[96px] pr-[92px] sm:min-h-0 sm:pr-0">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <TextRollButton
            aria-label={`Open ${item.key}`}
            onClick={() => router.open(demo ? `https://issues.apache.org/jira/browse/${item.key}` : `/browse/${item.key}`)}
            className="-mx-1 rounded px-1 font-type text-[15px] font-bold text-cobalt underline decoration-cobalt/40 decoration-2 underline-offset-4 hover:decoration-vermilion"
          >
            {item.key}
          </TextRollButton>
          <span className="text-sm text-ink-soft">closed {day(item.closed)}</span>
        </div>
        <p className="mt-1.5 text-[17px] leading-snug font-semibold text-pretty">{item.summary}</p>
        </div>
        {item.reasons.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Why it is on the list">
            {item.reasons.map((r) => (
              <li key={r} className="flex items-center gap-1.5 rounded-md border border-dashed border-ink/25 bg-paper/70 px-2 py-1 text-[13.5px] leading-tight">
                <span className="size-1.5 shrink-0 rounded-full bg-vermilion" aria-hidden="true" />
                {r}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="absolute top-3 right-3 sm:top-4 sm:right-5" aria-hidden="true">
        <div className={`perforated perforated-sm w-[64px] drop-shadow-[0_3px_4px_rgba(25,28,44,0.2)] sm:w-[76px] ${rank % 2 ? "rotate-[2deg]" : "rotate-[-2deg]"}`}>
          <div className={`relative flex h-[72px] flex-col items-center justify-center sm:h-[86px] ${hot ? "bg-vermilion" : "bg-cobalt"} text-envelope`}>
            <div className="absolute inset-1 border border-envelope/70" />
            <span className="font-type text-[9px] font-bold tracking-[0.2em]">RANK</span>
            <span className="tabular font-display text-[30px] leading-none sm:text-[36px]">{String(rank).padStart(2, "0")}</span>
          </div>
        </div>
        <Postmark
          top="CLOSED"
          bottom="RE-TEST"
          middle={stampDate(item.closed)}
          size={76}
          className="absolute -bottom-7 -left-7 text-cobalt-deep/60 mix-blend-multiply sm:-left-9"
          style={{ transform: `rotate(${TILT[rank % TILT.length]}deg)` }}
        />
      </div>
    </motion.li>
  );
}

function Hold({ title, children }) {
  return (
    <div role="status" className="relative overflow-hidden rounded-2xl bg-envelope p-6 shadow-[0_10px_24px_-14px_rgba(20,44,120,0.45)] sm:p-8">
      <div className="cancel-lines pointer-events-none absolute -top-1 right-0 left-1/3 h-11 opacity-25" aria-hidden="true" />
      <span className="inline-block rotate-[-4deg] border-[5px] border-double border-vermilion px-4 py-1.5 font-display text-2xl tracking-wide text-vermilion uppercase sm:text-3xl">
        No list this week
      </span>
      <h2 className="mt-5 font-display text-2xl text-cobalt-deep">{title}</h2>
      <p className="mt-2 max-w-2xl leading-relaxed text-ink-soft">{children}</p>
    </div>
  );
}

function Queue({ queue, k, demo }) {
  const check = queue.byK[k];
  if (queue.candidates === 0) {
    return <Hold title="Nothing closed this week">No issues in this project were closed as Fixed or Done in the last 7 days.</Hold>;
  }
  if (!check.beatsRandom) {
    return <Hold title="The ranking does not beat a random pick here">{check.reason}</Hold>;
  }
  return (
    <ol className="space-y-3.5" aria-label={`Top ${k} issues to re-test`}>
      <AnimatePresence initial={true} mode="popLayout">
        {queue.items.slice(0, k).map((item, i) => <Envelope key={item.key} item={item} rank={i + 1} demo={demo} />)}
      </AnimatePresence>
    </ol>
  );
}

const hasHistory = (queue) => queue.candidates > 0 && queue.byK[1].weeks > 0;

function DemoSwitch({ demo, setDemo }) {
  return (
    <ClickSpark sparkColor={SPARKS} sparkCount={10} sparkRadius={26} className="!inline-block !h-auto !w-auto">
      <label className="flex min-h-11 text-ink cursor-pointer items-center gap-3 rounded-full border-2 border-cobalt/25 bg-envelope py-1.5 pr-4 pl-1.5 shadow-sm has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-cobalt">
        <input type="checkbox" className="peer sr-only" checked={demo} onChange={(e) => setDemo(e.target.checked)} />
        <span className="relative h-7 w-12 shrink-0 rounded-full bg-manila transition-colors peer-checked:bg-vermilion after:absolute after:top-1 after:left-1 after:size-5 after:rounded-full after:bg-envelope after:shadow after:transition-transform peer-checked:after:translate-x-5" aria-hidden="true" />
        <span className="text-sm font-semibold">Demo: Apache DeltaSpike history</span>
      </label>
    </ClickSpark>
  );
}

export default function App() {
  const [project, setProject] = useState("");
  const [queues, setQueues] = useState({});
  const [error, setError] = useState("");
  const [demo, setDemo] = useState(import.meta.env.MODE === "demo");
  const [k, setK] = useState(10);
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

  return (
    <main className="mx-auto max-w-6xl px-4 pt-4 pb-12 sm:px-6">
      <header>
        <div className="airmail rounded-2xl p-2 shadow-[0_14px_30px_-18px_rgba(20,44,120,0.6)]">
          <div className="relative overflow-hidden rounded-xl bg-cobalt px-5 py-5 text-envelope sm:px-7 sm:py-6">
            <div className="cancel-lines-light pointer-events-none absolute inset-y-0 right-0 w-2/3 opacity-25 [mask-image:linear-gradient(90deg,transparent,#000_40%)]" aria-hidden="true" />
            <div className="relative flex flex-wrap items-center gap-x-5 gap-y-4">
              <Postmark top="RE-TEST" bottom="LAST 7 DAYS" middle={shownProject || "JIRA"} size={92} className="shrink-0 rotate-[-8deg] text-gum" />
              <div className="min-w-0 flex-1 basis-72">
                <h1 className="font-display text-[clamp(2.1rem,5vw,3.4rem)] leading-[0.95]">Re-test Queue</h1>
                <p className="mt-2 max-w-2xl leading-relaxed text-cobalt-soft">
                  {queue ? (
                    <>
                      <strong className="font-type text-envelope">{shownProject}</strong>: {queue.candidates} issues closed as Fixed or Done in the last 7 days, ranked by how
                      likely they are to be reopened within {queue.horizonDays} days.
                    </>
                  ) : (
                    "Recently closed issues most likely to come back."
                  )}
                </p>
              </div>
              <DemoSwitch demo={demo} setDemo={setDemo} />
            </div>
          </div>
        </div>
        {demo && queue && (
          <p className="mt-5 flex max-w-3xl overflow-hidden rounded-lg bg-envelope text-sm leading-relaxed shadow-sm">
            <span className="airmail-v w-2 shrink-0" aria-hidden="true" />
            <span className="px-4 py-3">
              Demo data, not your project: Apache DeltaSpike issues from the {queue.source}, replayed as if the list
              were made on {new Date(queue.listMadeAt).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}.
              Only what was known on that day is used.
            </span>
          </p>
        )}
      </header>
      <div className="mt-7">
        {error && <Hold title="Could not read this project">{error}</Hold>}
        {!queue && !error && (
          <div className="overflow-hidden rounded-2xl bg-envelope p-6 shadow-sm">
            <div className="cancel-lines cancel-drift h-11 opacity-40" aria-hidden="true" />
            <p className="mt-4 text-ink-soft">Reading {demo ? "the DeltaSpike snapshot" : "this project's closes and reopens from the past year"}.</p>
          </div>
        )}
        {!demo && queue && !hasHistory(queue) && (
          <div className="mb-7 flex flex-wrap items-center gap-5 overflow-hidden rounded-2xl bg-envelope p-5 shadow-sm sm:p-6">
            <p className="min-w-0 flex-1 basis-80 leading-relaxed">
              This project has no Fixed or Done issues reopened in the past year yet, so the ranking cannot be checked here.
              The demo shows the same page on a public project with years of history.
            </p>
            <ClickSpark sparkColor={SPARKS} sparkCount={12} sparkRadius={30} className="!inline-block !h-auto !w-auto">
              <button type="button" onClick={() => setDemo(true)} className="min-h-11 rounded-full bg-vermilion px-6 py-3 font-semibold text-envelope shadow-[0_4px_0_#b02a17] transition hover:bg-vermilion-deep active:translate-y-0.5 active:shadow-none">
                Show the DeltaSpike demo
              </button>
            </ClickSpark>
          </div>
        )}
        {queue && (
          <div className="grid items-start gap-6 md:grid-cols-[minmax(250px,290px)_1fr] lg:gap-8">
            <aside className="space-y-6 md:sticky md:top-4">
              <SizePicker k={k} setK={setK} />
              <Evidence check={queue.byK[k]} horizon={queue.horizonDays} />
            </aside>
            <Queue queue={queue} k={k} demo={demo} />
          </div>
        )}
      </div>
    </main>
  );
}
