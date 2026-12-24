"use client";

import { useId, useMemo, useRef, useState } from "react";
import {
  BOARD_FILTERS,
  BOARD_SORTS,
  GROUP_LABELS,
  filterBoardItems,
  sortBoardItems,
  type BoardFilter,
  type BoardItem,
  type BoardSort,
} from "@/lib/price-board";

function BoardRow({ item }: { item: BoardItem }) {
  const group = GROUP_LABELS[item.group];
  if (!item.price) {
    return (
      <li className="plist-row is-unavailable">
        <div className="plist-product">
          <span className="plist-name">{item.name}</span>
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
  return (
    <li className="plist-row">
      <div className="plist-product">
        <span className="plist-name">{item.name}</span>
        <span className="plist-sub">
          {group} · {price.channelLabel}
        </span>
      </div>
      <div className="plist-price">
        <span className="plist-amount">
          {price.currency} {price.amountFormatted}
        </span>
        <span className="plist-unit">/ {price.unit}</span>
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

export function PriceExplorer({ items }: { items: BoardItem[] }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<BoardFilter>("all");
  const [sort, setSort] = useState<BoardSort>("recent");
  const inputRef = useRef<HTMLInputElement>(null);
  const searchId = useId();
  const sortId = useId();

  const visible = useMemo(
    () => sortBoardItems(filterBoardItems(items, query, filter), sort),
    [items, query, filter, sort],
  );

  const trimmedQuery = query.trim();
  const hasQuery = trimmedQuery.length > 0;
  const pricedCount = useMemo(() => visible.filter((item) => item.price !== null).length, [visible]);

  function clearSearch() {
    setQuery("");
    inputRef.current?.focus();
  }

  function resetAll() {
    setQuery("");
    setFilter("all");
    inputRef.current?.focus();
  }

  return (
    <div className="explorer">
      <div className="explorer-controls">
        <div className="search-field">
          <label className="sr-only" htmlFor={searchId}>
            Search products
          </label>
          <svg className="search-icon" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
            <circle cx="8.75" cy="8.75" r="5.75" fill="none" stroke="currentColor" strokeWidth="1.6" />
            <path d="M13.2 13.2 17 17" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <input
            ref={inputRef}
            id={searchId}
            type="search"
            className="search-input"
            placeholder="Search products"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && query) {
                event.preventDefault();
                setQuery("");
              }
            }}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
          />
          {hasQuery ? (
            <button type="button" className="search-clear" onClick={clearSearch} aria-label="Clear search">
              Clear
            </button>
          ) : null}
        </div>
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
      </p>

      {visible.length === 0 ? (
        <div className="explorer-empty">
          <p className="explorer-empty-title">
            {hasQuery ? <>No products match “{trimmedQuery}” in this selection.</> : "No products in this category."}
          </p>
          <p className="explorer-empty-text">Try a different product name, or reset the filters below.</p>
          <div className="explorer-empty-actions">
            {hasQuery ? (
              <button type="button" className="btn-line" onClick={clearSearch}>
                Clear search
              </button>
            ) : null}
            {filter !== "all" ? (
              <button type="button" className="btn-line" onClick={() => setFilter("all")}>
                Show all categories
              </button>
            ) : null}
            {hasQuery || filter !== "all" ? (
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
              <BoardRow key={item.slug} item={item} />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
