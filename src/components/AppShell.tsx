import type { ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { Icon, type IconName } from "./Icon";

const links = [
  ["/", "总览", "overview"],
  ["/changes", "变更雷达", "radar"],
  ["/standards", "标准库", "library"],
  ["/reports", "审核稿", "file"],
  ["/about", "方法与说明", "info"],
] as const satisfies ReadonlyArray<readonly [string, string, IconName]>;

export function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const pageLabel =
    links.find(([to]) => to !== "/" && pathname.startsWith(to))?.[1] ?? "总览";
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        跳到正文
      </a>
      <header className="site-header">
        <Link className="brand" to="/">
          <span className="brand-mark" aria-hidden="true">
            <span />
          </span>
          <span className="brand-copy">
            <span className="brand-title">SeatScope</span>
            <span className="brand-subtitle">M1 座椅法规雷达 · 锁老师</span>
          </span>
        </Link>
        <span className="nav-caption">工作空间</span>
        <nav className="site-nav" aria-label="主导航">
          {links.map(([to, label, icon]) => (
            <NavLink key={to} to={to} end={to === "/"}>
              <Icon name={icon} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-scope">
          <span className="scope-mark">M1</span>
          <div>
            <strong>乘用车座椅</strong>
            <small>座椅 · 固定点 · 头枕</small>
          </div>
        </div>
        <aside className="site-header-aside" aria-label="监控状态">
          <Icon name="clock" size={16} />
          <span>
            监测计划<small>每周三 06:30 自动抓取</small>
          </span>
        </aside>
        <div className="sidebar-owner">
          <span className="owner-mark" aria-hidden="true">
            锁
          </span>
          <span>
            锁老师<small>SeatScope 法规工作空间</small>
          </span>
        </div>
      </header>
      <main id="main-content" tabIndex={-1}>
        <div className="workspace-toolbar">
          <span>
            工作空间 <span aria-hidden="true">/</span>{" "}
            <strong>{pageLabel}</strong>
          </span>
          <span className="workspace-context">
            <span className="context-dot" /> M1 座椅法规监测
          </span>
        </div>
        {children}
      </main>
      <footer className="site-footer">
        <span>SeatScope · M1 座椅法规雷达 · 锁老师</span>
        <span>AI 辅助分析，须经人工复核</span>
      </footer>
    </div>
  );
}
