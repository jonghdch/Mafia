import { lazy, Suspense } from "react";
import { Route, Routes, useLocation } from "react-router-dom";
import { RoomExitGuard } from "./components/RoomExitGuard";
import { LoadingScreen } from "./components/LoadingScreen";
import { lazyPage } from "./lib/lazyPage";
import { Home } from "./pages/Home";
import { LegalPage } from "./pages/LegalPage";
import { Placeholder } from "./pages/Placeholder";

const loading = <LoadingScreen />;

// 홈·안내 페이지만 바로 싣고 나머지는 처음 열 때 불러온다. 기다리는 동안 LOADING_01 (사용자 2026-10-23 "로딩 화면도 만들어줘")
const FindAccount = lazyPage(() => import("./pages/FindAccount").then((m) => m.FindAccount), loading);
const Login = lazyPage(() => import("./pages/Login").then((m) => m.Login), loading);
const PersonaEdit = lazyPage(() => import("./pages/PersonaEdit").then((m) => m.PersonaEdit), loading);
const Profile = lazyPage(() => import("./pages/Profile").then((m) => m.Profile), loading);
const MysteryCreate = lazyPage(() => import("./pages/MysteryCreate").then((m) => m.MysteryCreate), loading);
const MysteryStories = lazyPage(() => import("./pages/MysteryStories").then((m) => m.MysteryStories), loading);
const RoomCreate = lazyPage(() => import("./pages/RoomCreate").then((m) => m.RoomCreate), loading);
const RoomCreateKind = lazyPage(() => import("./pages/RoomCreateKind").then((m) => m.RoomCreateKind), loading);
const RoomGate = lazyPage(() => import("./pages/RoomGate").then((m) => m.RoomGate), loading);
const ReplayList = lazyPage(() => import("./pages/ReplayList").then((m) => m.ReplayList), loading);
const ReplayView = lazyPage(() => import("./pages/ReplayView").then((m) => m.ReplayView), loading);
const ResetPassword = lazyPage(() => import("./pages/ResetPassword").then((m) => m.ResetPassword), loading);
const SignUp = lazyPage(() => import("./pages/SignUp").then((m) => m.SignUp), loading);
const RoomList = lazyPage(() => import("./pages/RoomList").then((m) => m.RoomList), loading);

const PAGES = [FindAccount, Login, PersonaEdit, Profile, MysteryCreate, MysteryStories, RoomCreate, RoomCreateKind, RoomGate, ReplayList, ReplayView, ResetPassword, SignUp, RoomList];
/** 모든 페이지를 미리 불러온다 (테스트 준비용) */
export const preloadPages = () => Promise.all(PAGES.map((p) => p.preload()));

// 게임 화면 미리보기: 개발 서버에서만 (배포 빌드에는 들어가지 않는다)
const GamePreview = import.meta.env.DEV ? lazy(() => import("./pages/dev/GamePreview").then((m) => ({ default: m.GamePreview }))) : null;

// 첫 화면을 뺀 모든 페이지 뒤에 깔리는 하프톤 점 질감. 세로 그림을 가로로 눕히고 흰 바탕을 투명하게 빼 저장 (사용자 2026-10-29 "첫 화면 외에 모든 페이지의 배경에 투명도 20%", "가로로 눕혀서", "흰 바탕을 없애줄 수 있어?")
function PageBackdrop() {
  const { pathname } = useLocation();
  return pathname === "/" ? null : <div className="page-backdrop" aria-hidden="true" />;
}

export function AppRoutes() {
  return (
    <>
      <PageBackdrop />
      <RoomExitGuard />
      {/* 페이지별 Suspense 는 lazyPage 안에 있다. 여기는 그 밖(개발용 미리보기 등)의 lazy 를 받는다 */}
      <Suspense fallback={loading}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/profile/edit" element={<PersonaEdit mode="profile" />} />
          <Route path="/persona/new" element={<PersonaEdit mode="persona" />} />
          <Route path="/persona/:id" element={<PersonaEdit mode="persona" />} />
          {/* 로그인은 아이디·비밀번호만. 다른 로그인 수단은 없다 (사용자 2026-10-23) */}
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<SignUp />} />
          <Route path="/find" element={<FindAccount />} />
          <Route path="/reset" element={<ResetPassword />} />
          {/* 게스트도 바로 들어간다 (사용자 2026-10-23). 방 만들기는 단계로: 모드 카드 → 마피아 설정 / 머더 미스터리 이야기 → 설정 (사용자 2026-10-20) */}
          <Route path="/create" element={<RoomCreateKind />} />
          <Route path="/create/mafia" element={<RoomCreate />} />
          <Route path="/create/mystery" element={<MysteryStories />} />
          <Route path="/create/mystery/:id" element={<MysteryCreate />} />
          <Route path="/rooms" element={<RoomList />} />
          <Route path="/r/:code" element={<RoomGate />} />
          <Route path="/replays" element={<ReplayList />} />
          <Route path="/replays/:id" element={<ReplayView />} />
          {GamePreview && (
            <Route path="/dev/game" element={<GamePreview />} />
          )}
          <Route path="/terms" element={<LegalPage doc="terms" />} />
          <Route path="/privacy" element={<LegalPage doc="privacy" />} />
          <Route path="*" element={<Placeholder title="페이지를 찾을 수 없어요" missing />} />
        </Routes>
      </Suspense>
    </>
  );
}

export const App = AppRoutes;
