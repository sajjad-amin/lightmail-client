import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { applyDisplayPrefs, loadDisplayPrefs } from "./lib/displayPrefs";
import { applyTheme, loadTheme } from "./lib/preferences";

applyTheme(loadTheme());
applyDisplayPrefs(loadDisplayPrefs());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
