import type { FreshnessResult } from "@/lib/freshness";

export function FreshnessBadge({
  freshness,
  showDot = true,
}: {
  freshness: Pick<FreshnessResult, "status" | "label" | "reason">;
  showDot?: boolean;
}) {
  return (
    <span className={`badge fresh-${freshness.status}`} title={freshness.reason}>
      {showDot ? <span className="badge-dot" aria-hidden="true" /> : null}
      {freshness.label}
    </span>
  );
}

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return <span className={`badge status-${status}`}>{label ?? status.replace(/_/g, " ")}</span>;
}
