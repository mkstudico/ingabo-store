/**
 * Exact decimal-string change calculations for display and alerts.
 * Uses BigInt scaled integers so no binary floating point touches prices.
 * Returns null when a change cannot be computed honestly (missing, invalid,
 * zero baseline, mismatched currency/unit handled by the caller).
 */

export type PriceChangeDirection = "up" | "down" | "flat";

export type PriceChange = {
  direction: PriceChangeDirection;
  absolute: string;
  percent: string;
  percentRounded: string;
};

export function decimalParts(raw: string): { negative: boolean; digits: bigint; scale: number } | null {
  const value = raw.trim();
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) return null;
  const negative = Boolean(match[1]);
  const intPart = match[2].replace(/^0+(?=\d)/, "");
  const fracPart = match[3] ?? "";
  if (intPart.length + fracPart.length > 40) return null;
  const digits = BigInt(`${intPart}${fracPart}` || "0");
  return { negative: negative && digits !== 0n, digits, scale: fracPart.length };
}

function formatScaled(value: bigint, scale: number): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const raw = abs.toString().padStart(scale + 1, "0");
  const intPart = raw.slice(0, raw.length - scale);
  const frac = raw.slice(raw.length - scale).replace(/0+$/, "");
  const base = frac ? `${intPart}.${frac}` : intPart;
  return negative ? `-${base}` : base;
}

/** Computes the absolute and percentage change from `previous` to `current`. */
export function computeChange(previous: string | null | undefined, current: string | null | undefined): PriceChange | null {
  if (previous === null || previous === undefined || current === null || current === undefined) return null;
  const prev = decimalParts(previous);
  const curr = decimalParts(current);
  if (!prev || !curr) return null;
  const scale = Math.max(prev.scale, curr.scale);
  const prevValue = (prev.negative ? -prev.digits : prev.digits) * 10n ** BigInt(scale - prev.scale);
  const currValue = (curr.negative ? -curr.digits : curr.digits) * 10n ** BigInt(scale - curr.scale);
  if (prevValue === 0n) return null;

  const diff = currValue - prevValue;
  const direction: PriceChangeDirection = diff > 0n ? "up" : diff < 0n ? "down" : "flat";

  // Percentage with 4 decimal places of precision, computed with BigInt:
  // percentScaled = (diff * 100 * 10^4) / |prevValue| (scaled by 10^4).
  const PRECISION = 4n;
  const numerator = diff * 100n * 10n ** PRECISION;
  const denominator = prevValue < 0n ? -prevValue : prevValue;
  // Round half away from zero (using magnitudes so negative changes round symmetrically).
  const negative = numerator < 0n;
  const absNumerator = negative ? -numerator : numerator;
  const quotient = absNumerator / denominator;
  const remainder = absNumerator % denominator;
  const roundedAbs = remainder * 2n >= denominator ? quotient + 1n : quotient;
  const rounded = negative ? -roundedAbs : roundedAbs;

  // Round the 4-decimal percentage to one decimal place, half away from zero.
  const ROUND_DIVISOR = 10n ** (PRECISION - 1n); // 1000
  const absRounded = rounded < 0n ? -rounded : rounded;
  const tenthsAbs = (absRounded + ROUND_DIVISOR / 2n) / ROUND_DIVISOR;
  const tenths = rounded < 0n ? -tenthsAbs : tenthsAbs;

  return {
    direction,
    absolute: formatScaled(diff, scale),
    percent: formatScaled(rounded, Number(PRECISION)),
    percentRounded: formatScaled(tenths, 1),
  };
}

export function changeSymbol(direction: PriceChangeDirection): string {
  return direction === "up" ? "▲" : direction === "down" ? "▼" : "•";
}
