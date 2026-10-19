import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./App";
import { ProfileProvider } from "./lib/ProfileContext";
import { RoomProvider } from "./lib/RoomContext";
import "./styles/tokens.css";
import "./styles/global.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ProfileProvider>
      <RoomProvider>
        <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <App />
        </BrowserRouter>
      </RoomProvider>
    </ProfileProvider>
  </StrictMode>,
);
