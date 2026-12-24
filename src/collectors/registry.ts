import type { ProviderAdapter } from "./types";
import { tangabidAdapter } from "./tangabid";
import { hapiAdapter } from "./hapi";
import { faostatAdapter } from "./faostat";
import { worldBankAdapter } from "./worldbank";
import { ruraAdapter } from "./rura";
import { nisrAdapter } from "./nisr";
import { esokoAdapter } from "./esoko";

/** Provider codes run by the daily automation, in execution order. */
export const PROVIDER_CODES = [
  "tangabid",
  "hapi",
  "faostat",
  "worldbank",
  "rura",
  "nisr",
  "esoko",
] as const;

export type ProviderCode = (typeof PROVIDER_CODES)[number];

const ADAPTERS: Record<ProviderCode, ProviderAdapter> = {
  tangabid: tangabidAdapter,
  hapi: hapiAdapter,
  faostat: faostatAdapter,
  worldbank: worldBankAdapter,
  rura: ruraAdapter,
  nisr: nisrAdapter,
  esoko: esokoAdapter,
};

export function isProviderCode(code: string): code is ProviderCode {
  return (PROVIDER_CODES as readonly string[]).includes(code);
}

export function getAdapter(code: string): ProviderAdapter {
  if (!isProviderCode(code)) {
    throw new Error(`Unknown provider "${code}". Valid providers: ${PROVIDER_CODES.join(", ")}`);
  }
  return ADAPTERS[code];
}

export function listAdapters(): ProviderAdapter[] {
  return PROVIDER_CODES.map((code) => ADAPTERS[code]);
}
