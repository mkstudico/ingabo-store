import type { Metadata } from "next";
import { listAdminMarkets } from "@/services/admin-service";
import { requireAdminPage, can } from "@/lib/auth";
import { Flash } from "@/components/admin/Flash";
import { addMarketAction, toggleMarketAction } from "@/app/admin/actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Markets" };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function AdminMarketsPage({ searchParams }: { searchParams: SP }) {
  const ctx = await requireAdminPage();
  const sp = await searchParams;
  const notice = typeof sp.notice === "string" ? sp.notice : undefined;
  const error = typeof sp.error === "string" ? sp.error : undefined;
  const canWrite = can(ctx.user.role, "catalogue:write");

  let markets;
  try {
    markets = await listAdminMarkets();
  } catch (e) {
    console.error("Admin page load failed:", e);
    return (
      <div className="banner banner-error" role="alert">
        <span>Could not load markets. The data store could not be reached; check server logs and try again.</span>
      </div>
    );
  }

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Markets</h1>
          <p>
            Approved Rwandan markets used to map provider market names. Observations whose market is unknown are
            flagged and held for review; deactivated markets are hidden from public filters and rejected during
            ingestion.
          </p>
        </div>
      </div>

      <Flash searchParams={{ notice, error }} />

      {canWrite ? (
        <div className="card">
          <div className="card-head">
            <h2>Add or update a market</h2>
          </div>
          <div className="card-body">
            <form action={addMarketAction} className="stack">
              <input type="hidden" name="returnTo" value="/admin/markets" />
              <div className="grid-4">
                <div className="field">
                  <label htmlFor="m-name">Market name</label>
                  <input id="m-name" name="name" className="input" required placeholder="e.g. Nyabugogo" />
                </div>
                <div className="field">
                  <label htmlFor="m-slug">Slug</label>
                  <input id="m-slug" name="slug" className="input" required placeholder="e.g. nyabugogo" pattern="[a-z0-9-]+" />
                </div>
                <div className="field">
                  <label htmlFor="m-district">District</label>
                  <input id="m-district" name="district" className="input" placeholder="e.g. Nyarugenge" />
                </div>
                <div className="field">
                  <label htmlFor="m-province">Province</label>
                  <input id="m-province" name="province" className="input" placeholder="e.g. Kigali City" />
                </div>
              </div>
              <div>
                <button type="submit" className="btn btn-primary btn-sm">
                  Save market
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      <div className="card">
        <div className="card-head">
          <h2>Markets ({markets.length})</h2>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table className="data admin-table">
            <thead>
              <tr>
                <th>Market</th>
                <th>Slug</th>
                <th>District</th>
                <th>Province</th>
                <th className="num">Observations</th>
                <th>Status</th>
                {canWrite ? <th></th> : null}
              </tr>
            </thead>
            <tbody>
              {markets.map((m) => (
                <tr key={m.id}>
                  <td className="cell-main">{m.name}</td>
                  <td className="mono tiny">{m.slug}</td>
                  <td>{m.district ?? "—"}</td>
                  <td>{m.province ?? "—"}</td>
                  <td className="num">{m.observation_count}</td>
                  <td>
                    <span className={`badge ${m.active ? "status-approved" : "status-paused"}`}>{m.active ? "Active" : "Inactive"}</span>
                  </td>
                  {canWrite ? (
                    <td>
                      <form action={toggleMarketAction} className="inline-form">
                        <input type="hidden" name="slug" value={m.slug} />
                        <input type="hidden" name="active" value={m.active ? "false" : "true"} />
                        <input type="hidden" name="returnTo" value="/admin/markets" />
                        <button type="submit" className="btn btn-ghost btn-xs">
                          {m.active ? "Deactivate" : "Activate"}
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
