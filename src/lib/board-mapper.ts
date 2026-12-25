import { formatAmount, formatDateOnly } from "./format";
import { boardGroup, type BoardItem } from "./price-board";
import type { HomeBoardProduct } from "@/services/public-service";

/** Latest observation date for a board product (effective date fallback). */
export function observationDate(product: HomeBoardProduct): string | null {
  if (!product.price) return null;
  if (product.price.observationDate) return product.price.observationDate;
  if (product.price.effectiveFrom) return product.price.effectiveFrom.slice(0, 10);
  return null;
}

export function locationName(product: HomeBoardProduct): string {
  const price = product.price;
  if (!price) return "";
  if (price.market) {
    const parts = [price.market.name, price.market.district].filter(
      (part): part is string => typeof part === "string" && part.trim().length > 0,
    );
    return Array.from(new Set(parts)).join(", ");
  }
  switch (price.kind) {
    case "official_tariff":
      return "Rwanda · regulated tariff";
    case "international_benchmark":
      return "International benchmark";
    case "statistical_series":
      return "Rwanda · national statistics";
    default:
      return price.source.name;
  }
}

/** Maps a board product (or an unpriced catalogue entry) into the client board model. */
export function toBoardItem(product: HomeBoardProduct): BoardItem | null {
  const group = boardGroup(product.category);
  if (!group) return null;
  const price = product.price;

  if (!price) {
    return {
      slug: product.slug,
      name: product.name,
      group,
      price: null,
    };
  }

  const representative = price.price.amount;
  const rangeLow = product.range?.minAmount ?? representative;
  const rangeHigh = product.range?.maxAmount ?? representative;
  const lowAmount = Number(rangeLow) <= Number(representative) ? rangeLow : representative;
  const highAmount = Number(rangeHigh) >= Number(representative) ? rangeHigh : representative;
  const date = observationDate(product);

  return {
    slug: product.slug,
    name: product.name,
    group,
    price: {
      amount: representative,
      amountFormatted: price.price.amountFormatted,
      currency: price.price.currency,
      unit: price.price.unit,
      channelLabel: price.channelLabel,
      market: locationName(product),
      date,
      dateLabel: date ? formatDateOnly(date) : "Date not stated",
      source: price.source.name,
      lowAmount,
      highAmount,
      lowFormatted: formatAmount(lowAmount),
      highFormatted: formatAmount(highAmount),
      pointCount: product.range?.pointCount ?? 1,
      marketCount: product.range?.marketCount ?? (price.market ? 1 : 0),
    },
  };
}
