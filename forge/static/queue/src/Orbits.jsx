import { useEffect, useMemo, useRef, useState } from "react";
import { animate, useMotionValue, useMotionValueEvent, useReducedMotion, useTransform } from "motion/react";

const CORE = 52;
const GOLDEN = 2.39996;
const short = (key) => key.replace(/^[A-Z0-9_]+-/, "#");

function orbitRadius(rank, k) {
  const step = k > 12 ? 26 : 34;
  return CORE + 46 + (rank - 1) * step;
}

function camera(box, size, inset, max = 1.9) {
  const w = size.w - inset.left - inset.right;
  const h = size.h - inset.top - inset.bottom;
  const k = Math.min(w / box.w, h / box.h, max);
  return {
    x: inset.left + (w - box.w * k) / 2 - box.x0 * k,
    y: inset.top + (h - box.h * k) / 2 - box.y0 * k,
    scale: k,
  };
}

function boxAround(points, pad) {
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const x0 = Math.min(...xs) - pad, y0 = Math.min(...ys) - pad;
  return { x0, y0, w: Math.max(...xs) + pad - x0, h: Math.max(...ys) + pad - y0 };
}

function useClock(running) {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!running) return;
    let last = performance.now(), id;
    const tick = (now) => {
      setT((v) => v + Math.min(now - last, 50) / 1000);
      last = now;
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [running]);
  return t;
}

function neighbourhood(graph, key) {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const id = `issue:${key}`;
  const hubs = graph.edges.filter((e) => e.source === id && e.kind !== "link")
    .map((e) => ({ ...e, node: nodes.get(e.target), moons: graph.edges.filter((b) => b.source === e.target && b.kind === "reopened-before").map((b) => nodes.get(b.target)) }));
  const links = graph.edges.filter((e) => e.source === id && e.kind === "link").map((e) => ({ ...e, node: nodes.get(e.target) }));
  return { hubs, links };
}

function Core({ done, total, reveal, back }) {
  const r = CORE - 8;
  const c = 2 * Math.PI * r;
  const share = total ? done / total : 0;
  return (
    <g>
      <circle r={CORE + 14} fill="var(--color-pink)" opacity="0.08" className="halo" />
      <circle r={CORE} fill="var(--color-ink)" />
      <circle r={r} fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="7" />
      <circle r={r} fill="none" stroke="var(--color-mint)" strokeWidth="7" strokeLinecap="round" transform="rotate(-90)"
        strokeDasharray={`${share * c} ${c}`} style={{ transition: "stroke-dasharray 500ms cubic-bezier(.2,.8,.2,1)" }} />
      {reveal ? (
        <>
          <text y={4} textAnchor="middle" fontFamily="var(--font-display)" fontWeight="800" fontSize="26" fill="#fff">{back}</text>
          <text y={22} textAnchor="middle" fontFamily="var(--font-mono)" fontSize="8.5" fill="rgba(255,255,255,0.7)" letterSpacing="1">CAME BACK</text>
        </>
      ) : (
        <>
          <text y={5} textAnchor="middle" fontFamily="var(--font-display)" fontWeight="800" fontSize="24" fill="#fff">{done}/{total}</text>
          <text y={22} textAnchor="middle" fontFamily="var(--font-mono)" fontSize="8.5" fill="rgba(255,255,255,0.7)" letterSpacing="1">RE-TESTED</text>
        </>
      )}
    </g>
  );
}

function Comet({ item, pos, angle, state, checked, reveal, onSelect, onHover }) {
  const back = reveal && item.reopenedLater;
  const stayed = reveal && !item.reopenedLater;
  const fill = state === "selected" ? "var(--color-sun)" : checked ? "var(--color-card)" : back ? "var(--color-pink)" : "var(--color-card)";
  const tail = !checked && !reveal && state !== "dim";
  const tailLen = 0.5 - item.rank * 0.012;
  return (
    <g style={{ opacity: state === "dim" ? 0.16 : 1, transition: "opacity 400ms ease" }}>
      {tail && [1, 0.62, 0.3].map((f, i) => {
        const a = angle - tailLen * f;
        return (
          <path key={f} d={`M${Math.cos(a) * pos.r},${Math.sin(a) * pos.r} A${pos.r},${pos.r} 0 0 1 ${pos.x},${pos.y}`} fill="none"
            stroke="var(--color-pink)" strokeOpacity={0.14 + i * 0.12} strokeWidth={Math.max(3, 13 - item.rank * 0.8) * (0.6 + i * 0.2)} strokeLinecap="round" />
        );
      })}
      <g transform={`translate(${pos.x},${pos.y})`} style={{ cursor: "pointer" }}
        onClick={() => onSelect(item.key)} onPointerEnter={() => onHover(item.key)} onPointerLeave={() => onHover(null)}>
        {state === "selected" && <circle r={42} fill="none" stroke="var(--color-sun)" strokeWidth="5" className="halo" />}
        {state === "hover" && <circle r={36} fill="none" stroke="var(--color-ink)" strokeWidth="1.5" strokeDasharray="3 4" />}
        <rect x={-52} y={-19} width={104} height={38} rx={19} fill={fill} stroke={stayed ? "var(--color-mint)" : "var(--color-ink)"}
          strokeWidth={state === "selected" ? 3 : 2} strokeDasharray={checked && !reveal ? "5 4" : undefined} />
        <circle cx={-33} r={13} fill={checked ? "var(--color-mint)" : item.rank <= 3 ? "var(--color-pink)" : "var(--color-ink)"} />
        {checked ? (
          <path d="M-38,0.5 l3.8,3.8 l7,-7.6" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        ) : (
          <text x={-33} y={4.6} textAnchor="middle" fontFamily="var(--font-mono)" fontWeight="700" fontSize="13" fill="#fff">{item.rank}</text>
        )}
        <text x={11} y={5} textAnchor="middle" fontFamily="var(--font-mono)" fontWeight="600" fontSize="15" fill={back && state !== "selected" ? "#fff" : "var(--color-ink)"}>{short(item.key)}</text>
      </g>
    </g>
  );
}

function Neighbourhood({ at, hood, angle }) {
  const ux = Math.cos(angle), uy = Math.sin(angle);
  const spots = hood.hubs.map((h, i) => {
    const spread = hood.hubs.length > 1 ? (i / (hood.hubs.length - 1) - 0.5) * 1.3 : 0;
    const a = Math.atan2(uy, ux) + spread;
    return { ...h, x: at.x + Math.cos(a) * 150, y: at.y + Math.sin(a) * 150, a };
  });
  const linkSpots = hood.links.map((l, i) => {
    const a = Math.atan2(uy, ux) + Math.PI / 2 + (i - (hood.links.length - 1) / 2) * 0.5;
    return { ...l, x: at.x + Math.cos(a) * 95, y: at.y + Math.sin(a) * 95 };
  });
  return (
    <g>
      {spots.map((h) => (
        <g key={h.node.id}>
          <line x1={at.x} y1={at.y} x2={h.x} y2={h.y} stroke="var(--color-ink)" strokeWidth="2" className="flow" />
          {h.moons.map((m, j) => {
            const ma = h.a + (h.moons.length > 1 ? (j / (h.moons.length - 1) - 0.5) * 1.6 : 0);
            const mx = h.x + Math.cos(ma) * 52, my = h.y + Math.sin(ma) * 52;
            return (
              <g key={m.id}>
                <line x1={h.x} y1={h.y} x2={mx} y2={my} stroke="var(--color-pink)" strokeWidth="1.8" />
                <circle cx={mx} cy={my} r={10} fill="var(--color-pink)" stroke="var(--color-ink)" strokeWidth="1.5" />
                <text x={mx} y={my + 24} textAnchor="middle" fontFamily="var(--font-mono)" fontSize="10" fill="var(--color-ink-soft)">{short(m.key)}</text>
              </g>
            );
          })}
          <g transform={`translate(${h.x},${h.y})`}>
            <circle r={36} fill="none" stroke="var(--color-pink)" strokeWidth="4.5" strokeLinecap="round" transform="rotate(-90)"
              strokeDasharray={`${(h.past ? h.reopened / h.past : 0) * 2 * Math.PI * 36} ${2 * Math.PI * 36}`} />
            {h.node.kind === "person" ? (
              <circle r={27} fill="var(--color-blue)" stroke="var(--color-ink)" strokeWidth="2" />
            ) : (
              <polygon points="0,-28 24,-14 24,14 0,28 -24,14 -24,-14" fill="var(--color-mint)" stroke="var(--color-ink)" strokeWidth="2" />
            )}
            <text y={6} textAnchor="middle" fontFamily="var(--font-display)" fontWeight="800" fontSize="17" fill="#fff">
              {h.node.kind === "person" ? h.node.name.replace("Person ", "") : h.node.id.slice(10, 12).toUpperCase()}
            </text>
            <text y={Math.sin(h.a) > 0.2 ? -46 : 56} textAnchor="middle" fontFamily="var(--font-sans)" fontWeight="600" fontSize="12.5" fill="var(--color-ink)"
              paintOrder="stroke" stroke="var(--color-paper)" strokeWidth="4">
              {h.kind === "assignee" ? "Assignee" : h.kind === "reporter" ? "Reporter" : "Component"}: {h.reopened}/{h.past} came back
            </text>
          </g>
        </g>
      ))}
      {linkSpots.map((l) => (
        <g key={l.node.id}>
          <line x1={at.x} y1={at.y} x2={l.x} y2={l.y} stroke={l.open ? "var(--color-sun)" : "var(--color-mint)"} strokeWidth="2" strokeDasharray="4 4" />
          <rect x={l.x - 9} y={l.y - 9} width={18} height={18} transform={`rotate(45 ${l.x} ${l.y})`} fill={l.open ? "var(--color-sun)" : "var(--color-mint)"} stroke="var(--color-ink)" strokeWidth="1.5" />
          <text x={l.x} y={l.y + 27} textAnchor="middle" fontFamily="var(--font-mono)" fontSize="10" fill="var(--color-ink-soft)">{short(l.node.key)}</text>
        </g>
      ))}
    </g>
  );
}

/** This week's closes as comets around the team: the closer the orbit, the more likely the issue comes back. */
export default function Orbits({ items, graph, selected, hovered, checked, reveal, onSelect, onHover, inset }) {
  const box = useRef(null);
  const stage = useRef(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [pointerIn, setPointerIn] = useState(false);
  const still = useReducedMotion();
  const t = useClock(!still);
  const radii = useRef(new Map());
  const drift = useRef(0);
  const lastT = useRef(0);

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);

  const k = items.length;
  const paused = pointerIn || selected || hovered;
  drift.current += paused ? 0 : (t - lastT.current);
  lastT.current = t;

  const placed = items.map((item) => {
    const target = reveal && item.reopenedLater ? CORE + 26 : orbitRadius(item.rank, k);
    const current = radii.current.get(item.key) ?? target + 520;
    const r = still ? target : current + (target - current) * 0.09;
    radii.current.set(item.key, r);
    const speed = 0.05 * Math.pow(orbitRadius(1, 10) / orbitRadius(item.rank, k), 1.5);
    const angle = -Math.PI / 2 + item.rank * GOLDEN + drift.current * speed + (r - target) / 520;
    return { item, angle, pos: { r, x: Math.cos(angle) * r, y: Math.sin(angle) * r } };
  });

  const focus = placed.find((p) => p.item.key === selected);
  const hood = useMemo(() => (selected ? neighbourhood(graph, selected) : null), [graph, selected]);

  const view = useMemo(() => {
    if (focus) {
      const a = focus.angle;
      const pts = [focus.pos, { x: focus.pos.x + Math.cos(a) * 230, y: focus.pos.y + Math.sin(a) * 230 },
        { x: focus.pos.x + Math.cos(a + 0.9) * 200, y: focus.pos.y + Math.sin(a + 0.9) * 200 },
        { x: focus.pos.x + Math.cos(a - 0.9) * 200, y: focus.pos.y + Math.sin(a - 0.9) * 200 }];
      return camera(boxAround(pts, 80), size, inset, 1.25);
    }
    const R = orbitRadius(k, k) + 50;
    return camera({ x0: -R, y0: -R, w: 2 * R, h: 2 * R }, size, inset);
  }, [selected, Boolean(focus), k, size, inset]);

  const cx = useMotionValue(view.x), cy = useMotionValue(view.y), ck = useMotionValue(view.scale);
  const transform = useTransform([cx, cy, ck], ([x, y, s]) => `translate(${x},${y}) scale(${s})`);
  useMotionValueEvent(transform, "change", (v) => stage.current?.setAttribute("transform", v));
  useEffect(() => {
    const spring = { type: "spring", stiffness: 60, damping: 17 };
    const runs = [animate(cx, view.x, spring), animate(cy, view.y, spring), animate(ck, view.scale, spring)];
    return () => runs.forEach((r) => r.stop());
  }, [view]);

  const stateOf = (key) => {
    if (key === selected) return "selected";
    if (selected) return "dim";
    if (key === hovered) return "hover";
    return "normal";
  };
  const back = items.filter((i) => i.reopenedLater).length;

  return (
    <div ref={box} className="absolute inset-0 overflow-hidden" onPointerEnter={() => setPointerIn(true)} onPointerLeave={() => setPointerIn(false)}>
      <svg width={size.w} height={size.h} role="img"
        aria-label="This week's closed issues drawn as orbits around the team. The closer an issue's orbit, the more likely it is to be reopened.">
        <g ref={stage} transform={transform.get()}>
          {items.map((item) => (
            <circle key={item.key} r={orbitRadius(item.rank, k)} fill="none" stroke="var(--color-ink)"
              strokeOpacity={selected ? (item.key === selected ? 0.5 : 0.05) : item.key === hovered ? 0.55 : 0.14}
              strokeWidth={item.key === hovered || item.key === selected ? 1.6 : 1} strokeDasharray={checked.has(item.key) ? "2 6" : undefined}
              style={{ transition: "stroke-opacity 300ms ease, r 500ms ease" }} />
          ))}
          <Core done={items.filter((i) => checked.has(i.key)).length} total={k} reveal={reveal} back={back} />
          {focus && hood && <Neighbourhood at={focus.pos} angle={focus.angle} hood={hood} />}
          {placed.map(({ item, pos, angle }) => (
            <Comet key={item.key} item={item} pos={pos} angle={angle} state={stateOf(item.key)} checked={checked.has(item.key)}
              reveal={reveal} onSelect={onSelect} onHover={onHover} />
          ))}
        </g>
      </svg>
    </div>
  );
}
