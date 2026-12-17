import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "./styles.css";
import { ToastProvider, Loading } from "./components/ui";
import { Layout } from "./components/Layout";
import { Login, Bootstrap, Signup, Recover, ResetPassword } from "./pages/Auth";
import { Home } from "./pages/Home";
import { MenuEditor } from "./pages/MenuEditor";
import { Design } from "./pages/Design";
import { Preview } from "./pages/Preview";
import { DomainPage } from "./pages/Domain";
import { QrPage } from "./pages/Qr";
import { Backup } from "./pages/Backup";
import { Plan } from "./pages/Plan";
import { Account } from "./pages/Account";

const Admin = lazy(() => import("./pages/Admin").then((m) => ({ default: m.Admin })));

const qc = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } } });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/panel/ingresar" element={<Login />} />
            <Route path="/panel/crear" element={<Bootstrap />} />
            <Route path="/panel/registro" element={<Signup />} />
            <Route path="/panel/recuperar" element={<Recover />} />
            <Route path="/panel/restablecer" element={<ResetPassword />} />
            <Route path="/admin" element={<Suspense fallback={<Loading />}><Admin /></Suspense>} />
            <Route path="/panel" element={<Layout />}>
              <Route index element={<Home />} />
              <Route path="carta" element={<MenuEditor />} />
              <Route path="diseno" element={<Design />} />
              <Route path="publicar" element={<Preview />} />
              <Route path="dominio" element={<DomainPage />} />
              <Route path="qr" element={<QrPage />} />
              <Route path="respaldo" element={<Backup />} />
              <Route path="plan" element={<Plan />} />
              <Route path="cuenta" element={<Account />} />
            </Route>
            <Route path="*" element={<Navigate to="/panel" replace />} />
          </Routes>
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
);
