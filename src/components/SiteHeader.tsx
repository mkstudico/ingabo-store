import { CurrencyBadge } from "./CurrencyBadge";

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="home-wrap header-inner">
        <a className="brand" href="/" aria-label="Ingabo Store — home">
          <span className="brand-mark" aria-hidden="true">
            I
          </span>
          <span className="brand-text">
            <span className="brand-name">Ingabo Store</span>
            <span className="brand-sub">Rwanda market prices</span>
          </span>
        </a>
        <nav className="header-nav" aria-label="Primary">
          <a href="/#prices">Prices</a>
          <a href="/#categories">Categories</a>
          <a href="/#about">Sources</a>
          <CurrencyBadge />
        </nav>
      </div>
    </header>
  );
}
