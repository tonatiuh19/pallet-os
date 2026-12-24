import { Fragment, useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  BookUser,
  Boxes,
  FileText,
  Handshake,
  LayoutDashboard,
  LogOut,
  MessagesSquare,
  MoreHorizontal,
  Receipt,
  Search,
  Settings,
  ShoppingBag,
  Sparkles,
  Truck,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import LanguageToggle from "@/components/pallet-os/LanguageToggle";
import { cn } from "@/lib/utils";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { logout } from "@/store/slices/authSlice";
import { fetchUnread } from "@/store/slices/conversationsSlice";

interface NavItem {
  labelKey: string;
  to: string;
  icon: LucideIcon;
  section: string;
}

export const NAV_ITEMS: NavItem[] = [
  { labelKey: "nav.dashboard", to: "/dashboard", icon: LayoutDashboard, section: "nav.sectionFloor" },
  { labelKey: "nav.inventory", to: "/inventory", icon: Boxes, section: "nav.sectionFloor" },
  { labelKey: "nav.shipments", to: "/shipments", icon: Truck, section: "nav.sectionFloor" },
  { labelKey: "nav.orders", to: "/orders", icon: ShoppingBag, section: "nav.sectionSales" },
  { labelKey: "nav.customers", to: "/customers", icon: Users, section: "nav.sectionSales" },
  { labelKey: "nav.leads", to: "/leads", icon: Sparkles, section: "nav.sectionSales" },
  { labelKey: "nav.conversations", to: "/conversations", icon: MessagesSquare, section: "nav.sectionSales" },
  { labelKey: "nav.templates", to: "/templates", icon: FileText, section: "nav.sectionSales" },
  { labelKey: "nav.invoices", to: "/invoices", icon: Receipt, section: "nav.sectionMoney" },
  { labelKey: "nav.contacts", to: "/contacts", icon: BookUser, section: "nav.sectionPeople" },
  { labelKey: "nav.subcontractors", to: "/subcontractors", icon: Handshake, section: "nav.sectionPeople" },
  { labelKey: "nav.settings", to: "/settings", icon: Settings, section: "nav.sectionSetup" },
];

const TAB_PATHS = ["/dashboard", "/inventory", "/orders", "/conversations"];

function NavList({ onNavigate, sheet = false, unread = 0 }: { onNavigate?: () => void; sheet?: boolean; unread?: number }) {
  const { t } = useTranslation();
  return (
    <nav aria-label={t("nav.primary")} className={sheet ? "grid grid-cols-1 gap-1 min-[360px]:grid-cols-2" : "flex flex-col gap-1"}>
      {NAV_ITEMS.map((item, index) => {
        const heading = item.section !== NAV_ITEMS[index - 1]?.section;
        return (
          <Fragment key={item.to}>
            {heading ? (
              <p className={cn("mt-3 flex min-w-0 items-center gap-2 px-1 text-[10px] font-extrabold uppercase tracking-[0.16em] text-amber/80", sheet && "col-span-1 min-[360px]:col-span-2")}>
                <span className="truncate">{t(item.section)}</span>
                <span className="h-px min-w-4 flex-1 bg-gradient-to-r from-amber/40 to-transparent" aria-hidden />
              </p>
            ) : null}
            <NavLink
              to={item.to}
              onClick={onNavigate}
              className={({ isActive }) =>
                cn(
                  "flex min-w-0 items-center gap-2 rounded-xl border border-transparent px-3 py-2.5 text-sm font-medium text-jasmine/80 hover:border-amber/35 hover:bg-white/10 hover:text-jasmine",
                  isActive && "border-amber/35 bg-white/10 text-amber",
                )
              }
            >
              <item.icon className="h-4 w-4 shrink-0" aria-hidden />
              {item.to === "/conversations" && unread > 0 ? <span className="rounded-full bg-amber px-1.5 text-[10px] font-semibold text-tea-900">{unread}</span> : null}
              <span className="truncate">{t(item.labelKey)}</span>
            </NavLink>
          </Fragment>
        );
      })}
    </nav>
  );
}

function AccountLink({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useTranslation();
  const user = useAppSelector((state) => state.auth.user);
  const name = user ? `${user.firstName} ${user.lastName}` : t("common.appName");
  const initials = user ? `${user.firstName?.[0] || ""}${user.lastName?.[0] || ""}`.toUpperCase() : "";
  return (
    <NavLink to="/profile" onClick={onNavigate} className="flex min-w-0 items-center gap-2 rounded-xl px-1 py-1 hover:bg-white/10">
      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/10 text-xs font-semibold">
        {user?.avatarUrl ? <img src={user.avatarUrl} alt="" className="h-full w-full object-cover" /> : initials}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium text-jasmine">{name}</span>
        <span className="block truncate text-[11px] text-jasmine/60">{user?.email}</span>
        {user?.role ? <span className="block truncate text-[11px] text-amber/80">{t(`role.${user.role}`)}</span> : null}
      </span>
    </NavLink>
  );
}

export default function AppShell() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const tabs = NAV_ITEMS.filter((item) => TAB_PATHS.includes(item.to));
  const unread = useAppSelector((state) => state.desk.unread);

  useEffect(() => {
    void dispatch(fetchUnread());
  }, [dispatch]);

  useEffect(() => {
    document.documentElement.classList.remove("dark");
    window.localStorage.setItem("pallet-os-theme", "light");
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const drawerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const opener = document.activeElement as HTMLElement | null;
    const drawer = drawerRef.current;
    const focusables = () =>
      Array.from(drawer?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])') ?? []);
    focusables()[0]?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || !drawer) return;
      const items = focusables();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || !drawer.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !drawer.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", trap);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", trap);
      if (opener && document.contains(opener)) opener.focus();
    };
  }, [menuOpen]);

  const signOut = () => {
    setMenuOpen(false);
    void dispatch(logout()).then(() => navigate("/login"));
  };

  return (
    <div className="min-h-screen min-w-0 bg-background text-foreground">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 min-w-0 flex-col bg-tea-900 px-4 py-6 text-jasmine min-[900px]:flex">
        <div className="px-2 font-display text-2xl">{t("common.appName")}</div>
        <button type="button" onClick={() => setPaletteOpen(true)} className="mt-6 flex items-center justify-between rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-left text-sm text-jasmine/70">
          <span className="truncate">{t("common.search")}</span>
          <kbd className="rounded-md border border-white/20 px-1.5 py-0.5 text-[11px]">⌘K</kbd>
        </button>
        <div className="mt-2 min-h-0 flex-1 overflow-y-auto">
          <NavList unread={unread} />
        </div>
        <div className="mt-4 flex flex-col gap-2 border-t border-white/10 pt-4">
          <AccountLink />
          <div className="flex items-center justify-between px-1">
            <LanguageToggle className="text-jasmine/80" />
            <button type="button" aria-label={t("common.signOut")} className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/10" onClick={signOut}>
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-border bg-tea-900 px-4 py-3 text-jasmine min-[900px]:hidden">
        <span className="font-display text-xl">{t("common.appName")}</span>
        <div className="flex items-center gap-1">
          <LanguageToggle className="text-jasmine" />
          <button type="button" aria-label={t("common.search")} onClick={() => setPaletteOpen(true)} className="inline-flex h-9 w-9 items-center justify-center rounded-full">
            <Search className="h-4 w-4" />
          </button>
        </div>
      </header>

      {menuOpen ? (
        <button type="button" className="fixed inset-0 z-40 bg-tea-900/55 backdrop-blur-[2px] min-[900px]:hidden" aria-label={t("common.closeNav")} onClick={() => setMenuOpen(false)} />
      ) : null}
      {menuOpen ? (
        <div
          ref={drawerRef}
          role="dialog"
          aria-modal="true"
          aria-label={t("nav.menu")}
          className="fixed inset-x-0 bottom-0 z-50 flex max-h-[min(86dvh,44rem)] w-full min-w-0 flex-col overflow-hidden rounded-t-[22px] bg-tea-900 text-jasmine shadow-[0_-18px_50px_rgb(0_0_0/0.35)] animate-in slide-in-from-bottom duration-300 min-[900px]:hidden"
        >
          <div className="grid shrink-0 grid-cols-[2.2rem_minmax(0,1fr)_2.2rem] items-center px-4 pb-2 pt-2">
            <span className="col-span-3 mb-1 h-1.5 w-10 justify-self-center rounded-full bg-white/30" aria-hidden />
            <span />
            <strong className="truncate text-center text-sm font-semibold">{t("nav.menu")}</strong>
            <button type="button" className="grid h-9 w-9 place-items-center justify-self-end rounded-full bg-white/10" aria-label={t("common.closeNav")} onClick={() => setMenuOpen(false)}>
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-2">
            <NavList sheet unread={unread} onNavigate={() => setMenuOpen(false)} />
          </div>
          <div className="shrink-0 border-t border-white/10 px-4 pb-[calc(0.85rem+env(safe-area-inset-bottom))] pt-3">
            <div className="rounded-2xl border border-white/10 bg-white/5 p-1">
              <AccountLink onNavigate={() => setMenuOpen(false)} />
            </div>
            <button type="button" className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold text-jasmine/85 hover:bg-white/10" onClick={signOut}>
              <LogOut className="h-4 w-4" aria-hidden />
              {t("common.signOut")}
            </button>
          </div>
        </div>
      ) : null}

      <CommandDialog open={paletteOpen} onOpenChange={setPaletteOpen}>
        <CommandInput placeholder={t("common.search")} />
        <CommandList>
          <CommandEmpty>{t("common.none")}</CommandEmpty>
          {Array.from(new Set(NAV_ITEMS.map((item) => item.section))).map((section) => (
            <CommandGroup key={section} heading={t(section)}>
              {NAV_ITEMS.filter((item) => item.section === section).map((item) => (
                <CommandItem key={item.to} value={t(item.labelKey)} onSelect={() => { setPaletteOpen(false); navigate(item.to); }}>
                  <item.icon className="mr-2 h-4 w-4" aria-hidden />
                  {t(item.labelKey)}
                </CommandItem>
              ))}
            </CommandGroup>
          ))}
        </CommandList>
      </CommandDialog>

      <main className="min-w-0 pb-20 min-[900px]:pb-10 min-[900px]:pl-64">
        <div className="mx-auto w-full min-w-0 max-w-7xl px-4 py-6 sm:px-6 min-[900px]:px-10 min-[900px]:py-10">
          <Outlet />
        </div>
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-white/10 bg-tea-900 pb-[env(safe-area-inset-bottom)] text-jasmine min-[900px]:hidden" aria-label={t("nav.quick")}>
        {tabs.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={() => setMenuOpen(false)}
            className="flex min-w-0 flex-col items-center gap-0.5 px-0.5 py-1.5 text-[10px] font-semibold"
          >
            {({ isActive }) => (
              <>
                <span className={cn("relative grid h-7 w-10 place-items-center rounded-full", isActive && !menuOpen ? "bg-amber text-tea-900" : "text-jasmine/70")}>
                  <item.icon className="h-5 w-5" aria-hidden />
                  {item.to === "/conversations" && unread > 0 ? <span className="absolute -right-1 -top-1 rounded-full bg-amber px-1 text-[9px] font-semibold text-tea-900">{unread}</span> : null}
                </span>
                <span className={cn("w-full truncate text-center", isActive && !menuOpen ? "text-amber" : "text-jasmine/70")}>{t(item.labelKey)}</span>
              </>
            )}
          </NavLink>
        ))}
        <button
          type="button"
          className={cn("flex min-w-0 flex-col items-center gap-0.5 px-0.5 py-1.5 text-[10px] font-semibold", menuOpen ? "text-amber" : "text-jasmine/70")}
          aria-label={t("common.openNav")}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <span className={cn("grid h-7 w-10 place-items-center rounded-full", menuOpen && "bg-amber text-tea-900")}>
            <MoreHorizontal className="h-5 w-5" aria-hidden />
          </span>
          <span className="w-full truncate text-center">{t("nav.more")}</span>
        </button>
      </nav>
    </div>
  );
}
