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

/** Ads are on by default; set NEXT_PUBLIC_ADS_ENABLED=false to turn them off. */
export function adsEnabled(): boolean {
  return process.env.NEXT_PUBLIC_ADS_ENABLED?.trim().toLowerCase() !== "false";
}

/** Domains the Adsterra scripts contact for creatives, beacons and frames. */
export const AD_NETWORK_HOSTS = [
  "https://bauval.org",
  "https://*.bauval.org",
  "https://abscloud.org",
  "https://*.abscloud.org",
  "https://cloudvideosa.com",
  "https://*.cloudvideosa.com",
] as const;
