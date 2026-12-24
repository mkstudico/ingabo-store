export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="home-wrap header-inner">
        <a className="brand" href="#top" aria-label="Ingabo Store — back to top">
          <span className="brand-mark" aria-hidden="true">
            I
          </span>
          <span className="brand-text">
            <span className="brand-name">Ingabo Store</span>
            <span className="brand-sub">Rwanda market prices</span>
          </span>
        </a>
        <nav className="header-nav" aria-label="On this page">
          <a href="#prices">Prices</a>
          <a href="#categories">Categories</a>
          <a href="#about">Sources</a>
        </nav>
      </div>
    </header>
  );
}
