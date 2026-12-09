import { useEffect, useMemo, useRef, useState } from "react";
import { animate, useMotionValue, useMotionValueEvent, useReducedMotion, useTransform } from "motion/react";
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from "d3-force";

const RADIUS = { listed: 34, person: 24, component: 24, past: 11, linked: 13 };
const LINK_LENGTH = { assignee: 130, reporter: 150, component: 140, "reopened-before": 62, link: 110 };

function layout(graph) {
  const nodes = graph.nodes.map((n) => ({ ...n }));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const listed = nodes.filter((n) => n.kind === "listed").sort((a, b) => a.rank - b.rank);
  listed.forEach((n, i) => {
    const a = i * 2.399963;
    const r = 70 * Math.sqrt(i + 0.5);
    n.x = Math.cos(a) * r;
    n.y = Math.sin(a) * r * 0.62;
  });
  const links = graph.edges.map((e) => ({ ...e, source: byId.get(e.source), target: byId.get(e.target) }));
  for (const l of links) if (l.kind === "link") l.target.open = l.open;
  forceSimulation(nodes)
    .force("link", forceLink(links).distance((l) => LINK_LENGTH[l.kind] ?? 120).strength(0.6))
    .force("charge", forceManyBody().strength((n) => (n.kind === "past" ? -90 : -520)))
    .force("collide", forceCollide((n) => RADIUS[n.kind] + 16))
    .force("x", forceX(0).strength((n) => (n.kind === "listed" ? 0.12 : 0.06)))
    .force("y", forceY(0).strength((n) => (n.kind === "listed" ? 0.18 : 0.08)))
    .stop()
    .tick(420);
  return { nodes: byId, links };
}

function bounds(nodes, pad) {
  const xs = nodes.flatMap((n) => [n.x - RADIUS[n.kind], n.x + RADIUS[n.kind]]);
  const ys = nodes.flatMap((n) => [n.y - RADIUS[n.kind], n.y + RADIUS[n.kind] + 22]);
  const x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad;
  const y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
  return { x0, y0, w: x1 - x0, h: y1 - y0 };
}

function camera(box, size, inset) {
  const w = size.w - inset.left - inset.right;
  const h = size.h - inset.top - inset.bottom;
  const k = Math.min(w / box.w, h / box.h, 2.1);
  return {
    x: inset.left + (w - box.w * k) / 2 - box.x0 * k,
    y: inset.top + (h - box.h * k) / 2 - box.y0 * k,
    scale: k,
  };
}

function curve(a, b) {
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const dx = b.x - a.x, dy = b.y - a.y;
  return `M${a.x},${a.y} Q${mx - dy * 0.12},${my + dx * 0.12} ${b.x},${b.y}`;
}

function Ring({ r, share }) {
  const c = 2 * Math.PI * r;
  return (
    <circle r={r} fill="none" stroke="var(--color-pink)" strokeWidth="5" strokeLinecap="round"
      strokeDasharray={`${Math.max(share * c, share > 0 ? 4 : 0)} ${c}`} transform="rotate(-90)" />
  );
}

function Node({ node, state, share, reveal, checked, onSelect, onHover, labelled }) {
  const dim = state === "dim";
  const common = { opacity: dim ? 0.1 : 1, transition: "opacity 400ms ease" };
  if (node.kind === "listed") {
    const selected = state === "selected";
    const back = reveal && node.reopenedLater;
    return (
      <g transform={`translate(${node.x},${node.y})`} style={{ ...common, cursor: "pointer" }} onClick={() => onSelect(node.key)}
        onPointerEnter={() => onHover(node.key)} onPointerLeave={() => onHover(null)}>
        {selected && <circle r={50} fill="none" stroke="var(--color-sun)" strokeWidth="4" className="halo" />}
        {state === "hover" && <rect x={-64} y={-27} width={128} height={54} rx={27} fill="none" stroke="var(--color-sun)" strokeOpacity="0.6" strokeWidth="1.5" strokeDasharray="3 4" />}
        <rect x={-58} y={-21} width={116} height={42} rx={21} fill={selected ? "var(--color-sun)" : "#1d1740"}
          stroke={selected ? "var(--color-sun)" : node.rank <= 3 ? "var(--color-pink)" : "rgba(255,255,255,0.35)"} strokeWidth={1.5}
          filter={selected || node.rank <= 3 ? "url(#glow)" : undefined} />
        <circle cx={-37} cy={0} r={14} fill={checked ? "var(--color-mint)" : node.rank <= 3 ? "var(--color-pink)" : "rgba(255,255,255,0.14)"} />
        {checked ? (
          <path d="M-42.5,0.5 l4,4 l7.5,-8" fill="none" stroke="#0d0a1c" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        ) : (
          <text x={-37} y={4.5} textAnchor="middle" fontFamily="var(--font-mono)" fontWeight="700" fontSize="13" fill="#fff">{node.rank}</text>
        )}
        <text x={8} y={5} textAnchor="middle" fontFamily="var(--font-mono)" fontWeight="600" fontSize="12.5" fill={selected ? "#0d0a1c" : "var(--color-ink)"}>
          {node.key.replace(/^[A-Z0-9_]+-/, "#")}
        </text>
        {back && (
          <g transform="translate(26,-30) rotate(-10)">
            <rect x={-40} y={-11} width={80} height={22} rx={4} fill="var(--color-pink)" filter="url(#glow)" />
            <text textAnchor="middle" y={4.5} fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="700" fill="#fff">CAME BACK</text>
          </g>
        )}
      </g>
    );
  }
  if (node.kind === "person" || node.kind === "component") {
    const person = node.kind === "person";
    return (
      <g transform={`translate(${node.x},${node.y})`} style={common}>
        {person ? (
          <circle r={24} fill="var(--color-blue)" filter="url(#glow)" />
        ) : (
          <polygon points="0,-25 22,-12 22,12 0,25 -22,12 -22,-12" fill="var(--color-mint)" filter="url(#glow)" />
        )}
        {share !== null && <Ring r={31} share={share} />}
        <text y={5} textAnchor="middle" fontFamily="var(--font-display)" fontWeight="800" fontSize="15" fill="#0d0a1c">
          {person ? node.name.replace("Person ", "") : node.name.slice(0, 2).toUpperCase()}
        </text>
        {labelled && (
          <text y={48} textAnchor="middle" fontFamily="var(--font-sans)" fontWeight="600" fontSize="12" fill="var(--color-ink)">{node.name}</text>
        )}
      </g>
    );
  }
  if (node.kind === "past") {
    return (
      <g transform={`translate(${node.x},${node.y})`} style={common}>
        <circle r={11} fill="var(--color-pink)" filter="url(#glow)" />
        <path d="M-4.5,1.5 A4.8,4.8 0 1,0 -1,-4.4" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M-1.6,-7.2 L-0.6,-4.2 L-3.8,-3.3" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        {labelled && (
          <text y={25} textAnchor="middle" fontFamily="var(--font-mono)" fontSize="10.5" fill="var(--color-ink-soft)">{node.key.replace(/^[A-Z0-9_]+-/, "#")}</text>
        )}
      </g>
    );
  }
  return (
    <g transform={`translate(${node.x},${node.y})`} style={common}>
      <rect x={-10} y={-10} width={20} height={20} transform="rotate(45)" fill={node.open ? "var(--color-sun)" : "var(--color-mint)"} filter="url(#glow)" />
      {labelled && (
        <text y={27} textAnchor="middle" fontFamily="var(--font-mono)" fontSize="10.5" fill="var(--color-ink-soft)">{node.key.replace(/^[A-Z0-9_]+-/, "#")}</text>
      )}
    </g>
  );
}

function Stars({ cx, cy, still }) {
  const canvas = useRef(null);
  useEffect(() => {
    const el = canvas.current;
    const ctx = el.getContext("2d");
    const stars = Array.from({ length: 260 }, () => ({
      x: Math.random(), y: Math.random(), r: Math.random() * 1.3 + 0.25, depth: Math.random() * 0.12 + 0.02,
      phase: Math.random() * Math.PI * 2, warm: Math.random() < 0.18,
    }));
    let id;
    const draw = (now) => {
      const w = (el.width = el.clientWidth * devicePixelRatio);
      const h = (el.height = el.clientHeight * devicePixelRatio);
      ctx.clearRect(0, 0, w, h);
      for (const s of stars) {
        const x = (((s.x * w + cx.get() * s.depth * devicePixelRatio) % w) + w) % w;
        const y = (((s.y * h + cy.get() * s.depth * devicePixelRatio) % h) + h) % h;
        const twinkle = still ? 0.7 : 0.45 + 0.55 * Math.abs(Math.sin(now / 1400 + s.phase));
        ctx.globalAlpha = twinkle * (0.35 + s.depth * 4);
        ctx.fillStyle = s.warm ? "#ffd9a8" : "#e9e4ff";
        ctx.beginPath();
        ctx.arc(x, y, s.r * devicePixelRatio, 0, Math.PI * 2);
        ctx.fill();
      }
      if (!still) id = requestAnimationFrame(draw);
    };
    id = requestAnimationFrame(draw);
    const stop = [cx.on("change", () => still && requestAnimationFrame(draw)), cy.on("change", () => still && requestAnimationFrame(draw))];
    return () => { cancelAnimationFrame(id); stop.forEach((f) => f()); };
  }, [cx, cy, still]);
  return <canvas ref={canvas} className="absolute inset-0 h-full w-full" aria-hidden="true" />;
}

/** The week's connected context: listed issues, the people and components behind their reasons, and links. */
export default function Web({ graph, visible, selected, hovered, checked, onSelect, onHover, reveal, inset }) {
  const box = useRef(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const { nodes, links } = useMemo(() => layout(graph), [graph]);
  const still = useReducedMotion();

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);

  const shown = useMemo(() => {
    const ids = new Set(visible.map((k) => `issue:${k}`));
    for (const l of links) if (ids.has(l.source.id)) ids.add(l.target.id);
    for (const l of links) if (ids.has(l.source.id) && l.source.kind !== "listed") ids.add(l.target.id);
    return ids;
  }, [links, visible]);

  const focus = useMemo(() => {
    if (!selected) return null;
    const id = `issue:${selected}`;
    const ids = new Set([id]);
    const edges = new Set();
    for (const l of links) {
      if (l.source.id === id) { ids.add(l.target.id); edges.add(l); }
    }
    for (const l of links) {
      if (ids.has(l.source.id) && l.source.id !== id && l.kind === "reopened-before") { ids.add(l.target.id); edges.add(l); }
    }
    return { ids, edges };
  }, [links, selected]);

  const shares = useMemo(() => {
    const out = new Map();
    for (const l of links) {
      if (!["assignee", "reporter", "component"].includes(l.kind)) continue;
      if (focus ? l.source.id === `issue:${selected}` : !out.has(l.target.id)) {
        out.set(l.target.id, l.past ? l.reopened / l.past : 0);
      }
    }
    return out;
  }, [links, focus, selected]);

  const view = useMemo(() => {
    const pool = [...nodes.values()].filter((n) => (focus ? focus.ids.has(n.id) : shown.has(n.id)));
    return camera(bounds(pool.length ? pool : [...nodes.values()], focus ? 70 : 40), size, inset);
  }, [nodes, focus, shown, size, inset]);

  const cx = useMotionValue(view.x), cy = useMotionValue(view.y), ck = useMotionValue(view.scale);
  const transform = useTransform([cx, cy, ck], ([x, y, k]) => `translate(${x},${y}) scale(${k})`);
  const stage = useRef(null);
  useMotionValueEvent(transform, "change", (v) => stage.current?.setAttribute("transform", v));
  useEffect(() => {
    const spring = { type: "spring", stiffness: 70, damping: 18 };
    const runs = [animate(cx, view.x, spring), animate(cy, view.y, spring), animate(ck, view.scale, spring)];
    return () => runs.forEach((r) => r.stop());
  }, [view]);

  const stateOf = (n) => {
    if (n.kind === "listed" && n.key === selected) return "selected";
    if (focus && !focus.ids.has(n.id)) return "dim";
    if (n.kind === "listed" && n.key === hovered) return "hover";
    return "normal";
  };

  return (
    <div ref={box} className="absolute inset-0 overflow-hidden">
      <Stars cx={cx} cy={cy} still={still} />
      <svg width={size.w} height={size.h} className="absolute inset-0" role="img" aria-label="Graph of this week's listed issues and the people, components and earlier issues they connect to">
        <defs>
          <filter id="glow" x="-80%" y="-80%" width="260%" height="260%">
            <feGaussianBlur stdDeviation="5" result="blur" />
            <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>
        <g ref={stage} transform={transform.get()}>
          {links.filter((l) => shown.has(l.source.id) && shown.has(l.target.id)).map((l) => {
            const on = focus?.edges.has(l);
            const tone = l.kind === "reopened-before" ? "var(--color-pink)" : l.kind === "link" ? (l.open ? "var(--color-sun)" : "var(--color-mint)") : "var(--color-sun)";
            const d = curve(l.source, l.target);
            const id = `${l.source.id}>${l.target.id}>${l.kind}`;
            return (
              <g key={id}>
                <path d={d} fill="none" stroke={on ? tone : "#cfc8ff"} strokeWidth={on ? 2.2 : 1}
                  filter={on ? "url(#glow)" : undefined}
                  style={{ opacity: focus && !on ? 0.05 : on ? 0.95 : 0.22, transition: "opacity 400ms ease, stroke-width 300ms ease" }} />
                {on && !still && [0, 0.5].map((begin) => (
                  <circle key={begin} r={3.6} fill="#fff" filter="url(#glow)">
                    <animateMotion dur="1.8s" begin={`${begin * 1.8}s`} repeatCount="indefinite" path={d} />
                  </circle>
                ))}
              </g>
            );
          })}
          {[...nodes.values()].filter((n) => shown.has(n.id)).map((n) => (
            <Node key={n.id} node={n} state={stateOf(n)} share={shares.get(n.id) ?? null} reveal={reveal} checked={checked.has(n.key)}
              onSelect={onSelect} onHover={onHover}
              labelled={Boolean(focus?.ids.has(n.id)) || n.kind === "person" && !focus} />
          ))}
        </g>
      </svg>
    </div>
  );
}
