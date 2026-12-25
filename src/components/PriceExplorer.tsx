"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { formatDateTime } from "@/lib/format";
import {
  DEFAULT_CURRENCY,
  DISPLAY_CURRENCIES,
  formatBoardPrice,
  formatFxRate,
  fxReferenceCurrency,
  type CurrencyMeta,
  type FxQuote,
} from "@/lib/fx";
import {
  BOARD_FILTERS,
  BOARD_SORTS,
  GROUP_LABELS,
  MAX_SEARCH_QUERIES,
  filterBoardItemsByQueries,
  normalizeSearchText,
  parseSearchQueries,
  sortBoardItems,
  suggestBoardItems,
  type BoardFilter,
  type BoardItem,
  type BoardSort,
} from "@/lib/price-board";

const CURRENCY_STORAGE_KEY = "ingabo:currency";
const AUTO_REFRESH_MS = 5 * 60 * 1000;

function SearchIcon() {
  return (
    <svg className="search-icon" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
      <circle cx="8.75" cy="8.75" r="5.75" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M13.2 13.2 17 17" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function RefreshIcon({ spinning }: { spinning: boolean }) {
  return (
    <svg
      className={`fx-refresh-icon${spinning ? " is-spinning" : ""}`}
      viewBox="0 0 20 20"
      width="15"
      height="15"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M16.2 8.2A6.5 6.5 0 1 0 16 12.4M16.2 3.8v4.4h-4.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg viewBox="0 0 12 8" width="10" height="7" aria-hidden="true" focusable="false">
      <path d="M1 1.5 6 6.5l5-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function BoardRow({
  item,
  displayCurrency,
  fx,
}: {
  item: BoardItem;
  displayCurrency: string;
  fx: FxQuote;
}) {
  const group = GROUP_LABELS[item.group];
  if (!item.price) {
    return (
      <li className="plist-row is-unavailable" id={`product-${item.slug}`}>
        <div className="plist-product">
          <a className="plist-name plist-link" href={`/commodities/${item.slug}`}>
            {item.name}
          </a>
          <span className="plist-sub">{group}</span>
        </div>
        <div className="plist-price plist-price-empty">
          <span className="plist-unavailable">No approved price</span>
        </div>
        <div className="plist-market">
          <span className="plist-sub">Awaiting verified data</span>
        </div>
        <div className="plist-date plist-date-empty" aria-hidden="true">
          —
        </div>
      </li>
    );
  }

  const price = item.price;
  const lowAmount = price.lowAmount || price.amount;
  const highAmount = price.highAmount || price.amount;
  const formatted = formatBoardPrice(lowAmount, highAmount, price.currency, displayCurrency, fx);
  const amountText = formatted.isRange ? `${formatted.low} – ${formatted.high}` : formatted.low;
  const showEstimateNote = formatted.isRange || price.pointCount > 1;
  const estimateNote =
    price.marketCount > 1
      ? `${price.marketCount} markets · est. range`
      : price.pointCount > 1
        ? "Estimated range"
        : null;

  return (
    <li className="plist-row" id={`product-${item.slug}`}>
      <div className="plist-product">
        <a className="plist-name plist-link" href={`/commodities/${item.slug}`}>
          {item.name}
        </a>
        <span className="plist-sub">
          {group} · {price.channelLabel}
        </span>
      </div>
      <div className="plist-price">
        <span className="plist-amount">{amountText}</span>{" "}
        <span className="plist-unit">
          {formatted.currency} / {price.unit}
        </span>
        {formatted.converted && formatted.original ? (
          <span className="plist-history">≈ from {formatted.original}</span>
        ) : null}
        {formatted.conversionUnavailable ? (
          <span className="plist-history is-warning">
            Live rate unavailable · showing {price.currency}
          </span>
        ) : null}
        {showEstimateNote && estimateNote ? <span className="plist-range-note">{estimateNote}</span> : null}
      </div>
      <div className="plist-market">
        <span className="plist-market-name">{price.market}</span>
        <span className="plist-sub">{price.source}</span>
      </div>
      <div className="plist-date">
        {price.date ? <time dateTime={price.date}>{price.dateLabel}</time> : <span>{price.dateLabel}</span>}
      </div>
    </li>
  );
}

function CurrencyPicker({
  currencies,
  value,
  onChange,
  changePct,
}: {
  currencies: ReadonlyArray<CurrencyMeta>;
  value: string;
  onChange: (code: string) => void;
  changePct: Record<string, string>;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<Array<HTMLLIElement | null>>([]);
  const labelId = useId();
  const triggerId = useId();
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    const selectedIndex = Math.max(
      0,
      currencies.findIndex((currency) => currency.code === value),
    );
    const selected = optionRefs.current[selectedIndex];
    selected?.focus();
    selected?.scrollIntoView({ block: "nearest" });

    function onPointerDown(event: PointerEvent) {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, currencies, value]);

  function focusOption(index: number) {
    const count = currencies.length;
    if (count === 0) return;
    const bounded = ((index % count) + count) % count;
    const option = optionRefs.current[bounded];
    option?.focus();
    option?.scrollIntoView({ block: "nearest" });
  }

  function select(code: string) {
    onChange(code);
    setOpen(false);
  }

  return (
    <div
      className="currency-field"
      ref={wrapRef}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.stopPropagation();
          setOpen(false);
          triggerRef.current?.focus();
        }
      }}
    >
      <span className="currency-label" id={labelId}>
        Currency
      </span>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        className="currency-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-labelledby={`${labelId} ${triggerId}`}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className="currency-trigger-code">{value}</span>
        <ChevronIcon />
      </button>
      {open ? (
        <ul id={listId} role="listbox" aria-labelledby={labelId} className="currency-menu">
          {currencies.map((currency, index) => {
            const rawChange = changePct?.[currency.code];
            const change = rawChange !== undefined ? Number(rawChange) : Number.NaN;
            const hasChange = Number.isFinite(change) && change !== 0;
            return (
              <li
                key={currency.code}
                ref={(element) => {
                  optionRefs.current[index] = element;
                }}
                role="option"
                aria-selected={currency.code === value}
                tabIndex={currency.code === value ? 0 : -1}
                className={`currency-option${currency.code === value ? " is-selected" : ""}`}
                onClick={() => select(currency.code)}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    focusOption(index + 1);
                  } else if (event.key === "ArrowUp") {
                    event.preventDefault();
                    focusOption(index - 1);
                  } else if (event.key === "Home") {
                    event.preventDefault();
                    focusOption(0);
                  } else if (event.key === "End") {
                    event.preventDefault();
                    focusOption(currencies.length - 1);
                  } else if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    select(currency.code);
                    triggerRef.current?.focus();
                  } else if (event.key === "Tab") {
                    setOpen(false);
                  }
                }}
              >
                <span className="currency-option-code">{currency.code}</span>
                <span className="currency-option-name">{currency.name}</span>
                {hasChange ? (
                  <span className={`currency-option-change ${change > 0 ? "is-up" : "is-down"}`}>
                    {change > 0 ? "▲" : "▼"} {Math.abs(change).toFixed(2)}%
                  </span>
                ) : (
                  <span className="currency-option-symbol" aria-hidden="true">
                    {currency.symbol}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

export function PriceExplorer({
  items,
  fx,
  initialQueries = [],
}: {
  items: BoardItem[];
  fx: FxQuote;
  initialQueries?: string[];
}) {
  const [queries, setQueries] = useState<string[]>(() => parseSearchQueries(initialQueries));
  const [draft, setDraft] = useState("");
  const [filter, setFilter] = useState<BoardFilter>("all");
  const [sort, setSort] = useState<BoardSort>("recent");
  const [currency, setCurrency] = useState<string>(DEFAULT_CURRENCY);
  const [fxState, setFxState] = useState<FxQuote>(fx);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [suggestionsDismissed, setSuggestionsDismissed] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const refreshingRef = useRef(false);
  const didMountRef = useRef(false);
  const optionIdBase = useId().replace(/:/g, "");
  const searchId = `${optionIdBase}-search`;
  const sortId = `${optionIdBase}-sort`;
  const hintId = `${optionIdBase}-hint`;
  const listboxId = `${optionIdBase}-suggestions`;

  /* Keep the server-provided quote in sync when the page refreshes. */
  useEffect(() => {
    setFxState(fx);
  }, [fx]);

  const refreshRates = useCallback(async (force: boolean) => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    setRefreshing(true);
    setRefreshError(false);
    try {
      const response = await fetch(`/api/v1/fx${force ? "?refresh=1" : ""}`, {
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error(`FX refresh failed (${response.status})`);
      const payload = (await response.json()) as { success?: boolean; data?: FxQuote };
      if (!payload.success || !payload.data || !payload.data.rwfPerUnit) {
        throw new Error("FX refresh returned an unexpected payload");
      }
      setFxState(payload.data);
    } catch {
      setRefreshError(true);
    } finally {
      refreshingRef.current = false;
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void refreshRates(false);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshRates(false);
    }, AUTO_REFRESH_MS);
    const onVisibility = () => {
      if (document.visibilityState === "visible") void refreshRates(false);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refreshRates]);

  /* Restore a previously chosen display currency (defaults to RWF). */
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(CURRENCY_STORAGE_KEY);
      if (
        saved &&
        saved !== currency &&
        fxState.currencies.some((option) => option.code === saved)
      ) {
        setCurrency(saved);
      }
    } catch {
      // Storage can be unavailable in private browsing; RWF remains the default.
    }
  }, [fxState.currencies, currency]);

  /* Sync search/category/sort with the URL so filtered views are shareable. */
  useEffect(() => {
    function applyLocation() {
      const params = new URLSearchParams(window.location.search);
      setQueries(parseSearchQueries(params.get("q") ?? undefined));
      const category = params.get("category") ?? "all";
      setFilter(BOARD_FILTERS.some((option) => option.id === category) ? (category as BoardFilter) : "all");
      const sortParam = params.get("sort") ?? "recent";
      setSort(BOARD_SORTS.some((option) => option.id === sortParam) ? (sortParam as BoardSort) : "recent");
      setDraft("");
    }
    applyLocation();
    window.addEventListener("popstate", applyLocation);
    return () => window.removeEventListener("popstate", applyLocation);
  }, []);

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    const params = new URLSearchParams(window.location.search);
    if (queries.length > 0) params.set("q", queries.join(","));
    else params.delete("q");
    if (filter !== "all") params.set("category", filter);
    else params.delete("category");
    if (sort !== "recent") params.set("sort", sort);
    else params.delete("sort");
    const queryString = params.toString();
    const next = `${window.location.pathname}${queryString ? `?${queryString}` : ""}${window.location.hash}`;
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (next !== current) window.history.replaceState(window.history.state, "", next);
  }, [queries, filter, sort]);

  const availableCurrencies = useMemo<ReadonlyArray<CurrencyMeta>>(
    () => (fxState.currencies.length > 0 ? fxState.currencies : DISPLAY_CURRENCIES.filter((c) => c.code === "RWF")),
    [fxState.currencies],
  );
  const activeCurrency = availableCurrencies.some((option) => option.code === currency) ? currency : DEFAULT_CURRENCY;

  const pendingQueries = useMemo(() => parseSearchQueries([draft]), [draft]);
  const activeQueries = useMemo(() => {
    if (pendingQueries.length === 0) return queries;
    const known = new Set(queries.map((query) => normalizeSearchText(query)));
    const additions = pendingQueries.filter((query) => !known.has(normalizeSearchText(query)));
    return additions.length > 0 ? [...queries, ...additions] : queries;
  }, [queries, pendingQueries]);

  const filtered = useMemo(
    () => filterBoardItemsByQueries(items, activeQueries, filter),
    [items, activeQueries, filter],
  );

  const sortOptions = useMemo(
    () => ({ rwfPerUnit: fxState.source !== "unavailable" ? fxState.rwfPerUnit : null }),
    [fxState.source, fxState.rwfPerUnit],
  );

  const visible = useMemo(() => sortBoardItems(filtered, sort, sortOptions), [filtered, sort, sortOptions]);

  const suggestions = useMemo(() => suggestBoardItems(items, draft, queries, 6), [items, draft, queries]);
  const trimmedDraft = draft.trim();
  const showSuggestions =
    searchFocused && !suggestionsDismissed && trimmedDraft.length > 0 && suggestions.length > 0;

  const pricedCount = useMemo(() => visible.filter((item) => item.price !== null).length, [visible]);

  const referenceCurrency = fxReferenceCurrency(activeCurrency, availableCurrencies);
  const referenceRate = formatFxRate(referenceCurrency, fxState);
  const referenceChangeRaw = fxState.analytics?.changePct?.[referenceCurrency];
  const referenceChange = referenceChangeRaw !== undefined ? Number(referenceChangeRaw) : Number.NaN;
  const hasReferenceChange = Number.isFinite(referenceChange) && referenceChange !== 0;

  function changeCurrency(code: string) {
    setCurrency(code);
    try {
      window.localStorage.setItem(CURRENCY_STORAGE_KEY, code);
      window.dispatchEvent(new CustomEvent("ingabo:currency", { detail: code }));
    } catch {
      // Ignore storage failures; selection still applies for this visit.
    }
  }

  function clearDraft() {
    setDraft("");
    setActiveSuggestion(-1);
    setSuggestionsDismissed(false);
    inputRef.current?.focus();
  }

  function addQuery(raw: string) {
    const parsed = parseSearchQueries([raw]);
    if (parsed.length === 0) return;
    const term = parsed[0];
    const key = normalizeSearchText(term);
    setSearchNotice(null);
    if (queries.some((query) => normalizeSearchText(query) === key)) {
      setDraft("");
      setActiveSuggestion(-1);
      setSuggestionsDismissed(true);
      setSearchFocused(true);
      return;
    }
    if (queries.length >= MAX_SEARCH_QUERIES) {
      setSearchNotice(`Up to ${MAX_SEARCH_QUERIES} searches at once. Remove one to add another.`);
      return;
    }
    setQueries([...queries, term]);
    setDraft("");
    setActiveSuggestion(-1);
    setSuggestionsDismissed(true);
    setSearchFocused(true);
    inputRef.current?.focus();
  }

  function removeQuery(index: number) {
    setQueries((current) => current.filter((_, i) => i !== index));
    setSearchNotice(null);
  }

  function clearSearch() {
    setQueries([]);
    setDraft("");
    setSearchNotice(null);
    setActiveSuggestion(-1);
    setSuggestionsDismissed(false);
    inputRef.current?.focus();
  }

  function resetAll() {
    setQueries([]);
    setDraft("");
    setFilter("all");
    setSearchNotice(null);
    setActiveSuggestion(-1);
    setSuggestionsDismissed(false);
    inputRef.current?.focus();
  }

  const hasActiveSearch = activeQueries.length > 0;
  const emptyTitle = hasActiveSearch
    ? `No products match ${activeQueries.map((query) => `“${query}”`).join(" or ")}${filter !== "all" ? ` in ${GROUP_LABELS[filter]}` : ""}.`
    : "No products in this category.";

  return (
    <div className="explorer">
      <div className="explorer-controls">
        <div className="explorer-toolbar">
          <div className="search-box">
            <div className="search-field">
              <label className="sr-only" htmlFor={searchId}>
                Search products
              </label>
              <SearchIcon />
              <input
                ref={inputRef}
                id={searchId}
                type="search"
                className="search-input"
                placeholder="Search products (e.g. beans)"
                value={draft}
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={showSuggestions}
                aria-controls={showSuggestions ? listboxId : undefined}
                aria-activedescendant={
                  showSuggestions && activeSuggestion >= 0 ? `${listboxId}-option-${activeSuggestion}` : undefined
                }
                aria-describedby={hintId}
                onChange={(event) => {
                  setDraft(event.target.value);
                  setSuggestionsDismissed(false);
                  setSearchFocused(true);
                  setActiveSuggestion(-1);
                  setSearchNotice(null);
                }}
                onFocus={() => {
                  setSearchFocused(true);
                  setSuggestionsDismissed(false);
                }}
                onBlur={() => {
                  setSearchFocused(false);
                  setSuggestionsDismissed(true);
                  setActiveSuggestion(-1);
                }}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown") {
                    if (suggestions.length === 0) return;
                    event.preventDefault();
                    if (!showSuggestions) {
                      setSuggestionsDismissed(false);
                      setActiveSuggestion(0);
                    } else {
                      setActiveSuggestion((current) => (current + 1) % suggestions.length);
                    }
                  } else if (event.key === "ArrowUp") {
                    if (!showSuggestions || suggestions.length === 0) return;
                    event.preventDefault();
                    setActiveSuggestion((current) => (current <= 0 ? suggestions.length - 1 : current - 1));
                  } else if (event.key === "Enter") {
                    event.preventDefault();
                    const chosen = showSuggestions && activeSuggestion >= 0 ? suggestions[activeSuggestion] : null;
                    addQuery(chosen ? chosen.name : draft);
                  } else if (event.key === "Escape") {
                    if (showSuggestions) {
                      event.preventDefault();
                      event.stopPropagation();
                      setSuggestionsDismissed(true);
                      setActiveSuggestion(-1);
                    } else if (draft) {
                      event.preventDefault();
                      clearDraft();
                    } else if (queries.length > 0) {
                      event.preventDefault();
                      clearSearch();
                    }
                  } else if (event.key === "Backspace" && draft.length === 0 && queries.length > 0) {
                    setQueries((current) => current.slice(0, -1));
                  }
                }}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="search"
              />
              {draft ? (
                <button
                  type="button"
                  className="search-clear"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={clearDraft}
                  aria-label="Clear search"
                >
                  Clear
                </button>
              ) : null}
            </div>
            <span id={hintId} className="search-hint">
              Filters as you type · press Enter to combine searches
            </span>
            {showSuggestions ? (
              <ul id={listboxId} role="listbox" aria-label="Product suggestions" className="search-suggest">
                {suggestions.map((suggestion, index) => (
                  <li
                    key={suggestion.slug}
                    id={`${listboxId}-option-${index}`}
                    role="option"
                    aria-selected={index === activeSuggestion}
                    className={`search-suggest-option${index === activeSuggestion ? " is-active" : ""}`}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActiveSuggestion(index)}
                    onClick={() => addQuery(suggestion.name)}
                  >
                    <span className="search-suggest-name">{suggestion.name}</span>
                    <span className="search-suggest-group">{suggestion.groupLabel}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <div className="explorer-tools">
            <CurrencyPicker
              currencies={availableCurrencies}
              value={activeCurrency}
              onChange={changeCurrency}
              changePct={fxState.analytics?.changePct ?? {}}
            />
            <div className="sort-field">
              <label htmlFor={sortId}>Sort</label>
              <select
                id={sortId}
                className="sort-select"
                value={sort}
                onChange={(event) => setSort(event.target.value as BoardSort)}
              >
                {BOARD_SORTS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {queries.length > 0 ? (
          <div className="query-chips" aria-label="Active product searches">
            <span className="query-chips-label">Searching</span>
            {queries.map((query, index) => (
              <span className="query-chip" key={`${query}-${index}`}>
                <span className="query-chip-text">{query}</span>
                <button
                  type="button"
                  className="query-chip-remove"
                  aria-label={`Remove search ${query}`}
                  onClick={() => removeQuery(index)}
                >
                  <svg viewBox="0 0 10 10" width="9" height="9" aria-hidden="true" focusable="false">
                    <path d="M1.5 1.5 8.5 8.5M8.5 1.5 1.5 8.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                  </svg>
                </button>
              </span>
            ))}
            <button type="button" className="query-clear-all" onClick={clearSearch}>
              Clear all
            </button>
          </div>
        ) : null}
        {searchNotice ? (
          <p className="search-notice" role="status">
            {searchNotice}
          </p>
        ) : null}

        <div className="fx-line" aria-live="polite">
          <span
            className={`fx-badge fx-badge-${fxState.source}${fxState.stale ? " is-stale" : ""}`}
          >
            {fxState.source === "live"
              ? "Live rates"
              : fxState.source === "snapshot"
                ? fxState.stale
                  ? "Saved live rates · stale"
                  : "Saved live rates"
                : "Rates unavailable"}
          </span>
          {referenceRate ? <span className="fx-pair">{referenceRate}</span> : null}
          {referenceRate && hasReferenceChange ? (
            <span className={`fx-change ${referenceChange > 0 ? "is-up" : "is-down"}`}>
              {referenceChange > 0 ? "▲" : "▼"} {Math.abs(referenceChange).toFixed(2)}%
              <span className="fx-change-label"> vs previous snapshot</span>
            </span>
          ) : null}
          {fxState.source === "unavailable" ? (
            <span className="fx-note">
              Currency conversion is offline — prices are shown in their original currency.
            </span>
          ) : fxState.source === "snapshot" ? (
            <span className="fx-note">
              Provider unreachable right now; showing the last saved live rates
              {fxState.stale ? " (may be outdated)." : "."}
            </span>
          ) : null}
          <span className="fx-meta">
            {fxState.source !== "unavailable" ? (
              <>
                Source:{" "}
                {fxState.providerUrl ? (
                  <a href={fxState.providerUrl} target="_blank" rel="noopener noreferrer">
                    {fxState.provider}
                  </a>
                ) : (
                  fxState.provider
                )}
              </>
            ) : null}
            {fxState.providerUpdatedAt ? ` · provider date ${formatDateTime(fxState.providerUpdatedAt)}` : ""}
            {fxState.source === "snapshot" ? ` · saved ${formatDateTime(fxState.fetchedAt)}` : ""}
          </span>
          <button
            type="button"
            className="fx-refresh"
            onClick={() => void refreshRates(true)}
            disabled={refreshing}
            aria-label="Refresh live exchange rates"
          >
            <RefreshIcon spinning={refreshing} />
            <span>{refreshing ? "Refreshing…" : "Refresh rates"}</span>
          </button>
          {refreshError ? (
            <span className="fx-error" role="status">
              Couldn’t refresh live rates — keeping the latest available rates.
            </span>
          ) : null}
        </div>
      </div>

      <div className="category-nav" id="categories" role="group" aria-label="Filter by category">
        {BOARD_FILTERS.map((option) => (
          <button
            key={option.id}
            type="button"
            className="category-tab"
            aria-pressed={filter === option.id}
            onClick={() => setFilter(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>

      <p className="explorer-meta" role="status" aria-live="polite">
        {visible.length === 0
          ? "No products found"
          : `${visible.length} ${visible.length === 1 ? "product" : "products"}`}
        {visible.length > 0 ? ` · ${pricedCount} with approved ${pricedCount === 1 ? "price" : "prices"}` : ""}
        {activeQueries.length > 0
          ? ` · ${activeQueries.length} active ${activeQueries.length === 1 ? "search" : "searches"}`
          : ""}
        {activeCurrency !== "RWF" ? ` · shown in ${activeCurrency}` : " · shown in RWF"}
      </p>

      {visible.length === 0 ? (
        <div className="explorer-empty" role="status">
          <p className="explorer-empty-title">{emptyTitle}</p>
          <p className="explorer-empty-text">
            {hasActiveSearch
              ? "Try a different product name, remove a search, or reset the filters below."
              : "No approved products are available in this category yet."}
          </p>
          <div className="explorer-empty-actions">
            {hasActiveSearch ? (
              <button type="button" className="btn-line" onClick={clearSearch}>
                Clear search
              </button>
            ) : null}
            {filter !== "all" ? (
              <button type="button" className="btn-line" onClick={() => setFilter("all")}>
                Show all categories
              </button>
            ) : null}
            {hasActiveSearch || filter !== "all" ? (
              <button type="button" className="btn-line btn-line-quiet" onClick={resetAll}>
                Reset all
              </button>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="plist">
          <div className="plist-head" aria-hidden="true">
            <span>Product</span>
            <span>Price</span>
            <span>Market / source</span>
            <span>Observed</span>
          </div>
          <ul className="plist-rows" aria-label="Market price list">
            {visible.map((item) => (
              <BoardRow key={item.slug} item={item} displayCurrency={activeCurrency} fx={fxState} />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
