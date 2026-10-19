import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router-dom";
import { RequireProfile } from "./components/RequireProfile";
import { Home } from "./pages/Home";
import { Placeholder } from "./pages/Placeholder";
import { PersonaEdit } from "./pages/PersonaEdit";
import { Profile } from "./pages/Profile";
import { RoomCreate } from "./pages/RoomCreate";
import { RoomGate } from "./pages/RoomGate";
import { ReplayList } from "./pages/ReplayList";
import { ReplayView } from "./pages/ReplayView";
import { RoomList } from "./pages/RoomList";

// 게임 화면 미리보기: 개발 서버에서만 (배포 빌드에는 들어가지 않는다)
const GamePreview = import.meta.env.DEV ? lazy(() => import("./pages/dev/GamePreview").then((m) => ({ default: m.GamePreview }))) : null;

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/profile" element={<Profile />} />
      <Route path="/profile/edit" element={<PersonaEdit mode="profile" />} />
      <Route path="/persona/new" element={<PersonaEdit mode="persona" />} />
      <Route path="/persona/:id" element={<PersonaEdit mode="persona" />} />
      <Route path="/create" element={<RequireProfile><RoomCreate /></RequireProfile>} />
      <Route path="/rooms" element={<RequireProfile><RoomList /></RequireProfile>} />
      <Route path="/r/:code" element={<RequireProfile><RoomGate /></RequireProfile>} />
      <Route path="/replays" element={<ReplayList />} />
      <Route path="/replays/:id" element={<ReplayView />} />
      {GamePreview && (
        <Route path="/dev/game" element={<Suspense fallback={null}><GamePreview /></Suspense>} />
      )}
      <Route path="/terms" element={<Placeholder title="이용약관" />} />
      <Route path="/privacy" element={<Placeholder title="개인정보처리방침" />} />
      <Route path="*" element={<Placeholder title="페이지를 찾을 수 없어요" missing />} />
    </Routes>
  );
}

export const App = AppRoutes;
