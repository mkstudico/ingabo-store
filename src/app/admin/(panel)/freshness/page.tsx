import type { Metadata } from "next";
import { listAdminSources } from "@/services/admin-service";
import { requireAdminPage, can } from "@/lib/auth";
import { computeFreshness, type FreshnessMode, type ObservationKind } from "@/lib/freshness";
import { getHealth } from "@/services/public-service";
import { FreshnessBadge } from "@/components/FreshnessBadge";
import { Flash } from "@/components/admin/Flash";
import { freshnessAction } from "@/app/admin/actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Freshness policies" };

type SP = Promise<Record<string, string | string[] | undefined>>;

const MODES: FreshnessMode[] = ["daily", "monthly", "tariff", "historical", "contextual"];

export default async function AdminFreshnessPage({ searchParams }: { searchParams: SP }) {
  const ctx = await requireAdminPage();
  const sp = await searchParams;
  const notice = typeof sp.notice === "string" ? sp.notice : undefined;
  const error = typeof sp.error === "string" ? sp.error : undefined;
  const canManage = can(ctx.user.role, "sources:manage");

  let sources;
  let health;
  try {
    [sources, health] = await Promise.all([listAdminSources(), getHealth()]);
  } catch (e) {
    console.error("Admin page load failed:", e);
    return (
      <div className="banner banner-error" role="alert">
        <span>Could not load freshness policies. The data store could not be reached; check server logs and try again.</span>
      </div>
    );
  }

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Freshness policies</h1>
          <p>
            Freshness is computed from each source&apos;s policy and shown separately from correctness. Daily mode
            marks a source fresh within its max-age window, aging within twice that window, and stale after that.
            Historical/contextual modes never mark old reference series stale.
          </p>
        </div>
      </div>

      <Flash searchParams={{ notice, error }} />

      <div className="card">
        <div className="card-head">
          <h2>Current freshness by source</h2>
          <span className="tiny muted">Computed live from approved observations</span>
        </div>
        <div className="card-body">
          <div className="freshness-grid">
            {health.freshness.map((item) => (
              <div className="freshness-tile" key={`${item.sourceCode}-${item.kind}`}>
                <div className="ft-top">
                  <span className="ft-source">{item.sourceName}</span>
                  <FreshnessBadge
                    freshness={{
                      status: item.status as never,
                      label: item.status.charAt(0).toUpperCase() + item.status.slice(1),
                      reason: `Latest observation: ${item.latestObservationDate ?? "none"}`,
                    }}
                  />
                </div>
                <span className="ft-kind">{item.kindLabel} · {item.mode}</span>
                <span className="ft-meta">
                  Latest: {item.latestObservationDate ?? "—"} · {item.observationCount} approved
                  {item.maxAgeDays ? ` · policy ${item.maxAgeDays}d` : ""}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {sources
        .filter((s) => s.policies.length > 0)
        .map((s) => (
          <div className="card" key={s.id}>
            <div className="card-head">
              <h2 style={{ fontSize: "1rem" }}>{s.name}</h2>
              <span className="mono tiny faint">{s.code}</span>
            </div>
            <div className="card-body">
              {s.policies.map((p) => {
                const preview = computeFreshness(
                  { kind: p.kind as ObservationKind, mode: p.mode as FreshnessMode, maxAgeDays: p.max_age_days },
                  { kind: p.kind as ObservationKind, observationDate: s.last_observation_date },
                );
                return (
                  <div className="policy-row" key={p.id}>
                    <div>
                      <div className="strong">{p.kind_label}</div>
                      <div className="tiny faint mono">{p.kind}</div>
                    </div>
                    {canManage ? (
                      <form action={freshnessAction} id={`fp-${p.id}`} style={{ display: "contents" }}>
                        <input type="hidden" name="id" value={p.id} />
                        <input type="hidden" name="returnTo" value="/admin/freshness" />
                        <div className="field">
                          <label htmlFor={`mode-${p.id}`}>Mode</label>
                          <select id={`mode-${p.id}`} name="mode" className="select" defaultValue={p.mode}>
                            {MODES.map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="field">
                          <label htmlFor={`max-${p.id}`}>Max age (days)</label>
                          <input
                            id={`max-${p.id}`}
                            name="maxAgeDays"
                            className="input"
                            inputMode="numeric"
                            placeholder="—"
                            defaultValue={p.max_age_days ?? ""}
                          />
                        </div>
                        <div className="field">
                          <label htmlFor={`notes-${p.id}`}>Notes</label>
                          <input id={`notes-${p.id}`} name="notes" className="input" defaultValue={p.notes ?? ""} />
                        </div>
                        <div className="row" style={{ gap: 8 }}>
                          <FreshnessBadge freshness={preview} />
                          <button type="submit" className="btn btn-soft btn-sm">
                            Save
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <div>
                          <span className="meta-label">Mode</span>
                          {p.mode}
                        </div>
                        <div>
                          <span className="meta-label">Max age</span>
                          {p.max_age_days ? `${p.max_age_days} days` : "—"}
                        </div>
                        <div>
                          <span className="meta-label">Notes</span>
                          {p.notes ?? "—"}
                        </div>
                        <FreshnessBadge freshness={preview} />
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
    </>
  );
}
