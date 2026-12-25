import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false, follow: true },
};

export default function NotFound() {
  return (
    <section className="home" aria-labelledby="not-found-title">
      <div className="home-wrap">
        <div className="explorer-empty" style={{ marginTop: 48 }}>
          <p className="home-kicker">Ingabo Store</p>
          <h1 id="not-found-title" className="explorer-empty-title">
            That page isn’t part of the price board.
          </h1>
          <p className="explorer-empty-text">
            Ingabo Store is a single public page of approved Rwanda market prices. Head back to the board to search
            products, filter by category and switch currency.
          </p>
          <div className="explorer-empty-actions">
            <a className="btn-line" href="/">
              View market prices
            </a>
            <a className="btn-line btn-line-quiet" href="/#about">
              Sources &amp; method
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
