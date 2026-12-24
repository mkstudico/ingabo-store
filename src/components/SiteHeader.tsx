"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/prices", label: "Market prices" },
  { href: "/commodities", label: "Commodities" },
  { href: "/food", label: "Food" },
  { href: "/fuel", label: "Fuel" },
  { href: "/benchmarks", label: "Benchmarks" },
  { href: "/analytics", label: "Analytics" },
  { href: "/about", label: "About & sources" },
];

export function SiteHeader() {
  const pathname = usePathname() ?? "/";
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  return (
    <header className="site-header">
      <div className="container site-header-inner">
        <Link href="/" className="brand" aria-label="Ingabo Store home">
          <span className="brand-mark" aria-hidden="true">
            I
          </span>
          <span className="brand-text">
            <span className="brand-name">Ingabo Store</span>
            <span className="brand-sub">Rwanda price intelligence</span>
          </span>
        </Link>
        <nav className="site-nav" aria-label="Primary">
          {LINKS.map((link) => (
            <Link key={link.href} href={link.href} aria-current={isActive(link.href) ? "page" : undefined}>
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="site-header-cta">
          <Link href="/sources" className="btn btn-ghost btn-sm">
            API
          </Link>
          <Link href="/admin" className="btn btn-ghost btn-sm" rel="nofollow">
            Admin
          </Link>
        </div>
      </div>
    </header>
  );
}
