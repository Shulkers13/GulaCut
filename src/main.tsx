import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { useStore } from "./store";
import * as actions from "./actions";
import { engine } from "./engine/engine";

// Optional debugging hook (open the page with ?debug) — used by the automated tests.
if (location.search.includes("debug")) {
  (window as unknown as Record<string, unknown>).__cf = { useStore, actions, engine };
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
