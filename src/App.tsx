import { lazy, Suspense, useEffect } from "react";
import { Route, Routes, useLocation } from "react-router-dom";
import { Landing } from "./pages/Landing";
import { Spinner } from "./components/ui";

const Demo = lazy(() => import("./pages/Demo"));
const Docs = lazy(() => import("./pages/Docs"));
const Track = lazy(() => import("./pages/Track"));
const SignIn = lazy(() => import("./pages/SignIn"));
const Join = lazy(() => import("./pages/Join"));
const AppShell = lazy(() => import("./app/AppShell"));
const NotFound = lazy(() => import("./pages/NotFound"));

function ScrollTop() {
  const { pathname } = useLocation();
  // Block body: newer browsers return a Promise from scrollTo, which React would call as cleanup.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export function App() {
  return (
    <>
      <ScrollTop />
      <Suspense fallback={<div className="grid min-h-[60vh] place-items-center"><Spinner /></div>}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/demo" element={<Demo />} />
          <Route path="/docs" element={<Docs />} />
          <Route path="/track/:code" element={<Track />} />
          <Route path="/signin" element={<SignIn />} />
          <Route path="/join" element={<Join />} />
          <Route path="/app/*" element={<AppShell />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </>
  );
}
