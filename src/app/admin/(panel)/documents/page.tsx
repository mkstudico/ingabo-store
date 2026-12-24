import type { Metadata } from "next";
import { listDocuments } from "@/services/admin-service";
import { requireAdminPage } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Source documents" };

type SP = Promise<Record<string, string | string[] | undefined>>;

const DOC_SOURCES = [
  { code: "", label: "All document sources" },
  { code: "rura", label: "RURA (fuel tariffs)" },
  { code: "nisr", label: "NISR (CPI / inflation)" },
];

export default async function AdminDocumentsPage({ searchParams }: { searchParams: SP }) {
  await requireAdminPage();
  const sp = await searchParams;
  const sourceCode = typeof sp.source === "string" ? sp.source : undefined;

  let docs;
  try {
    docs = await listDocuments(sourceCode || undefined);
  } catch (e) {
    console.error("Admin page load failed:", e);
    return (
      <div className="banner banner-error" role="alert">
        <span>Could not load documents. The data store could not be reached; check server logs and try again.</span>
      </div>
    );
  }

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Source documents</h1>
          <p>
            Official PDFs monitored from RURA and NISR. Each document is stored with its content hash, extracted text
            summary and candidate values. Candidates extracted from documents always require human approval before
            they can be published.
          </p>
        </div>
        <form method="get" action="/admin/documents" className="row">
          <select name="source" className="select" defaultValue={sourceCode ?? ""}>
            {DOC_SOURCES.map((s) => (
              <option key={s.code} value={s.code}>
                {s.label}
              </option>
            ))}
          </select>
          <button type="submit" className="btn btn-ghost btn-sm">
            Filter
          </button>
        </form>
      </div>

      <div className="card">
        <div style={{ overflowX: "auto" }}>
          <table className="data admin-table">
            <thead>
              <tr>
                <th>Document</th>
                <th>Source</th>
                <th>Date</th>
                <th className="num">Candidates</th>
                <th>Review</th>
                <th>Discovered</th>
                <th>Archive</th>
              </tr>
            </thead>
            <tbody>
              {docs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="muted">
                    No documents recorded yet. RURA and NISR collection runs store new PDFs here.
                  </td>
                </tr>
              ) : (
                docs.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <div className="cell-main" style={{ maxWidth: 360 }}>{d.document_title ?? "Untitled document"}</div>
                      <a href={d.document_url} target="_blank" rel="noopener noreferrer nofollow" className="tiny">
                        {d.document_url.slice(0, 80)} ↗
                      </a>
                      {d.extraction_error ? <div className="cell-sub" style={{ color: "var(--danger)" }}>Extraction: {d.extraction_error}</div> : null}
                    </td>
                    <td>
                      <span className="badge">{d.source_code}</span>
                    </td>
                    <td className="num">{d.document_date ?? "—"}</td>
                    <td className="num">{d.candidate_count ?? "—"}</td>
                    <td>
                      <span className={`badge status-${d.review_status === "pending" ? "pending" : d.review_status === "approved" ? "approved" : "paused"}`}>{d.review_status}</span>
                    </td>
                    <td className="num tiny nowrap">{formatDateTime(d.discovered_at)}</td>
                    <td className="mono tiny">{d.storage_path ? "stored" : "remote only"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
