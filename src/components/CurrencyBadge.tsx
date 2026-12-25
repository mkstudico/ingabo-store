"use client";

import { useEffect, useState } from "react";

const CURRENCY_STORAGE_KEY = "ingabo:currency";

/**
 * Shows the active display currency in the header on every public page, so
 * the choice made on the price board is visible on commodity pages too.
 * Renders nothing until mounted to keep server/client markup identical.
 */
export function CurrencyBadge() {
  const [currency, setCurrency] = useState<string | null>(null);

  useEffect(() => {
    const read = () => {
      try {
        const saved = window.localStorage.getItem(CURRENCY_STORAGE_KEY);
        setCurrency(saved && /^[A-Z]{3}$/.test(saved) ? saved : "RWF");
      } catch {
        setCurrency("RWF");
      }
    };
    read();
    const onCustom = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (detail && /^[A-Z]{3}$/.test(detail)) setCurrency(detail);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === CURRENCY_STORAGE_KEY) read();
    };
    window.addEventListener("ingabo:currency", onCustom);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("ingabo:currency", onCustom);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  if (!currency) return null;
  return (
    <span className="currency-badge" title="Display currency">
      <span aria-hidden="true">●</span> {currency}
    </span>
  );
}
