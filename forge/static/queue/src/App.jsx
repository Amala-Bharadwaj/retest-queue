import { useEffect, useState } from "react";
import { invoke, router, view } from "@forge/bridge";

const MAX_LIST = 20;
const pct = (x) => `${Math.round(x * 100)}%`;
const day = (t) => new Date(t).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });

function SizePicker({ k, setK }) {
  return (
    <section className="picker" aria-labelledby="picker-label">
      <p id="picker-label" className="eyebrow">Issues you can re-test this week</p>
      <div className="picker-row">
        <button type="button" className="step" onClick={() => setK(Math.max(1, k - 1))} aria-label="One fewer">-</button>
        <output className="k" aria-live="polite">{k}</output>
        <button type="button" className="step" onClick={() => setK(Math.min(MAX_LIST, k + 1))} aria-label="One more">+</button>
      </div>
      <input
        type="range" min="1" max={MAX_LIST} value={k} aria-labelledby="picker-label"
        onChange={(e) => setK(Number(e.target.value))}
      />
    </section>
  );
}

function Meter({ label, value, tone }) {
  return (
    <div className={`meter ${tone}`}>
      <span className="meter-label">{label}</span>
      <svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">
        <rect className="meter-track" width="100" height="8" />
        <rect className="meter-fill" width={value * 100} height="8" />
      </svg>
      <span className="meter-value">{pct(value)}</span>
    </div>
  );
}

function Evidence({ check, horizon }) {
  const held = check.heldOut;
  return (
    <section className="evidence" aria-label="How well a list this size has worked">
      <p className="eyebrow">Checked on this project's own history</p>
      {check.weeks > 0 ? (
        <>
          <Meter label={`Top ${check.k}`} value={check.recall} tone="queue" />
          <Meter label="Random pick" value={check.randomRecall} tone="random" />
          <p className="note">
            Share of reopens within {horizon} days that a weekly list of {check.k} would have caught,
            over {check.weeks} past weeks with reopens ({check.reopens} reopens in all).
          </p>
        </>
      ) : (
        <p className="note">No reopens in the past year to check against.</p>
      )}
      {held && (
        <>
          <p className="eyebrow">On {held.projects} public projects the model never saw</p>
          <p className="note">
            A list of {check.k} caught {pct(held.recall)} of reopens ({pct(held.ci[0])} to {pct(held.ci[1])}),
            against {pct(held.randomRecall)} for a random pick. It beat random on {held.projectsBeatingRandom} of
            the {held.projects} projects.
          </p>
        </>
      )}
    </section>
  );
}

function Tag({ item, rank, demo }) {
  return (
    <li className="tag" style={{ "--i": rank }}>
      <span className="eyelet" aria-hidden="true" />
      <span className="rank">{String(rank).padStart(2, "0")}</span>
      <div className="tag-body">
        <div className="tag-head">
          <button type="button" className="key" onClick={() => router.open(demo ? `https://issues.apache.org/jira/browse/${item.key}` : `/browse/${item.key}`)}>{item.key}</button>
          <span className="closed">closed {day(item.closed)}</span>
        </div>
        <p className="summary">{item.summary}</p>
        {item.reasons.length > 0 && (
          <ul className="reasons" aria-label="Why it is on the list">
            {item.reasons.map((r) => <li key={r}>{r}</li>)}
          </ul>
        )}
      </div>
    </li>
  );
}

function Hold({ title, children }) {
  return (
    <div className="hold" role="status">
      <span className="stamp">No list</span>
      <h2>{title}</h2>
      <p>{children}</p>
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
    <ol className="tags">
      {queue.items.slice(0, k).map((item, i) => <Tag key={item.key} item={item} rank={i + 1} demo={demo} />)}
    </ol>
  );
}

const hasHistory = (queue) => queue.candidates > 0 && queue.byK[1].weeks > 0;

function DemoSwitch({ demo, setDemo }) {
  return (
    <label className="demo-switch">
      <input type="checkbox" checked={demo} onChange={(e) => setDemo(e.target.checked)} />
      <span>Demo: Apache DeltaSpike history</span>
    </label>
  );
}

export default function App() {
  const [project, setProject] = useState("");
  const [queues, setQueues] = useState({});
  const [error, setError] = useState("");
  const [demo, setDemo] = useState(false);
  const [k, setK] = useState(10);
  const mode = demo ? "demo" : "real";
  const queue = queues[mode];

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
    <main className="app">
      <header className="top">
        <div className="title-row">
          <h1>Re-test Queue</h1>
          <DemoSwitch demo={demo} setDemo={setDemo} />
        </div>
        <p className="sub">
          <span className="project">{demo ? queue?.project ?? "DELTASPIKE" : project}</span>
          {queue
            ? `${queue.candidates} issues closed as Fixed or Done in the last 7 days, ranked by how likely they are to be reopened within ${queue.horizonDays} days.`
            : "Recently closed issues most likely to come back."}
        </p>
        {demo && queue && (
          <p className="demo-note">
            Demo data, not your project: Apache DeltaSpike issues from the {queue.source}, replayed as if the list
            were made on {new Date(queue.listMadeAt).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}.
            Only what was known on that day is used.
          </p>
        )}
      </header>
      {error && <Hold title="Could not read this project">{error}</Hold>}
      {!queue && !error && <p className="loading">Reading {demo ? "the DeltaSpike snapshot" : "this project's closes and reopens from the past year"}.</p>}
      {!demo && queue && !hasHistory(queue) && (
        <div className="offer">
          <p>
            This project has no Fixed or Done issues reopened in the past year yet, so the ranking cannot be checked here.
            The demo shows the same page on a public project with years of history.
          </p>
          <button type="button" onClick={() => setDemo(true)}>Show the DeltaSpike demo</button>
        </div>
      )}
      {queue && (
        <div className="layout">
          <aside className="panel">
            <SizePicker k={k} setK={setK} />
            <Evidence check={queue.byK[k]} horizon={queue.horizonDays} />
          </aside>
          <Queue queue={queue} k={k} demo={demo} />
        </div>
      )}
    </main>
  );
}
