import Link from "next/link";

export function Pagination({
  page,
  totalPages,
  total,
  basePath,
  params,
}: {
  page: number;
  totalPages: number;
  total: number;
  basePath: string;
  params: Record<string, string | undefined>;
}) {
  if (totalPages <= 1) {
    return (
      <div className="pagination">
        <span>
          {total.toLocaleString("en-GB")} result{total === 1 ? "" : "s"}
        </span>
      </div>
    );
  }
  const href = (p: number) => {
    const search = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v && k !== "page") search.set(k, v);
    }
    if (p > 1) search.set("page", String(p));
    const qs = search.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };
  return (
    <div className="pagination">
      <span>
        Page {page} of {totalPages} · {total.toLocaleString("en-GB")} result{total === 1 ? "" : "s"}
      </span>
      <div className="pagination-links">
        {page > 1 ? (
          <Link className="btn btn-ghost btn-sm" href={href(page - 1)}>
            ← Previous
          </Link>
        ) : null}
        {page < totalPages ? (
          <Link className="btn btn-ghost btn-sm" href={href(page + 1)}>
            Next →
          </Link>
        ) : null}
      </div>
    </div>
  );
}
