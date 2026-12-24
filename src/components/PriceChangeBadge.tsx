import type { PriceChange } from "@/lib/change";

/**
 * Renders an exact computed change between two observations in the same
 * series. Displays a neutral dash when no comparable prior value exists.
 */
export function PriceChangeBadge({
  change,
  previousDate,
  compact = false,
}: {
  change: PriceChange | null;
  previousDate?: string | null;
  compact?: boolean;
}) {
  if (!change) {
    return (
      <span
        className="change-badge change-na"
        title={previousDate ? `Prior observation ${previousDate}` : "No comparable prior observation"}
      >
        —
      </span>
    );
  }
  const symbol = change.direction === "up" ? "▲" : change.direction === "down" ? "▼" : "•";
  const percentLabel = Number.isFinite(Number(change.percentRounded))
    ? `${Math.abs(Number(change.percentRounded)).toFixed(1)}%`
    : "";
  const label =
    change.direction === "up"
      ? `Increased ${percentLabel || "from zero"}`
      : change.direction === "down"
        ? `Decreased ${percentLabel || "to zero"}`
        : "No change";
  return (
    <span
      className={`change-badge change-${change.direction}`}
      title={`${label}${previousDate ? ` since ${previousDate}` : " since the prior observation"}; absolute change ${change.absolute}`}
    >
      <span aria-hidden="true">{symbol}</span>{" "}
      {percentLabel || (compact ? "changed" : "changed from zero")}
    </span>
  );
}
