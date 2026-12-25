"use client";

import { usePathname } from "next/navigation";
import { AdScripts, NativeBanner } from "./Adsterra";
import { SiteFooter } from "./SiteFooter";
import { SiteHeader } from "./SiteHeader";

/**
 * Public header/footer wrap only public pages. Admin routes keep their own
 * panel chrome and must never render public navigation.
 */
export function SiteChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "/";
  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");

  if (isAdmin) {
    return <main id="main">{children}</main>;
  }

  return (
    <div id="top">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <SiteHeader />
      <main id="main">{children}</main>
      <NativeBanner />
      <SiteFooter />
      <AdScripts />
    </div>
  );
}
