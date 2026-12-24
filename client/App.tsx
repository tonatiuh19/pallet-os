import "./global.css";
import "@/i18n";

import { Toaster } from "@/components/ui/toaster";
import { createRoot } from "react-dom/client";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { MotionConfig } from "framer-motion";
import { Provider } from "react-redux";
import { BrowserRouter, Navigate, Routes, Route } from "react-router-dom";
import { store } from "@/store";
import AppShell from "@/components/pallet-os/AppShell";
import DemoLaunch from "@/components/pallet-os/DemoLaunch";
import RequireAuth from "@/components/pallet-os/RequireAuth";
import Index from "./pages/Index";
import Landing from "./pages/Landing";
import Inventory from "./pages/Inventory";
import Orders from "./pages/Orders";
import Customers from "./pages/Customers";
import Leads from "./pages/Leads";
import Invoices from "./pages/Invoices";
import Shipments from "./pages/Shipments";
import Subcontractors from "./pages/Subcontractors";
import Conversations from "./pages/Conversations";
import Contacts from "./pages/Contacts";
import Templates from "./pages/Templates";
import Settings from "./pages/Settings";
import Profile from "./pages/Profile";
import Shop from "./pages/Shop";
import Login from "./pages/auth/Login";
import NotFound from "./pages/NotFound";

const App = () => (
  <Provider store={store}>
    <MotionConfig reducedMotion="user">
    <TooltipProvider>
      <DemoLaunch />
      <Toaster />
      <Sonner position="top-right" />
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/shop" element={<Shop />} />
          <Route path="/shop/:slug" element={<Shop />} />
          <Route element={<RequireAuth />}>
            <Route element={<AppShell />}>
              <Route path="/dashboard" element={<Index />} />
              <Route path="/inventory" element={<Inventory />} />
              <Route path="/orders" element={<Orders />} />
              <Route path="/customers" element={<Customers />} />
              <Route path="/leads" element={<Leads />} />
              <Route path="/invoices" element={<Invoices />} />
              <Route path="/shipments" element={<Shipments />} />
              <Route path="/subcontractors" element={<Subcontractors />} />
              <Route path="/inbox" element={<Navigate to="/conversations" replace />} />
              <Route path="/conversations" element={<Conversations />} />
              <Route path="/contacts" element={<Contacts />} />
              <Route path="/templates" element={<Templates />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/profile" element={<Profile />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Route>
        </Routes>
      </BrowserRouter>
    </TooltipProvider>
    </MotionConfig>
  </Provider>
);

createRoot(document.getElementById("root")!).render(<App />);
