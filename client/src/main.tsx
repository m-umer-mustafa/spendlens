import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { MotionConfig } from "motion/react";
import "./index.css";
import { AppProvider, useApp } from "./lib/store";
import { Shell, Toaster } from "./components/ui";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Expenses from "./pages/Expenses";
import Scan from "./pages/Scan";
import Ask from "./pages/Ask";
import { installAiKeyFetch } from "./lib/aiKey";

installAiKeyFetch();

function Private({ children }: { children: ReactNode }) {
  const { user, ready } = useApp();
  if (!ready) return null;
  if (!user) return <Navigate to="/login" replace />;
  return <Shell>{children}</Shell>;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <AppProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/" element={<Private><Dashboard /></Private>} />
            <Route path="/expenses" element={<Private><Expenses /></Private>} />
            <Route path="/scan" element={<Private><Scan /></Private>} />
            <Route path="/ask" element={<Private><Ask /></Private>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
        <Toaster />
      </AppProvider>
    </MotionConfig>
  </StrictMode>,
);
