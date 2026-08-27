import { Navigate, Route, Routes } from "react-router-dom";

import { AppShell } from "./components/layout/AppShell";
import { DashboardPage } from "./pages/DashboardPage";
import { DlqPage } from "./pages/DlqPage";
import { JobsPage } from "./pages/JobsPage";
import { SubmitPage } from "./pages/SubmitPage";

export function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<DashboardPage />} />
        <Route path="queue" element={<JobsPage />} />
        <Route path="submit" element={<SubmitPage />} />
        <Route path="dlq" element={<DlqPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
