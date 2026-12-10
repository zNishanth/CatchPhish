import * as React from "react";
import { HashRouter, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { BackendProvider } from "./context/BackendContext";
import { LanguageProvider } from "./context/LanguageContext";
import { LiveFeedPage } from "./pages/LiveFeedPage";
import { ModelHubPage } from "./pages/ModelHubPage";
import { SettingsPage } from "./pages/SettingsPage";
import { WorkbenchPage } from "./pages/WorkbenchPage";

export default function App() {
  const [dark, setDark] = React.useState<boolean>(() => {
    const saved = localStorage.getItem("cp_theme");
    if (saved === "dark" || saved === "light") return saved === "dark";
    return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
  });

  const toggleTheme = () => {
    setDark((prev) => {
      const next = !prev;
      localStorage.setItem("cp_theme", next ? "dark" : "light");
      return next;
    });
  };

  return (
    <LanguageProvider>
      <BackendProvider>
        <HashRouter>
          <Layout dark={dark} onToggleTheme={toggleTheme}>
            <Routes>
              <Route path="/" element={<WorkbenchPage dark={dark} />} />
              <Route path="/check" element={<WorkbenchPage dark={dark} />} />
              <Route path="/feed" element={<LiveFeedPage />} />
              <Route path="/models" element={<ModelHubPage />} />
              <Route path="/settings" element={<SettingsPage />} />
            </Routes>
          </Layout>
        </HashRouter>
      </BackendProvider>
    </LanguageProvider>
  );
}
