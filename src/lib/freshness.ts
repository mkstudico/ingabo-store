/**
 * Freshness is always computed separately from correctness.
 * A value can be perfectly valid and still be stale; a historical FAO series
 * never becomes "stale" simply because it is old.
 */

export type FreshnessMode = "daily" | "monthly" | "tariff" | "historical" | "contextual";

export type FreshnessStatus =
  | "fresh"
  | "aging"
  | "stale"
  | "current"
  | "scheduled"
  | "expired"
  | "historical"
  | "unknown";

export type ObservationKind =
  | "market_observation"
  | "official_tariff"
  | "international_benchmark"
  | "statistical_series";

export type FreshnessPolicy = {
  kind: ObservationKind;
  mode: FreshnessMode;
  maxAgeDays: number | null;
};

export type FreshnessInput = {
  kind: ObservationKind;
  observationDate?: string | Date | null;
  publishedAt?: string | Date | null;
  effectiveFrom?: string | Date | null;
  effectiveTo?: string | Date | null;
  retrievedAt?: string | Date | null;
};

export type FreshnessResult = {
  status: FreshnessStatus;
  label: string;
  ageDays: number | null;
  mode: FreshnessMode;
  reason: string;
};

export const DEFAULT_POLICIES: Record<ObservationKind, FreshnessPolicy> = {
  market_observation: { kind: "market_observation", mode: "daily", maxAgeDays: 3 },
  official_tariff: { kind: "official_tariff", mode: "tariff", maxAgeDays: null },
  international_benchmark: { kind: "international_benchmark", mode: "monthly", maxAgeDays: null },
  statistical_series: { kind: "statistical_series", mode: "historical", maxAgeDays: null },
};

export const FRESHNESS_LABELS: Record<FreshnessStatus, string> = {
  fresh: "Fresh",
  aging: "Aging",
  stale: "Stale",
  current: "In effect",
  scheduled: "Scheduled",
  expired: "Expired",
  historical: "Historical",
  unknown: "Date unknown",
};

const KIGALI_TZ = "Africa/Kigali";

/** Calendar date (YYYY-MM-DD) in Africa/Kigali for a given instant. */
export function kigaliDateString(instant: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: KIGALI_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

/** Current time parts in Africa/Kigali. */
export function kigaliParts(instant: Date = new Date()): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: KIGALI_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
  return { year: get("year"), month: get("month"), day: get("day") };
}

export function toDateOnly(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  if (typeof value === "string") {
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(value);
    if (match) return match[1];
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : kigaliDateString(d);
  }
  if (Number.isNaN(value.getTime())) return null;
  return kigaliDateString(value);
}

function toInstant(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function daysBetween(fromDate: string, toDate: string): number {
  const from = Date.parse(`${fromDate}T00:00:00Z`);
  const to = Date.parse(`${toDate}T00:00:00Z`);
  if (Number.isNaN(from) || Number.isNaN(to)) return 0;
  return Math.round((to - from) / 86_400_000);
}

export function computeFreshness(
  policy: FreshnessPolicy | null | undefined,
  input: FreshnessInput,
  now: Date = new Date(),
): FreshnessResult {
  const effectivePolicy = policy ?? DEFAULT_POLICIES[input.kind];
  const mode = effectivePolicy.mode;
  const today = kigaliDateString(now);
  const obsDate = toDateOnly(input.observationDate);
  const ageDays = obsDate ? daysBetween(obsDate, today) : null;

  switch (mode) {
    case "historical":
      return {
        status: "historical",
        label: FRESHNESS_LABELS.historical,
        ageDays,
        mode,
        reason: "Historical or published statistical context — does not expire.",
      };

    case "tariff": {
      const from = toInstant(input.effectiveFrom);
      const to = toInstant(input.effectiveTo);
      if (from && now < from) {
        return {
          status: "scheduled",
          label: FRESHNESS_LABELS.scheduled,
          ageDays,
          mode,
          reason: "Announced tariff not yet in effect.",
        };
      }
      if (to && now > to) {
        return {
          status: "expired",
          label: FRESHNESS_LABELS.expired,
          ageDays,
          mode,
          reason: "Tariff validity period has ended.",
        };
      }
      return {
        status: "current",
        label: FRESHNESS_LABELS.current,
        ageDays,
        mode,
        reason: to
          ? "Applicable until the stated effective end date or until replaced."
          : "Applicable until a newer approved tariff replaces it.",
      };
    }

    case "monthly": {
      const reference = toDateOnly(input.publishedAt) ?? obsDate;
      if (!reference) {
        return {
          status: "unknown",
          label: FRESHNESS_LABELS.unknown,
          ageDays,
          mode,
          reason: "No publication month available.",
        };
      }
      const refMonth = reference.slice(0, 7);
      const todayMonth = today.slice(0, 7);
      const isCurrent = refMonth === todayMonth;
      return {
        status: isCurrent ? "fresh" : "stale",
        label: isCurrent ? "Current month" : "Past month",
        ageDays,
        mode,
        reason: isCurrent
          ? "Valid for its published month; not a daily observation."
          : "Benchmark belongs to a previous publication month.",
      };
    }

    case "contextual": {
      if (ageDays === null || !effectivePolicy.maxAgeDays) {
        return {
          status: "unknown",
          label: FRESHNESS_LABELS.unknown,
          ageDays,
          mode,
          reason: "No observation date for contextual policy.",
        };
      }
      const isFresh = ageDays <= effectivePolicy.maxAgeDays;
      return {
        status: isFresh ? "fresh" : "stale",
        label: isFresh ? FRESHNESS_LABELS.fresh : FRESHNESS_LABELS.stale,
        ageDays,
        mode,
        reason: isFresh
          ? `Within ${effectivePolicy.maxAgeDays}-day context window.`
          : `Older than the ${effectivePolicy.maxAgeDays}-day context window.`,
      };
    }

    case "daily":
    default: {
      if (ageDays === null) {
        return {
          status: "unknown",
          label: FRESHNESS_LABELS.unknown,
          ageDays: null,
          mode,
          reason: "No observation date available.",
        };
      }
      const maxAge = effectivePolicy.maxAgeDays ?? 3;
      if (ageDays <= maxAge) {
        return {
          status: "fresh",
          label: FRESHNESS_LABELS.fresh,
          ageDays,
          mode,
          reason: `Observed within the last ${maxAge} day(s).`,
        };
      }
      if (ageDays <= maxAge * 2) {
        return {
          status: "aging",
          label: FRESHNESS_LABELS.aging,
          ageDays,
          mode,
          reason: `Older than ${maxAge} day(s) but within the grace window.`,
        };
      }
      return {
        status: "stale",
        label: FRESHNESS_LABELS.stale,
        ageDays,
        mode,
        reason: `No newer observation for more than ${maxAge * 2} days.`,
      };
    }
  }
}
