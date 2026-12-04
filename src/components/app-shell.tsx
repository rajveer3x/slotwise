"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { Brand } from "./brand";
import { Button } from "./ui/button";
import { LogoutButton } from "@/features/auth/components/logout-button";
import { LocaleProvider, useLocale } from "@/features/i18n/locale-context";
import { ArrowUpRight, BarChart3, Bell, Building2, CalendarDays, CalendarOff, CalendarPlus, ChevronRight, DoorOpen, GraduationCap, History, FlaskConical, Languages, LayoutDashboard, Menu, Search, Settings2, ShieldAlert, ShieldCheck, Sparkles, Timer, Upload, Users, Vote, Waypoints } from "lucide-react";

function AppShellInner({ name, role, department, children }: { name: string; role: string; department: string; children: ReactNode }) {
  const path = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const menu = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const { locale, toggleLocale, t } = useLocale();

  const links = [
    { href: "/dashboard", label: t("nav.dashboard"), icon: LayoutDashboard },
    { href: "/timetable", label: t("nav.timetable"), icon: CalendarDays },
    { href: "/dashboard/rooms", label: t("nav.roomFinder"), icon: DoorOpen },
    { href: "/dashboard/students", label: role === "STUDENT" ? t("nav.myProfile") : t("nav.studentLookup"), icon: Search },
    ...(role !== "STUDENT" ? [{ href: "/dashboard/sections", label: t("nav.sectionAnalytics"), icon: Users }] : []),
    ...(["ADMIN", "COORDINATOR", "HOD"].includes(role) ? [{ href: "/dashboard/admin/overrides", label: t("nav.examOverrides"), icon: ShieldAlert }] : []),
    ...(["ADMIN", "COORDINATOR"].includes(role) ? [{ href: "/dashboard/admin/timetable-import", label: t("nav.publishTimetable"), icon: Upload }] : []),
    { href: "/buildings", label: t("nav.buildings"), icon: Building2 },
    ...(["FACULTY", "HOD", "STUDENT"].includes(role) ? [{ href: "/calendar-feeds", label: t("nav.calendarFeeds"), icon: CalendarPlus }] : []),
    { href: "/notifications", label: t("nav.notifications"), icon: Bell },
    ...(["ADMIN", "COORDINATOR", "STUDENT"].includes(role) ? [{ href: "/makeup-polls", label: t("nav.makeupPolls"), icon: Vote }] : []),
    ...(["FACULTY", "HOD", "COORDINATOR", "ADMIN"].includes(role) ? [{ href: "/leave", label: t("nav.leaveImpact"), icon: CalendarOff }, { href: "/dashboard/makeup", label: t("nav.makeupScheduler"), icon: CalendarPlus }] : []),
    ...(role !== "STUDENT" ? [{ href: "/cover-requests", label: t("nav.coverRequests"), icon: ShieldCheck }] : []),
    ...(["ADMIN", "COORDINATOR"].includes(role) ? [{ href: "/resolutions", label: t("nav.resolutions"), icon: Waypoints }, { href: "/simulation", label: t("nav.simulation"), icon: FlaskConical }, { href: "/admin", label: t("nav.masterData"), icon: Settings2 }] : []),
    ...(["FACULTY", "HOD", "COORDINATOR"].includes(role) ? [{ href: "/delivery", label: t("nav.delivery"), icon: CalendarDays }] : []),
    ...(["ADMIN", "COORDINATOR", "HOD"].includes(role) ? [{ href: "/classes-owed", label: t("nav.classesOwed"), icon: GraduationCap }] : []),
    ...(role !== "STUDENT" ? [{ href: "/workload", label: t("nav.workload"), icon: Timer }] : []),
    ...(["ADMIN", "COORDINATOR", "HOD"].includes(role) ? [{ href: "/reports", label: t("nav.reports"), icon: BarChart3 }, { href: "/audit", label: t("nav.audit"), icon: History }] : []),
    ...(role === "ADMIN" ? [{ href: "/admin/accounts", label: t("nav.accountAccess"), icon: ShieldCheck }] : []),
  ];

  const matchesLink = (href: string) => (href === "/dashboard" ? path === "/dashboard" : path === href || path.startsWith(`${href}/`));
  const title = links.find(link => matchesLink(link.href))?.label ?? "Workspace";
  const roleLabel = role === "HOD" ? "Head of department" : role.charAt(0) + role.slice(1).toLowerCase();
  const nav = <nav aria-label="Main navigation" className="sidebar-nav">{links.map(({ icon: Icon, ...link }) => <Link key={link.href} href={link.href} prefetch={["/notifications", "/audit", "/makeup-polls", "/calendar-feeds", "/simulation"].includes(link.href) ? false : undefined} aria-current={matchesLink(link.href) ? "page" : undefined} className={`sidebar-link ${matchesLink(link.href) ? "is-active" : ""}`} onClick={() => dialog.current?.close()}><Icon size={19} strokeWidth={1.7} aria-hidden="true" /><span>{link.label}</span>{matchesLink(link.href) && <span className="nav-active-dot" aria-hidden="true"><ChevronRight size={13} /></span>}</Link>)}</nav>;
  const campus = <div className="campus-card"><span className="campus-icon"><GraduationCap size={23} aria-hidden="true" /></span><p>Lovely Professional<br /><strong>University</strong></p><span className="campus-tag">LPU</span></div>;
  return <div className="app-shell">
    <aside className="app-sidebar"><Brand />{campus}<p className="nav-section-label">{t("nav.workspace")}</p>{nav}<div className="sidebar-bottom"><div className="semester-note"><Sparkles size={20} aria-hidden="true" /><h2>{t("sidebar.headline")}</h2><p>{t("sidebar.sub")}</p><Link href="/timetable">{t("sidebar.cta")} <ArrowUpRight size={16} aria-hidden="true" /></Link></div><p className="sidebar-footnote">SlotWise · Academic workspace</p></div></aside>
    <div className="app-workspace min-w-0">
      <header className="app-topbar">
        <button ref={menu} className="button button-secondary lg:hidden" aria-haspopup="dialog" aria-expanded={open} onClick={() => { dialog.current?.showModal(); setOpen(true); }}><Menu size={18} aria-hidden="true" />Menu</button>
        <div className="topbar-breadcrumb"><span>Workspace</span><ChevronRight size={14} aria-hidden="true" /><strong>{title}</strong></div>
        <button type="button" onClick={toggleLocale} className="button button-secondary" aria-label="Switch language between English and Hindi" title="Toggle EN / हिन्दी">
          <Languages size={16} aria-hidden="true" />
          <span>{locale === "en" ? "EN / हिं" : "हिं / EN"}</span>
        </button>
        <div className="topbar-account"><span className="user-avatar" aria-hidden="true">{name.split(" ").filter(Boolean).slice(0, 2).map(part => part[0]).join("")}</span><div className="topbar-user"><span>{name}</span><small>{roleLabel} · {department}</small></div></div>
        <LogoutButton />
      </header>
      {children}
    </div>
    <dialog ref={dialog} className="app-drawer" onClose={() => { setOpen(false); menu.current?.focus(); }} onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }} aria-labelledby="menu-title">
      <div className="mb-6 flex items-center justify-between gap-4"><h2 id="menu-title" className="font-semibold">Navigation</h2><Button variant="secondary" onClick={() => dialog.current?.close()}>Close menu</Button></div>{campus}<p className="my-5 break-words text-sm">{department} · {roleLabel}</p>{nav}
    </dialog>
  </div>;
}

export function AppShell(props: { name: string; role: string; department: string; children: ReactNode }) {
  return <LocaleProvider><AppShellInner {...props} /></LocaleProvider>;
}
