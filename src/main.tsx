import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { App } from "./App";
import { AccountProvider } from "./state/account";
import { AppProvider } from "./state/app";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppProvider>
      <AccountProvider>
        <App />
      </AccountProvider>
    </AppProvider>
  </StrictMode>,
);
