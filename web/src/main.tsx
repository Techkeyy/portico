import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./style.css";

if (!matchMedia("(prefers-reduced-motion: reduce)").matches && "IntersectionObserver" in window)
  document.documentElement.classList.add("anim");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
