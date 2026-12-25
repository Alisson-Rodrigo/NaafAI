import type { ReactNode } from "react";
import type { TabId } from "../../App";
import TabBar from "./TabBar";
import Brand from "./Brand";
import { version } from "../../../../package.json";
import PoweredByBadge from "./PoweredByBadge";

interface Props {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  notice?: ReactNode;
  children: ReactNode;
}

export default function AppShell({ activeTab, onTabChange, notice, children }: Props) {
  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden" style={{ background: "var(--bg-void)" }}>
      {/* Top navigation bar */}
      <header
        className="flex h-14 shrink-0 items-center justify-between px-6"
        style={{ borderBottom: "1px solid var(--border-subtle)" }}
      >
        <Brand />

        <TabBar activeTab={activeTab} onTabChange={onTabChange} />

        {/* Version */}
        <span className="text-xs" style={{ color: "var(--text-muted)" }}>
          v{version}
        </span>
      </header>

      {/* Page content */}
      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl px-6 py-10">
          {notice}
          {children}
        </div>
      </main>

      <footer className="shell-credit"><PoweredByBadge /></footer>
    </div>
  );
}
