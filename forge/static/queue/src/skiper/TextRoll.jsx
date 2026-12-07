import { motion } from "motion/react";

const STAGGER = 0.025;

function Row({ text, from, to }) {
  return text.split("").map((l, i) => (
    <motion.span
      key={i}
      className="inline-block whitespace-pre"
      variants={{ initial: { y: from }, hovered: { y: to } }}
      transition={{ ease: "easeInOut", delay: STAGGER * i }}
    >
      {l}
    </motion.span>
  ));
}

export default function TextRollButton({ children, className = "", ...props }) {
  return (
    <motion.button type="button" initial="initial" whileHover="hovered" whileFocus="hovered" className={className} {...props}>
      <span className="relative block overflow-hidden">
        <span className="block">
          <Row text={children} from={0} to="-100%" />
        </span>
        <span className="absolute inset-0 block" aria-hidden="true">
          <Row text={children} from="100%" to={0} />
        </span>
      </span>
    </motion.button>
  );
}
