import "./utils/domPolyfill";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import 'katex/dist/katex.min.css';
import "./index.css";
import App from "./App";
import { MultiplayerProvider } from "./contexts/MultiplayerContext";
import { IconContext } from "@phosphor-icons/react";
import "./i18n/config";

// Mark Electron macOS environment for titlebar & safe area adjustments
if (typeof window !== 'undefined' && window.electron?.isMac) {
  document.documentElement.classList.add('electron-mac');
}

// Prevent default drag and drop behavior globally (Electron security practice)
window.addEventListener('dragover', (e) => e.preventDefault(), false);
window.addEventListener('drop', (e) => e.preventDefault(), false);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <IconContext.Provider
      value={{
        weight: "duotone",
        size: 20,
        mirrored: false,
      }}
    >
      <MultiplayerProvider>
        <App />
      </MultiplayerProvider>
    </IconContext.Provider>
  </StrictMode>
);
