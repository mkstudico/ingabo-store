import type { Metadata } from "next";
import { listAdminProducts, listAdminSources } from "@/services/admin-service";
import { requireAdminPage, can } from "@/lib/auth";
import { Flash } from "@/components/admin/Flash";
import { addAliasAction, deleteAliasAction, toggleProductAction } from "@/app/admin/actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Products & aliases" };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function AdminCataloguePage({ searchParams }: { searchParams: SP }) {
  const ctx = await requireAdminPage();
  const sp = await searchParams;
  const notice = typeof sp.notice === "string" ? sp.notice : undefined;
  const error = typeof sp.error === "string" ? sp.error : undefined;
  const canWrite = can(ctx.user.role, "catalogue:write");

  let products;
  let sources;
  try {
    [products, sources] = await Promise.all([listAdminProducts(), listAdminSources()]);
  } catch (e) {
    console.error("Admin page load failed:", e);
    return (
      <div className="banner banner-error" role="alert">
        <span>Could not load catalogue. The data store could not be reached; check server logs and try again.</span>
      </div>
    );
  }

  const unmappedHint = "Unmapped provider product names are quarantined or held pending rather than guessed.";

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Products &amp; aliases</h1>
          <p>
            The product catalogue and source-specific product aliases used during ingestion. {unmappedHint} Alias
            changes only affect future collection runs; existing observations keep their product mapping.
          </p>
        </div>
      </div>

      <Flash searchParams={{ notice, error }} />

      {canWrite ? (
        <div className="card">
          <div className="card-head">
            <h2>Add or update a source product alias</h2>
          </div>
          <div className="card-body">
            <form action={addAliasAction} className="stack">
              <input type="hidden" name="returnTo" value="/admin/catalogue" />
              <div className="grid-3">
                <div className="field">
                  <label htmlFor="a-source">Source</label>
                  <select id="a-source" name="sourceCode" className="select" required defaultValue="">
                    <option value="" disabled>
                      Choose source…
                    </option>
                    {sources.map((s) => (
                      <option key={s.code} value={s.code}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="a-product">Catalogue product</label>
                  <select id="a-product" name="productSlug" className="select" required defaultValue="">
                    <option value="" disabled>
                      Choose product…
                    </option>
                    {products.map((p) => (
                      <option key={p.slug} value={p.slug}>
                        {p.name} ({p.default_unit})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="a-variety">Variety (optional)</label>
                  <input id="a-variety" name="variety" className="input" placeholder="e.g. red, dry" />
                </div>
              </div>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="a-name">Provider product name</label>
                  <input id="a-name" name="sourceProductName" className="input" required placeholder="e.g. Beans (Kholera)" />
                </div>
                <div className="field">
                  <label htmlFor="a-id">Provider product ID (optional, improves matching)</label>
                  <input id="a-id" name="sourceProductId" className="input" placeholder="e.g. hapi:12345" />
                </div>
              </div>
              <div>
                <button type="submit" className="btn btn-primary btn-sm">
                  Save alias
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      <div className="card">
        <div className="card-head">
          <h2>Catalogue ({products.length} products)</h2>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table className="data admin-table">
            <thead>
              <tr>
                <th>Product</th>
                <th>Slug</th>
                <th>Category</th>
                <th>Default unit</th>
                <th>Aliases</th>
                <th>Active</th>
                {canWrite ? <th></th> : null}
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id}>
                  <td>
                    <div className="cell-main">{p.name}</div>
                    {p.description ? <div className="cell-sub" style={{ maxWidth: 320 }}>{p.description}</div> : null}
                  </td>
                  <td className="mono tiny">{p.slug}</td>
                  <td>{p.category}</td>
                  <td>{p.default_unit}</td>
                  <td>
                    <div className="stack" style={{ gap: 5 }}>
                      {p.aliases.length === 0 ? (
                        <span className="tiny faint">none</span>
                      ) : (
                        p.aliases.map((a) => (
                          <div className="row" key={a.id} style={{ gap: 5 }}>
                            <span className="badge">{a.source_code}</span>
                            <span className="tiny">{a.source_product_name}</span>
                            {a.source_product_id ? <span className="mono tiny faint">{a.source_product_id}</span> : null}
                            {canWrite ? (
                              <form action={deleteAliasAction} className="inline-form">
                                <input type="hidden" name="id" value={a.id} />
                                <input type="hidden" name="returnTo" value="/admin/catalogue" />
                                <button type="submit" className="btn btn-ghost btn-xs" aria-label="Remove alias">
                                  ×
                                </button>
                              </form>
                            ) : null}
                          </div>
                        ))
                      )}
                    </div>
                  </td>
                  <td>
                    <span className={`badge ${p.active ? "status-approved" : "status-paused"}`}>{p.active ? "Active" : "Inactive"}</span>
                  </td>
                  {canWrite ? (
                    <td>
                      <form action={toggleProductAction} className="inline-form">
                        <input type="hidden" name="slug" value={p.slug} />
                        <input type="hidden" name="active" value={p.active ? "false" : "true"} />
                        <input type="hidden" name="returnTo" value="/admin/catalogue" />
                        <button type="submit" className="btn btn-ghost btn-xs">
                          {p.active ? "Deactivate" : "Activate"}
                        </button>
                      </form>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
