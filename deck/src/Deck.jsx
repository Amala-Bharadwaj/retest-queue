import { useEffect, useState } from "react";
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from "motion/react";
import SpotlightCard from "../../forge/static/queue/src/rb/SpotlightCard";

const W = 1920;
const H = 1080;

function useScale() {
  const [s, setS] = useState(1);
  useEffect(() => {
    const fit = () => setS(Math.min(innerWidth / W, innerHeight / H));
    fit();
    addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  }, []);
  return s;
}

function Count({ to, decimals = 0, delay = 0.3, suffix = "" }) {
  const v = useMotionValue(0);
  const text = useTransform(v, x => x.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + suffix);
  useEffect(() => {
    const c = animate(v, to, { duration: 1.4, delay, ease: [0.2, 0.8, 0.2, 1] });
    return () => c.stop();
  }, [to]);
  return <motion.span className="tabular">{text}</motion.span>;
}

function Stamp({ children, tone = "bg-cobalt", rotate = -4, className = "" }) {
  return (
    <motion.div
      initial={{ scale: 1.6, opacity: 0, rotate: rotate - 10 }}
      animate={{ scale: 1, opacity: 1, rotate }}
      transition={{ type: "spring", stiffness: 260, damping: 18, delay: 0.35 }}
      className={`perforated inline-block drop-shadow-[0_10px_18px_rgba(25,28,44,.25)] ${className}`}
    >
      <div className={`${tone} px-8 py-5 text-envelope`}>{children}</div>
    </motion.div>
  );
}

function Kicker({ children }) {
  return <p className="m-0 font-type text-[26px] font-bold uppercase tracking-[0.25em] text-vermilion">{children}</p>;
}

function Title({ children }) {
  return (
    <motion.h1 initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.6, ease: [0.2, 0.8, 0.2, 1] }}
      className="m-0 mt-4 font-display text-[92px] leading-[1.02] text-ink">
      {children}
    </motion.h1>
  );
}

function Frame({ children }) {
  return (
    <div className="relative h-full w-full">
      <div className="airmail absolute inset-x-0 top-0 h-5" />
      <div className="airmail absolute inset-x-0 bottom-0 h-5" />
      <div className="h-full px-[150px] pt-[110px]">{children}</div>
    </div>
  );
}

function Postmark({ className = "", label = "RE-TEST" }) {
  return (
    <div className={`pointer-events-none absolute ${className}`}>
      <div className="relative flex h-[230px] w-[230px] items-center justify-center rounded-full border-[5px] border-cobalt/70 font-type text-[26px] font-bold text-cobalt/70">
        <div className="absolute inset-3 rounded-full border-2 border-cobalt/50" />
        {label}
      </div>
      <div className="cancel-lines cancel-drift absolute left-[200px] top-[93px] h-[44px] w-[520px] opacity-70" />
    </div>
  );
}

const SLIDES = [
  () => (
    <Frame>
      <Postmark className="right-[150px] top-[150px]" label="RETURNED" />
      <Kicker>Codegeist 2026, a Jira app</Kicker>
      <motion.h1 initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.7, ease: [0.2, 0.8, 0.2, 1] }}
        className="m-0 mt-6 font-display text-[190px] leading-[.95] text-cobalt">
        Re-test<br />Queue
      </motion.h1>
      <p className="m-0 mt-10 max-w-[1150px] text-[44px] leading-snug text-ink">
        Closed is not always done. When a fixed issue comes back, the bug usually reached users first.
      </p>
      <div className="absolute bottom-[190px] right-[150px]">
        <Stamp tone="bg-vermilion" rotate={6}>
          <p className="m-0 font-type text-[22px] font-bold uppercase tracking-widest">Return to sender</p>
          <p className="m-0 mt-1 font-display text-[44px]">Reopened</p>
        </Stamp>
      </div>
    </Frame>
  ),
  () => (
    <Frame>
      <Kicker>What it learned from</Kicker>
      <Title>Real Jira history from open source</Title>
      <div className="mt-16 grid grid-cols-3 gap-10">
        {[
          [16, "public Jira servers", "Public Jira Dataset (Montgomery, Lüders and Maalej, MSR 2022)", "bg-cobalt"],
          [912179, "closes where the work was marked done", "Fixed, Done, Complete, Implemented, Resolved", "bg-cobalt"],
          [20966, "reopened within 30 days", "the closes a re-test should have caught", "bg-vermilion"],
        ].map(([n, label, note, tone], i) => (
          <motion.div key={label} initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.2 + i * 0.15, duration: 0.6 }}>
            <SpotlightCard className="h-full !rounded-none !border-0 !bg-envelope !p-10 shadow-[0_18px_40px_-20px_rgba(25,28,44,.45)]" spotlightColor="rgba(31, 69, 181, 0.12)">
              <div className={`airmail-v -mx-10 -mt-10 mb-8 h-3`} />
              <p className={`m-0 font-display text-[96px] leading-none ${tone === "bg-vermilion" ? "text-vermilion" : "text-cobalt"}`}><Count to={n} delay={0.4 + i * 0.15} /></p>
              <p className="m-0 mt-5 text-[34px] font-semibold leading-tight">{label}</p>
              <p className="m-0 mt-4 font-type text-[22px] text-ink-soft">{note}</p>
            </SpotlightCard>
          </motion.div>
        ))}
      </div>
    </Frame>
  ),
  () => (
    <Frame>
      <Kicker>Only what was known at the moment of closing</Kicker>
      <Title>The signals on every ticket</Title>
      <div className="mt-14 grid grid-cols-2 gap-x-14 gap-y-7">
        {[
          ["How long it sat untouched", "Long idle closes come back less often."],
          ["How much discussion and editing it had", "Comments, people involved, status changes."],
          ["Whether it is a bug", "Issue type is one of the strongest signals."],
          ["The assignee's past reopen rate", "From closes whose 30 days had already passed."],
          ["The reporter's past reopen rate", "Same rule, so no future data leaks in."],
          ["Each reason is shown on the ticket", "The QA lead sees why it is on the list."],
        ].map(([a, b], i) => (
          <motion.div key={a} initial={{ x: -30, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ delay: 0.25 + i * 0.1, duration: 0.5 }}
            className="flex items-start gap-6 border-l-[10px] border-cobalt bg-envelope px-8 py-6 shadow-[0_14px_30px_-20px_rgba(25,28,44,.5)]">
            <span className="mt-2 h-4 w-4 shrink-0 rounded-full bg-vermilion" />
            <div>
              <p className="m-0 text-[36px] font-semibold leading-tight">{a}</p>
              <p className="m-0 mt-2 font-type text-[24px] text-ink-soft">{b}</p>
            </div>
          </motion.div>
        ))}
      </div>
    </Frame>
  ),
  () => (
    <Frame>
      <Kicker>Tested on 142 projects it never trained on</Kicker>
      <Title>A top five each week catches more</Title>
      <div className="mt-16 grid grid-cols-[1fr_1fr] gap-16">
        {[
          ["Top 5 a week", 40.5, 32.3],
          ["Top 10 a week", 59.5, 51.5],
        ].map(([k, ours, rnd], i) => (
          <div key={k} className="bg-envelope p-12 shadow-[0_18px_40px_-20px_rgba(25,28,44,.45)]">
            <p className="m-0 font-type text-[28px] font-bold uppercase tracking-widest text-ink-soft">{k}</p>
            {[["Re-test Queue", ours, "bg-cobalt", "text-cobalt"], ["Random list", rnd, "hatch", "text-ink-soft"]].map(([name, v, bar, tx], j) => (
              <div key={name} className="mt-8">
                <div className="flex items-baseline justify-between">
                  <span className="text-[32px] font-semibold">{name}</span>
                  <span className={`font-display text-[64px] ${tx}`}><Count to={v} decimals={1} suffix="%" delay={0.3 + i * 0.2 + j * 0.1} /></span>
                </div>
                <div className="mt-3 h-8 bg-manila">
                  <motion.div className={`h-full ${bar}`} initial={{ width: 0 }} animate={{ width: `${v}%` }} transition={{ delay: 0.3 + i * 0.2 + j * 0.1, duration: 1.2, ease: [0.2, 0.8, 0.2, 1] }} />
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
      <p className="m-0 mt-10 text-[30px] text-ink-soft">Share of 30-day reopens caught by that week's list, pooled over held-out projects.</p>
    </Frame>
  ),
  () => (
    <Frame>
      <Postmark className="right-[150px] top-[120px]" label="PAIRED" />
      <Kicker>Scored on exactly the same weeks</Kicker>
      <Title>The gain is real</Title>
      <div className="mt-16 flex items-end gap-20">
        <Stamp rotate={-3}>
          <p className="m-0 font-type text-[24px] font-bold uppercase tracking-widest">List of 5</p>
          <p className="m-0 font-display text-[150px] leading-none">+<Count to={8.3} decimals={1} delay={0.5} /></p>
          <p className="m-0 font-type text-[24px]">points, 95% CI 7.5 to 9.2</p>
        </Stamp>
        <Stamp rotate={4} tone="bg-vermilion">
          <p className="m-0 font-type text-[24px] font-bold uppercase tracking-widest">List of 10</p>
          <p className="m-0 font-display text-[150px] leading-none">+<Count to={8.0} decimals={1} delay={0.7} /></p>
          <p className="m-0 font-type text-[24px]">points, 95% CI 7.3 to 8.8</p>
        </Stamp>
      </div>
      <p className="m-0 mt-14 max-w-[1300px] text-[34px] leading-snug">Model recall minus random recall, bootstrapped over held-out projects. Both intervals stay above zero.</p>
    </Frame>
  ),
  () => (
    <Frame>
      <Kicker>It checks before it lists</Kicker>
      <Title>Each project earns its list</Title>
      <div className="mt-14 grid grid-cols-[1.1fr_1fr] gap-16">
        <div className="bg-envelope p-12 shadow-[0_18px_40px_-20px_rgba(25,28,44,.45)]">
          <p className="m-0 text-[36px] leading-snug">The app first replays a project's own earlier weeks. Only if the list beat random there does it show one.</p>
          <div className="mt-10 flex gap-4">
            {Array.from({ length: 14 }, (_, i) => (
              <motion.div key={i} initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ delay: 0.3 + i * 0.05 }}
                className={`h-24 flex-1 origin-bottom ${i < 7 ? "bg-cobalt-soft" : "bg-cobalt"}`} />
            ))}
          </div>
          <div className="mt-3 flex justify-between font-type text-[22px] text-ink-soft"><span>earlier weeks decide</span><span>later weeks are measured</span></div>
        </div>
        <div>
          <p className="m-0 font-display text-[170px] leading-none text-cobalt"><Count to={65} delay={0.5} /></p>
          <p className="m-0 text-[34px] font-semibold">projects pass with a list of 10</p>
          <p className="m-0 mt-10 font-display text-[130px] leading-none text-vermilion">+<Count to={8.7} decimals={1} delay={0.8} /></p>
          <p className="m-0 text-[34px] font-semibold">points gained in their later weeks</p>
          <p className="m-0 mt-2 font-type text-[22px] text-ink-soft">95% CI 7.4 to 10.0</p>
        </div>
      </div>
    </Frame>
  ),
  () => (
    <Frame>
      <Postmark className="right-[150px] top-[140px]" label="DELIVERED" />
      <Kicker>Inside Jira, and in Rovo</Kicker>
      <Title>Re-test what will come back</Title>
      <p className="m-0 mt-10 max-w-[1150px] text-[40px] leading-snug">
        A project page lists this week's closes most likely to be reopened, sized to what your team can re-test, with the reasons on each ticket. Ask Rovo for this week's re-test list in plain language.
      </p>
      <a href="./index.html" className="mt-14 inline-block bg-vermilion px-12 py-6 font-display text-[44px] text-envelope no-underline shadow-[0_16px_30px_-14px_rgba(176,42,23,.7)]">Open the app</a>
    </Frame>
  ),
];

export default function Deck() {
  const scale = useScale();
  const [i, setI] = useState(() => Math.max(0, Math.min(SLIDES.length - 1, (parseInt(location.hash.slice(1)) || 1) - 1)));
  const go = d => setI(k => Math.max(0, Math.min(SLIDES.length - 1, k + d)));
  useEffect(() => {
    history.replaceState(null, "", `#${i + 1}`);
    const key = e => {
      if (["ArrowRight", "PageDown", " "].includes(e.key)) go(1);
      if (["ArrowLeft", "PageUp"].includes(e.key)) go(-1);
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [i]);
  const Slide = SLIDES[i];
  return (
    <div className="fixed inset-0 overflow-hidden">
      <div className="absolute left-1/2 top-1/2" style={{ width: W, height: H, transform: `translate(-50%, -50%) scale(${scale})` }}>
        <AnimatePresence mode="wait">
          <motion.section key={i} aria-roledescription="slide" aria-label={`Slide ${i + 1} of ${SLIDES.length}`}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.35 }} className="absolute inset-0">
            <Slide />
          </motion.section>
        </AnimatePresence>
        <nav className="absolute bottom-12 right-14 flex items-center gap-4 bg-ink px-5 py-3 text-envelope">
          <button type="button" aria-label="Previous slide" onClick={() => go(-1)} className="h-12 w-12 cursor-pointer border-0 bg-transparent text-[28px] text-envelope">&larr;</button>
          <span className="font-type text-[22px] tabular">{i + 1} / {SLIDES.length}</span>
          <button type="button" aria-label="Next slide" onClick={() => go(1)} className="h-12 w-12 cursor-pointer border-0 bg-transparent text-[28px] text-envelope">&rarr;</button>
        </nav>
      </div>
    </div>
  );
}
