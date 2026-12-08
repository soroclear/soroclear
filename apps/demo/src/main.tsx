import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@soroclear/react/styles.css";
import { App } from "./App.js";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Missing #root element");
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
