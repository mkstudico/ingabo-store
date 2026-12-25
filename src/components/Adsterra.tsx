"use client";

import { useEffect, useRef } from "react";
import { ADSTERRA_NATIVE_CONTAINER_ID, ADSTERRA_SCRIPTS, adsEnabled } from "@/lib/ads";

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
 * Loads the non-layout Adsterra formats (Social Bar + Popunder) once per
 * public visit, after the page is idle so prices render first. The Popunder
 * script only reacts to real user clicks; nothing here auto-opens windows.
 */
export function AdScripts() {
  useEffect(() => {
    if (!adsEnabled()) return;
    let cancelled = false;
    let cancelIdle: (() => void) | null = null;

    const start = () => {
      if (cancelled) return;
      injectScript(ADSTERRA_SCRIPTS.socialBar, "social-bar");
      injectScript(ADSTERRA_SCRIPTS.popunder, "popunder");
    };

    cancelIdle = whenIdle(start, 3500);
    return () => {
      cancelled = true;
      cancelIdle?.();
    };
  }, []);

  return null;
}

/**
 * One responsive Native Banner placement per public page, below the content
 * and above the footer. The script is fetched only when the slot approaches
 * the viewport, so it never delays the first paint or causes layout shift.
 */
export function NativeBanner() {
  const slotRef = useRef<HTMLDivElement | null>(null);
  const [enabled] = [adsEnabled()];

  useEffect(() => {
    if (!enabled) return;
    const slot = slotRef.current;
    if (!slot) return;

    let loaded = false;
    const load = () => {
      if (loaded) return;
      loaded = true;
      // The Adsterra snippet requires the container div followed by its script.
      injectScript(ADSTERRA_SCRIPTS.nativeBanner, "native-banner", slot);
    };

    if (typeof IntersectionObserver === "undefined") {
      const timer = window.setTimeout(load, 2500);
      return () => window.clearTimeout(timer);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          load();
        }
      },
      { rootMargin: "320px 0px" },
    );
    observer.observe(slot);
    return () => observer.disconnect();
  }, [enabled]);

  if (!enabled) return null;

  return (
    <aside className="ad-slot" aria-label="Sponsored">
      <div className="ad-slot-inner">
        <span className="ad-label">Sponsored</span>
        <div className="ad-native" ref={slotRef}>
          <div id={ADSTERRA_NATIVE_CONTAINER_ID} className="ad-native-container" />
        </div>
      </div>
    </aside>
  );
}
