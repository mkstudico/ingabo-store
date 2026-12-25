/**
 * Adsterra inventory configuration for the public site only.
 * Admin routes never render these. Keep scripts lazy/delayed so they do not
 * compete with the price board for bandwidth or main-thread time.
 */

export const ADSTERRA_SCRIPTS = {
  /** Social Bar — floating bar; strongest on phones. */
  socialBar: "https://bauval.org/14/1101c8d2c7f81d266bd2fddf7b4d07f7",
  /** Popunder — fires on intentional clicks; strongest on desktop. */
  popunder: "https://abscloud.org/1/26a2b67e2ac619154f0a8b02e4f2c9c3",
  /** Native Banner — responsive in-content unit (one per page). */
  nativeBanner: "https://bauval.org/21/06dcec02f4f9d4421b31e09f31d17fb3",
} as const;

export const ADSTERRA_NATIVE_CONTAINER_ID = "container-06dcec02f4f9d4421b31e09f31d17fb3";

/** Below this viewport width (px) the ambient format is the phone-first Social Bar. */
export const AMBIENT_AD_MOBILE_MAX_WIDTH = 767;

export type AmbientAdKind = "socialBar" | "popunder";

/**
 * Pick one non-layout format per visit so the site is never over-populated:
 * phones get the Social Bar, larger screens get the Popunder. The in-content
 * Native Banner is separate and renders at most once per page on both.
 */
export function ambientAdForWidth(width: number): AmbientAdKind {
  return width <= AMBIENT_AD_MOBILE_MAX_WIDTH ? "socialBar" : "popunder";
}

/** Ads are on by default; set NEXT_PUBLIC_ADS_ENABLED=false to turn them off. */
export function adsEnabled(): boolean {
  return process.env.NEXT_PUBLIC_ADS_ENABLED?.trim().toLowerCase() !== "false";
}

/**
 * Domains the Adsterra scripts and creatives contact for scripts, images,
 * beacons and XHR. Built from live network traces of the three units above
 * (including their embed CDNs and analytics beacons); keep this list in sync
 * with `AD_NETWORK_HOSTS` when adding formats.
 */
export const AD_NETWORK_HOSTS = [
  "https://bauval.org",
  "https://*.bauval.org",
  "https://abscloud.org",
  "https://*.abscloud.org",
  "https://cloudvideosa.com",
  "https://*.cloudvideosa.com",
  "https://araplhn.org",
  "https://*.araplhn.org",
  "https://nresystems.com",
  "https://*.nresystems.com",
  "https://show-sb.com",
  "https://*.show-sb.com",
  "https://bittenjuxtaposition.com",
  "https://*.bittenjuxtaposition.com",
  "https://storageimagedisplay.com",
  "https://*.storageimagedisplay.com",
] as const;

/** Ad templates inject a Roboto stylesheet; allow it on public pages only. */
export const AD_FONT_STYLE_HOSTS = ["https://fonts.googleapis.com"] as const;
export const AD_FONT_FILE_HOSTS = ["https://fonts.gstatic.com"] as const;
