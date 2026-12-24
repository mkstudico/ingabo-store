export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="home-wrap footer-inner">
        <p className="footer-brand">© {new Date().getFullYear()} Ingabo Store. Observed prices, dated and sourced.</p>
        <a className="footer-top" href="#top">
          Back to top ↑
        </a>
      </div>
    </footer>
  );
}
