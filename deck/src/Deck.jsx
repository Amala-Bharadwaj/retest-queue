import { useEffect, useRef, useState } from "react";
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from "motion/react";

const W = 1920;
const H = 1080;
const EASE = [0.2, 0.8, 0.2, 1];
const LINK = "amala-bharadwaj.github.io/retest-queue";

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

function Stars() {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current;
    const g = c.getContext("2d");
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const stars = Array.from({ length: 320 }, () => ({ x: rnd() * W, y: rnd() * H, r: 0.4 + rnd() * 1.5, p: rnd() * 6.28, s: 0.4 + rnd() * 1.2 }));
    let raf;
    const draw = (t) => {
      g.clearRect(0, 0, W, H);
      for (const s of stars) {
        g.globalAlpha = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(s.p + (t / 1000) * s.s));
        g.fillStyle = "#e9e4ff";
        g.beginPath();
        g.arc(s.x, s.y, s.r, 0, 6.29);
        g.fill();
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} width={W} height={H} className="absolute inset-0" />;
}

const WEB = {
  nodes: [
    [1290, 300, "issue"], [1520, 230, "person"], [1640, 430, "past"], [1450, 520, "person"], [1180, 520, "past"],
    [1700, 640, "issue"], [1330, 720, "component"], [1560, 820, "past"], [1080, 360, "past"], [1760, 300, "past"],
  ],
  edges: [[0, 1], [1, 2], [0, 3], [3, 4], [3, 5], [5, 6], [6, 0], [5, 7], [0, 8], [1, 9], [3, 7]],
};

const TONE = { issue: "#ffc35c", person: "#8b7dff", past: "#ff4f8b", component: "#3ee6c4" };

function Constellation({ delay = 0.3, shift = 0 }) {
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full">
      <defs>
        <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="6" result="b" />
          <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>
      <g transform={`translate(${shift} 0)`}>
      {WEB.edges.map(([a, b], i) => {
        const [x1, y1] = WEB.nodes[a];
        const [x2, y2] = WEB.nodes[b];
        return (
          <motion.line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#b9b0ff" strokeOpacity={0.45} strokeWidth={2}
            initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ delay: delay + 0.5 + i * 0.12, duration: 0.7, ease: EASE }} />
        );
      })}
      {WEB.nodes.map(([x, y, kind], i) => (
        <motion.circle key={i} cx={x} cy={y} r={kind === "issue" ? 22 : kind === "person" ? 18 : 10} fill={TONE[kind]} filter="url(#glow)"
          initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: delay + i * 0.09, duration: 0.5, ease: EASE }}
          style={{ transformBox: "fill-box", transformOrigin: "center" }} />
      ))}
      </g>
    </svg>
  );
}

function Count({ to, decimals = 0, delay = 0.4, suffix = "" }) {
  const v = useMotionValue(0);
  const text = useTransform(v, (x) => x.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + suffix);
  useEffect(() => {
    const c = animate(v, to, { duration: 1.4, delay, ease: EASE });
    return () => c.stop();
  }, [to]);
  return <motion.span className="tabular">{text}</motion.span>;
}

function Kicker({ children }) {
  return <p className="m-0 font-mono text-[24px] font-semibold uppercase tracking-[0.28em] text-pink">{children}</p>;
}

function Title({ children }) {
  return (
    <motion.h1 initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.6, ease: EASE }}
      className="m-0 mt-4 font-display text-[88px] font-bold leading-[1.02] tracking-tight">
      {children}
    </motion.h1>
  );
}

function Rise({ i = 0, className = "", children }) {
  return (
    <motion.div initial={{ y: 36, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.3 + i * 0.15, duration: 0.6, ease: EASE }} className={className}>
      {children}
    </motion.div>
  );
}

function Bar({ label, value, color, delay }) {
  return (
    <div className="mt-8">
      <div className="flex items-baseline justify-between">
        <span className="text-[32px] font-semibold">{label}</span>
        <span className="font-display text-[68px] font-bold" style={{ color }}><Count to={value} decimals={1} suffix="%" delay={delay} /></span>
      </div>
      <div className="mt-3 h-6 rounded-full bg-white/10">
        <motion.div className="h-full rounded-full" style={{ background: color, boxShadow: `0 0 24px ${color}` }}
          initial={{ width: 0 }} animate={{ width: `${value}%` }} transition={{ delay, duration: 1.3, ease: EASE }} />
      </div>
    </div>
  );
}

const SLIDES = [
  () => (
    <>
      <Constellation />
      <div className="relative px-[150px] pt-[250px]">
        <Kicker>A Jira app on a Relate graph</Kicker>
        <motion.h1 initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.8, ease: EASE }}
          className="glow-title m-0 mt-6 font-display text-[176px] font-bold leading-[.92] tracking-tight">
          Re-test<br />Queue
        </motion.h1>
        <Rise i={2}>
          <p className="m-0 mt-12 max-w-[900px] text-[42px] leading-snug text-ink-soft">
            When a bug is closed, nobody knows if it will stay closed.
          </p>
        </Rise>
      </div>
    </>
  ),
  () => (
    <div className="px-[150px] pt-[190px]">
      <Kicker>Tested on 142 public projects it never trained on</Kicker>
      <Title>A list of ten catches more reopens</Title>
      <div className="mt-14 grid grid-cols-[1.25fr_1fr] gap-14">
        <Rise i={1} className="glass rounded-[28px] p-12">
          <p className="m-0 font-mono text-[24px] font-semibold uppercase tracking-widest text-ink-soft">Share of 30-day reopens caught</p>
          <Bar label="Re-test Queue" value={59.5} color="#ff4f8b" delay={0.6} />
          <Bar label="Random list of ten" value={51.5} color="#8b7dff" delay={0.8} />
        </Rise>
        <Rise i={2} className="glass flex flex-col justify-center rounded-[28px] p-12">
          <p className="m-0 font-display text-[150px] font-bold leading-none text-sun"><Count to={81} delay={1.2} /></p>
          <p className="m-0 mt-4 text-[38px] font-semibold leading-tight">of 142 projects beat a random pick</p>
          <p className="m-0 mt-6 font-mono text-[22px] text-ink-soft">pooled AUC 0.72, five-fold split by project</p>
        </Rise>
      </div>
    </div>
  ),
  () => (
    <div className="px-[150px] pt-[190px]">
      <Kicker>One Relate file inside the repo</Kicker>
      <Title>Cypher and Python agree exactly</Title>
      <div className="mt-14 grid grid-cols-2 gap-14">
        <Rise i={1} className="glass rounded-[28px] p-12">
          <p className="m-0 font-display text-[140px] font-bold leading-none text-mint"><Count to={1492} delay={0.6} /></p>
          <p className="m-0 mt-4 text-[38px] font-semibold leading-tight">DeltaSpike closes, history features from Cypher</p>
          <p className="m-0 mt-6 font-mono text-[24px] text-ink-soft">0 mismatches with the Python pipeline</p>
        </Rise>
        <Rise i={2} className="glass rounded-[28px] p-12">
          <p className="m-0 font-display text-[140px] font-bold leading-none text-blue"><Count to={9194} delay={0.9} /></p>
          <p className="m-0 mt-4 text-[38px] font-semibold leading-tight">relationships, loaded into Relate in the browser</p>
          <p className="m-0 mt-6 font-mono text-[24px] text-ink-soft">5,060 nodes; the demo's web is read from it</p>
        </Rise>
      </div>
    </div>
  ),
  () => (
    <div className="px-[150px] pt-[190px]">
      <Kicker>An honest result</Kicker>
      <Title>Links between issues did not help the score</Title>
      <div className="mt-14 grid grid-cols-[1.25fr_1fr] gap-14">
        <Rise i={1} className="glass rounded-[28px] p-12">
          <p className="m-0 font-mono text-[24px] font-semibold uppercase tracking-widest text-ink-soft">Reopens caught by a list of five</p>
          <Bar label="Without link features" value={40.5} color="#ff4f8b" delay={0.6} />
          <Bar label="With link features" value={40.3} color="#8b7dff" delay={0.8} />
        </Rise>
        <Rise i={2} className="glass flex flex-col justify-center rounded-[28px] p-12">
          <p className="m-0 text-[40px] font-semibold leading-snug">So they stay out of the score, and on the screen as context.</p>
          <p className="m-0 mt-6 font-mono text-[22px] text-ink-soft">pooled AUC 0.721 either way</p>
        </Rise>
      </div>
    </div>
  ),
  () => (
    <>
      <Constellation delay={0.1} shift={130} />
      <div className="relative px-[150px] pt-[300px]">
        <motion.h1 initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.8, ease: EASE }}
          className="glow-title m-0 font-display text-[150px] font-bold leading-[.95] tracking-tight">
          Re-test<br />the right issues first.
        </motion.h1>
        <Rise i={2}>
          <a href="./index.html" className="glass mt-14 inline-block rounded-full px-10 py-5 font-mono text-[34px] text-ink no-underline">{LINK}</a>
        </Rise>
      </div>
    </>
  ),
];

export default function Deck() {
  const scale = useScale();
  const [i, setI] = useState(() => Math.max(0, Math.min(SLIDES.length - 1, (parseInt(location.hash.slice(1)) || 1) - 1)));
  const go = (d) => setI((k) => Math.max(0, Math.min(SLIDES.length - 1, k + d)));
  useEffect(() => {
    history.replaceState(null, "", `#${i + 1}`);
    const key = (e) => {
      if (["ArrowRight", "PageDown", " "].includes(e.key)) go(1);
      if (["ArrowLeft", "PageUp"].includes(e.key)) go(-1);
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [i]);
  const Slide = SLIDES[i];
  return (
    <div className="sky fixed inset-0 overflow-hidden">
      <div className="absolute left-1/2 top-1/2" style={{ width: W, height: H, transform: `translate(-50%, -50%) scale(${scale})` }}>
        <Stars />
        <AnimatePresence mode="wait">
          <motion.section key={i} aria-roledescription="slide" aria-label={`Slide ${i + 1} of ${SLIDES.length}`}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.35 }} className="absolute inset-0">
            <Slide />
          </motion.section>
        </AnimatePresence>
        <nav className="glass absolute bottom-12 right-14 flex items-center gap-4 rounded-full px-5 py-2">
          <button type="button" aria-label="Previous slide" onClick={() => go(-1)} className="h-12 w-12 cursor-pointer border-0 bg-transparent text-[28px] text-ink">&larr;</button>
          <span className="font-mono text-[22px] tabular">{i + 1} / {SLIDES.length}</span>
          <button type="button" aria-label="Next slide" onClick={() => go(1)} className="h-12 w-12 cursor-pointer border-0 bg-transparent text-[28px] text-ink">&rarr;</button>
        </nav>
      </div>
    </div>
  );
}
