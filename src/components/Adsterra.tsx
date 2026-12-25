"use client";

import { useEffect, useRef, useState } from "react";
import {
  ADSTERRA_NATIVE_CONTAINER_ID,
  ADSTERRA_SCRIPTS,
  adsEnabled,
  ambientAdForWidth,
} from "@/lib/ads";

function injectScript(src: string, marker: string, parent: HTMLElement = document.body): HTMLScriptElement | null {
  if (document.querySelector(`script[data-ingabo-ad="${marker}"]`)) return null;
  const script = document.createElement("script");
  script.src = src;
  script.async = true;
  script.dataset.cfasync = "false";
  script.dataset.ingaboAd = marker;
  parent.appendChild(script);
  return script;
}

type IdleWindow = Window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout?: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

function whenIdle(callback: () => void, timeout = 3500): () => void {
  if (typeof window === "undefined") return () => undefined;
  const idleWindow = window as IdleWindow;
  if (idleWindow.requestIdleCallback && idleWindow.cancelIdleCallback) {
    const id = idleWindow.requestIdleCallback(callback, { timeout });
    return () => idleWindow.cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(callback, Math.min(timeout, 2500));
  return () => window.clearTimeout(id);
}

/**
 * Loads exactly one non-layout Adsterra format per public visit, after the
 * page is idle so prices render first: Social Bar on phones, Popunder on
 * desktop/tablet. The Popunder script only reacts to real user clicks; nothing
 * here auto-opens windows.
 */
export function AdScripts() {
  useEffect(() => {
    if (!adsEnabled()) return;
    let cancelled = false;

    const start = () => {
      if (cancelled) return;
      if (ambientAdForWidth(window.innerWidth) === "socialBar") {
        injectScript(ADSTERRA_SCRIPTS.socialBar, "social-bar");
      } else {
        injectScript(ADSTERRA_SCRIPTS.popunder, "popunder");
      }
    };

    const cancelIdle = whenIdle(start, 3500);
    return () => {
      cancelled = true;
      cancelIdle();
    };
  }, []);

  return null;
}

type SlotState = "loading" | "filled" | "empty";

const NATIVE_FILL_TIMEOUT_MS = 10000;

/**
 * One responsive Native Banner placement per public page, below the content
 * and above the footer. The script is fetched only when the slot approaches
 * the viewport, so it never delays first paint or causes layout shift. While a
 * request is in flight we reserve a compact skeleton; if the network returns no
 * fill, the slot collapses and stays hidden instead of leaving a blank box.
 */
export function NativeBanner() {
  const slotRef = useRef<HTMLDivElement | null>(null);
  const [enabled] = [adsEnabled()];
  const [status, setStatus] = useState<SlotState>("loading");

  useEffect(() => {
    if (!enabled) return;
    const slot = slotRef.current;
    if (!slot) return;
    const container = slot.querySelector<HTMLElement>(`#${ADSTERRA_NATIVE_CONTAINER_ID}`);
    if (!container) return;

    let cancelled = false;
    let loaded = false;
    let fillTimer: number | undefined;
    let mutationObserver: MutationObserver | undefined;

    const hasFill = () => {
      if (container.querySelector("iframe, img")) return true;
      if ((container.textContent ?? "").trim().length > 0) return true;
      return container.childElementCount > 0 && container.getBoundingClientRect().height > 24;
    };

    const markFilled = () => {
      if (cancelled) return;
      if (fillTimer !== undefined) {
        window.clearTimeout(fillTimer);
        fillTimer = undefined;
      }
      setStatus((current) => (current === "filled" ? current : "filled"));
    };

    const load = () => {
      if (loaded) return;
      loaded = true;
      // The Adsterra snippet requires the container div followed by its script.
      injectScript(ADSTERRA_SCRIPTS.nativeBanner, "native-banner", slot);

      if (hasFill()) {
        markFilled();
        return;
      }

      mutationObserver = new MutationObserver(() => {
        if (hasFill()) markFilled();
      });
      mutationObserver.observe(container, { childList: true, subtree: true, characterData: true, attributes: true });

      fillTimer = window.setTimeout(() => {
        fillTimer = undefined;
        if (!cancelled && !hasFill()) setStatus("empty");
      }, NATIVE_FILL_TIMEOUT_MS);
    };

    let nearViewportTimer: number | undefined;
    let intersectionObserver: IntersectionObserver | undefined;
    if (typeof IntersectionObserver === "undefined") {
      nearViewportTimer = window.setTimeout(load, 2500);
    } else {
      intersectionObserver = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            intersectionObserver?.disconnect();
            intersectionObserver = undefined;
            load();
          }
        },
        { rootMargin: "320px 0px" },
      );
      intersectionObserver.observe(slot);
    }

    return () => {
      cancelled = true;
      if (nearViewportTimer !== undefined) window.clearTimeout(nearViewportTimer);
      if (fillTimer !== undefined) window.clearTimeout(fillTimer);
      intersectionObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <aside
      className="ad-slot"
      data-ad-state={status}
      aria-label="Sponsored"
      aria-busy={status === "loading" ? true : undefined}
    >
      <div className="ad-slot-inner">
        <span className="ad-label">Sponsored</span>
        {status === "loading" ? (
          <div className="ad-skeleton" aria-hidden="true">
            <span className="ad-skeleton-line" />
            <span className="ad-skeleton-line ad-skeleton-line-short" />
          </div>
        ) : null}
        <div className="ad-native" ref={slotRef}>
          <div id={ADSTERRA_NATIVE_CONTAINER_ID} className="ad-native-container" />
        </div>
      </div>
    </aside>
  );
}
