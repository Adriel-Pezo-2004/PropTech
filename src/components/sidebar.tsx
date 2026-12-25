"use client";

import { Building2, LayoutDashboard, ShieldCheck, Upload } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/import", label: "Import", icon: Upload },
  { href: "/audit", label: "Audit", icon: ShieldCheck },
] as const;

export function Sidebar() {
  const pathname = usePathname();
  return (
    <header className="border-b border-line bg-surface md:w-56 md:shrink-0 md:border-r md:border-b-0">
      <div className="flex items-center gap-4 px-4 py-3 md:sticky md:top-0 md:flex-col md:items-stretch md:gap-6 md:py-6">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight md:px-2">
          <Building2 className="size-5 text-accent" aria-hidden />
          <span className="hidden sm:inline">PropTech Analytics</span>
          <span className="sr-only sm:hidden">PropTech Analytics</span>
        </Link>
        <nav aria-label="Main" className="ml-auto flex gap-1 md:ml-0 md:flex-col">
          {LINKS.map(({ href, label, icon: Icon }) => {
            const isActive = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                aria-current={isActive ? "page" : undefined}
                className={`flex items-center gap-2 rounded-md px-3 py-2 text-sm transition-colors ${
                  isActive ? "bg-accent-soft font-medium text-ink" : "text-muted hover:bg-plane hover:text-ink"
                }`}
              >
                <Icon className="size-4" aria-hidden />
                {label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
