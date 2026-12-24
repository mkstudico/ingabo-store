import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container">
        <div className="site-footer-grid">
          <div>
            <div className="brand" style={{ marginBottom: 12 }}>
              <span className="brand-mark" aria-hidden="true">
                I
              </span>
              <span className="brand-text">
                <span className="brand-name">Ingabo Store</span>
                <span className="brand-sub">Rwanda price intelligence</span>
              </span>
            </div>
            <p style={{ maxWidth: "42ch", color: "#b9c4c0" }}>
              Observed market prices, official tariffs, statistical series and international benchmarks for Rwanda.
              Every figure keeps its source, unit and original observation date. Only approved records are published.
            </p>
          </div>
          <div>
            <h4>Prices</h4>
            <ul>
              <li><Link href="/prices">Market prices</Link></li>
              <li><Link href="/commodities">Agricultural commodities</Link></li>
              <li><Link href="/food">Food prices</Link></li>
              <li><Link href="/fuel">Fuel tariffs</Link></li>
              <li><Link href="/benchmarks">International benchmarks</Link></li>
            </ul>
          </div>
          <div>
            <h4>Method</h4>
            <ul>
              <li><Link href="/analytics">Analytics &amp; methodology</Link></li>
              <li><Link href="/about">About &amp; data sources</Link></li>
              <li><Link href="/sources">Provider status</Link></li>
              <li><Link href="/sources#api">Public API reference</Link></li>
            </ul>
          </div>
          <div id="api">
            <h4>Public API · v1</h4>
            <ul>
              <li><code>GET /api/v1/prices</code></li>
              <li><code>GET /api/v1/fuel</code></li>
              <li><code>GET /api/v1/benchmarks</code></li>
              <li><code>GET /api/v1/health</code></li>
            </ul>
          </div>
        </div>
        <div className="footer-note">
          <span>© {new Date().getFullYear()} Ingabo Store. Data is attributed to its original sources.</span>
          <span>Amounts are decimal strings in their original currency and unit; nothing is converted or estimated.</span>
        </div>
      </div>
    </footer>
  );
}
