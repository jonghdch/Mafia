import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./App";
import { InviteToasts } from "./components/InviteToasts";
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
          {/* 코드 초대 알림: 사이트 어디서나 (사용자 2026-10-28) */}
          <InviteToasts />
        </BrowserRouter>
      </RoomProvider>
    </ProfileProvider>
  </StrictMode>,
);
