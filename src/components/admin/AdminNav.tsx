"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

type NavItem = { href: string; label: string; count?: number; permission?: boolean; exact?: boolean };

export function AdminNav({
  items,
}: {
  items: Array<{ group: string; links: NavItem[] }>;
}) {
  const pathname = usePathname() ?? "/admin";
  const isActive = (item: NavItem) => {
    if (item.exact) return pathname === item.href;
    return pathname === item.href || pathname.startsWith(`${item.href}/`);
  };
  return (
    <nav className="admin-nav" aria-label="Admin sections">
      {items.map((group) => (
        <div key={group.group} style={{ display: "contents" }}>
          <div className="admin-nav-group">{group.group}</div>
          {group.links.map((item) => (
            <Link key={item.href} href={item.href} aria-current={isActive(item) ? "page" : undefined}>
              <span>{item.label}</span>
              {item.count !== undefined && item.count > 0 ? <span className="admin-count">{item.count}</span> : null}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}
