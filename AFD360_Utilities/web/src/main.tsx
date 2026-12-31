import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/archivo/wdth.css"; // same family plus the width axis, for display names
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/dm-sans"; // the Memory tab's Messenger look
import "./themes";
import { App } from "./App";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
