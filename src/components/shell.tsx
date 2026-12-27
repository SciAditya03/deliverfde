"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, BarChart3, FlaskConical, LayoutDashboard, ListChecks, LogOut, SlidersHorizontal } from "lucide-react";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api, Logo } from "./ui";

const NAV = [["/console", "Overview", LayoutDashboard], ["/console/cases", "NDR cases", ListChecks], ["/console/activity", "Activity", Activity], ["/console/analytics", "Analytics", BarChart3], ["/console/brands", "Brand rules", SlidersHorizontal], ["/console/quality", "Agent quality", FlaskConical]] as const;
interface User { email: string; name: string; role: string }
const UserContext = createContext<User | null>(null);
export const useUser = () => useContext(UserContext)!;

export function ConsoleShell({ user, children }: { user: User; children: ReactNode }) {
  const path = usePathname();
  const [sync, setSync] = useState<string>("Connecting to the TMS…");
  // An open console also drives the background work, so the pilot stays live even between scheduler runs.
  useEffect(() => {
    let stop = false;
    const run = async () => {
      if (document.hidden) return;
      try {
        const r = await api("/api/cron/tick", { method: "POST" });
        if (!stop) setSync(r.skipped ? "Syncing with the TMS" : r.sync.backlogDone ? "TMS feed up to date" : "Importing the NDR backlog…");
      } catch { if (!stop) setSync("TMS not reachable, retrying"); }
    };
    void run();
    const t = setInterval(run, 22_000);
    return () => { stop = true; clearInterval(t); };
  }, []);
  return (
    <UserContext.Provider value={user}>
      <div className="min-h-dvh lg:grid lg:grid-cols-[212px_1fr]">
        <aside className="flex flex-col border-b border-line bg-white lg:sticky lg:top-0 lg:h-dvh lg:border-b-0 lg:border-r">
          <div className="px-4 py-4"><Link href="/"><Logo /></Link></div>
          <nav className="flex gap-0.5 overflow-x-auto px-2 pb-2 lg:flex-col">
            {NAV.map(([href, label, Icon]) => {
              const on = href === "/console" ? path === href : path.startsWith(href);
              return <Link key={href} href={href} aria-current={on ? "page" : undefined} className={`flex items-center gap-2.5 whitespace-nowrap rounded-md px-2.5 py-2 text-sm font-medium ${on ? "bg-brand-tint text-brand" : "text-soft hover:bg-paper hover:text-ink"}`}><Icon size={16} />{label}</Link>;
            })}
          </nav>
          <div className="mt-auto hidden space-y-2 border-t border-line p-4 text-xs text-soft lg:block">
            <p aria-live="polite">{sync}</p>
            <div className="flex items-center justify-between gap-2"><span className="truncate" title={user.email}>{user.name}</span>
              <button className="inline-flex items-center gap-1 font-medium hover:text-ink" onClick={async () => { await api("/api/auth/logout", { method: "POST" }); location.href = "/"; }}><LogOut size={13} />Sign out</button></div>
          </div>
        </aside>
        <main className="min-w-0 p-4 lg:p-6">{children}</main>
      </div>
    </UserContext.Provider>
  );
}
