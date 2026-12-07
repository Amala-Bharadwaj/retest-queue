import { createRoot } from "react-dom/client";
import { MotionConfig } from "motion/react";
import "@fontsource/alfa-slab-one/400.css";
import "@fontsource/courier-prime/400.css";
import "@fontsource/courier-prime/700.css";
import "@fontsource-variable/instrument-sans/index.css";
import "./app.css";
import App from "./App.jsx";

createRoot(document.getElementById("root")).render(
  <MotionConfig reducedMotion="user">
    <App />
  </MotionConfig>,
);
