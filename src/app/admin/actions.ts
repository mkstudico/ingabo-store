"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  authenticateAdmin,
  createSessionToken,
  requirePermission,
  SESSION_COOKIE,
  SESSION_MAX_AGE,
  writeAuditLog,
} from "@/lib/auth";
import { clientIpFromHeaders } from "@/lib/rate-limit";
import {
  checkLoginGuard,
  clearLoginFailures,
  normalizeLoginEmail,
  recordLoginFailure,
} from "@/lib/login-guard";
import { verifyPassword } from "@/lib/password";
import { confirmMfaEnrollment, resetAdminMfa, startMfaEnrollment } from "@/services/mfa-service";
import { runCollector } from "@/services/sync-service";
import {
  addMarket,
  addProductAlias,
  deleteAdminUser,
  deleteProductAlias,
  resolveQuarantine,
  reviewObservation,
  setMarketActive,
  setProductActive,
  setSourceRedistribution,
  setSourceStatus,
  updateFreshnessPolicy,
  updateObservation,
  upsertAdminUser,
} from "@/services/admin-service";

function str(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function safeReturn(formData: FormData, fallback: string): string {
  const raw = str(formData, "returnTo");
  if (raw.startsWith("/admin") && !raw.startsWith("//")) return raw;
  return fallback;
}

function withMessage(base: string, key: "notice" | "error", message: string): string {
  const [path, query = ""] = base.split("?");
  const params = new URLSearchParams(query);
  params.delete("notice");
  params.delete("error");
  params.set(key, message.slice(0, 240));
  return `${path}?${params.toString()}`;
}

async function requestIp(): Promise<string> {
  try {
    return clientIpFromHeaders(await headers());
  } catch {
    return "unknown";
  }
}

export async function loginAction(formData: FormData): Promise<void> {
  const email = str(formData, "email").trim();
  const password = str(formData, "password");
  const totpCode = str(formData, "totp");
  const ip = await requestIp();
  const normalizedEmail = normalizeLoginEmail(email);

  // In-memory brute-force gate runs before any password hash / database work.
  const guard = checkLoginGuard(normalizedEmail, ip);
  if (!guard.allowed) {
    redirect(
      `/admin/login?error=${encodeURIComponent(
        `Too many failed sign-in attempts. Try again in ${guard.retryAfterSeconds} seconds.`,
      )}`,
    );
  }

  const result = await authenticateAdmin(email, password, totpCode);
  if (!result.ok) {
    recordLoginFailure(normalizedEmail, ip);
    redirect(`/admin/login?error=${encodeURIComponent(result.reason)}`);
  }
  clearLoginFailures(normalizedEmail, ip);

  let token: string;
  try {
    token = createSessionToken({
      id: result.user.id,
      email: result.user.email,
      name: result.user.full_name,
      role: result.user.role,
    }).token;
  } catch {
    redirect(`/admin/login?error=${encodeURIComponent("ADMIN_SESSION_SECRET is not configured.")}`);
  }
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
  redirect(result.user.mfa_enabled ? "/admin" : "/admin/mfa");
}

export async function logoutAction(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
  redirect("/admin/login?notice=Signed+out");
}

export async function beginMfaAction(formData: FormData): Promise<void> {
  const returnTo = safeReturn(formData, "/admin/mfa");
  const guard = await requirePermission("mfa:enroll");
  if (!guard.ok) redirect(withMessage(returnTo, "error", guard.error));
  if (guard.ctx.user.mfa_enabled) redirect("/admin");
  // Re-authenticate with password before issuing a new TOTP secret.
  const password = str(formData, "password");
  if (!guard.ctx.user.password_hash || !verifyPassword(password, guard.ctx.user.password_hash)) {
    redirect(withMessage(returnTo, "error", "Password confirmation failed."));
  }
  const result = await startMfaEnrollment(guard.ctx);
  revalidatePath("/admin/mfa");
  if (!result.ok) redirect(withMessage(returnTo, "error", result.error));
  redirect(withMessage(returnTo, "notice", "Setup key generated. Add it to your authenticator app."));
}

export async function confirmMfaAction(formData: FormData): Promise<void> {
  const returnTo = safeReturn(formData, "/admin/mfa");
  const guard = await requirePermission("mfa:enroll");
  if (!guard.ok) redirect(withMessage(returnTo, "error", guard.error));
  const code = str(formData, "code").trim();
  const result = await confirmMfaEnrollment(guard.ctx, code);
  revalidatePath("/admin/mfa");
  if (!result.ok) redirect(withMessage(returnTo, "error", result.error));
  redirect("/admin?notice=" + encodeURIComponent("Two-factor authentication enabled."));
}

export async function resetUserMfaAction(formData: FormData): Promise<void> {
  const guard = await requirePermission("admins:manage");
  const returnTo = safeReturn(formData, "/admin/users");
  if (!guard.ok) redirect(withMessage(returnTo, "error", guard.error));
  const result = await resetAdminMfa(guard.ctx, str(formData, "id"));
  revalidatePath("/admin/users");
  if (!result.ok) redirect(withMessage(returnTo, "error", result.error));
  redirect(withMessage(returnTo, "notice", "MFA reset. The administrator must enrol again at next sign-in."));
}

export async function reviewAction(formData: FormData): Promise<void> {
  const returnTo = safeReturn(formData, "/admin/observations");
  const guard = await requirePermission("review:decide");
  if (!guard.ok) redirect(withMessage(returnTo, "error", guard.error));
  const observationId = str(formData, "observationId");
  const action = str(formData, "decision");
  const reason = str(formData, "reason");
  if (action !== "approve" && action !== "reject" && action !== "needs_review") {
    redirect(withMessage(returnTo, "error", "Unknown review decision."));
  }
  const result = await reviewObservation(guard.ctx, { observationId, action, reason });
  revalidatePath("/admin");
  revalidatePath("/admin/observations");
  revalidatePath(`/admin/observations/${observationId}`);
  if (!result.ok) redirect(withMessage(returnTo, "error", result.error));
  redirect(withMessage(returnTo, "notice", `Observation marked ${action === "approve" ? "approved" : action === "reject" ? "rejected" : "needs review"}.`));
}

export async function editObservationAction(formData: FormData): Promise<void> {
  const observationId = str(formData, "observationId");
  const returnTo = safeReturn(formData, `/admin/observations/${observationId}`);
  const guard = await requirePermission("review:decide");
  if (!guard.ok) redirect(withMessage(returnTo, "error", guard.error));
  const result = await updateObservation(guard.ctx, {
    observationId,
    price: str(formData, "price"),
    currency: str(formData, "currency"),
    unit: str(formData, "unit"),
    observationDate: str(formData, "observationDate") || null,
    effectiveFrom: str(formData, "effectiveFrom") || null,
    effectiveTo: str(formData, "effectiveTo") || null,
    productSlug: str(formData, "productSlug") || null,
    marketSlug: str(formData, "marketSlug"),
    variety: str(formData, "variety") || null,
    grade: str(formData, "grade") || null,
  });
  revalidatePath(`/admin/observations/${observationId}`);
  if (!result.ok) redirect(withMessage(returnTo, "error", result.error));
  redirect(withMessage(returnTo, "notice", "Observation updated and versioned."));
}

export async function resolveQuarantineAction(formData: FormData): Promise<void> {
  const guard = await requirePermission("review:decide");
  const returnTo = safeReturn(formData, "/admin/quarantine");
  if (!guard.ok) redirect(withMessage(returnTo, "error", guard.error));
  const id = str(formData, "id");
  const resolution = str(formData, "resolution") === "dismissed" ? "dismissed" : "resolved";
  await resolveQuarantine(guard.ctx, id, resolution);
  revalidatePath("/admin/quarantine");
  redirect(withMessage(returnTo, "notice", `Quarantine record ${resolution}.`));
}

export async function triggerSyncAction(formData: FormData): Promise<void> {
  const guard = await requirePermission("sync:trigger");
  const returnTo = safeReturn(formData, "/admin/syncs");
  if (!guard.ok) redirect(withMessage(returnTo, "error", guard.error));
  const code = str(formData, "code");
  const mode = str(formData, "mode") === "reconcile" ? "reconcile" : "daily";
  const result = await runCollector(code, { mode });
  await writeAuditLog(guard.ctx, {
    action: "sync.trigger",
    targetType: "sync_run",
    targetId: result.runId,
    details: { code, mode, status: result.status, outcome: result.outcome },
  });
  revalidatePath("/admin/syncs");
  revalidatePath("/admin");
  const summary = result.summary
    ? ` inserted ${result.summary.inserted}, updated ${result.summary.updated}, pending ${result.summary.pending}, rejected ${result.summary.rejected}.`
    : "";
  redirect(withMessage(returnTo, result.status === "failed" ? "error" : "notice", `${code}: ${result.status} (${result.outcome}).${summary}${result.error ? ` ${result.error}` : ""}`));
}

export async function sourceStatusAction(formData: FormData): Promise<void> {
  const guard = await requirePermission("sources:manage");
  const returnTo = safeReturn(formData, "/admin/providers");
  if (!guard.ok) redirect(withMessage(returnTo, "error", guard.error));
  const code = str(formData, "code");
  const status = str(formData, "status") === "paused" ? "paused" : "active";
  await setSourceStatus(guard.ctx, code, status);
  revalidatePath("/admin/providers");
  redirect(withMessage(returnTo, "notice", `Source ${code} set to ${status}.`));
}

export async function redistributionAction(formData: FormData): Promise<void> {
  const guard = await requirePermission("sources:manage");
  const returnTo = safeReturn(formData, "/admin/providers");
  if (!guard.ok) redirect(withMessage(returnTo, "error", guard.error));
  const code = str(formData, "code");
  const approved = str(formData, "approved") === "true";
  await setSourceRedistribution(guard.ctx, code, approved);
  revalidatePath("/admin/providers");
  redirect(withMessage(returnTo, "notice", `Redistribution approval for ${code} set to ${approved ? "approved" : "not approved"}.`));
}

export async function freshnessAction(formData: FormData): Promise<void> {
  const guard = await requirePermission("sources:manage");
  const returnTo = safeReturn(formData, "/admin/freshness");
  if (!guard.ok) redirect(withMessage(returnTo, "error", guard.error));
  const id = str(formData, "id");
  const mode = str(formData, "mode");
  const maxAgeRaw = str(formData, "maxAgeDays");
  const maxAgeDays = maxAgeRaw.trim() ? Number(maxAgeRaw) : null;
  if (maxAgeDays !== null && (!Number.isFinite(maxAgeDays) || maxAgeDays < 0)) {
    redirect(withMessage(returnTo, "error", "Max age days must be a positive number or blank."));
  }
  await updateFreshnessPolicy(guard.ctx, { id, mode, maxAgeDays, notes: str(formData, "notes") });
  revalidatePath("/admin/freshness");
  redirect(withMessage(returnTo, "notice", "Freshness policy updated."));
}

export async function addAliasAction(formData: FormData): Promise<void> {
  const guard = await requirePermission("catalogue:write");
  const returnTo = safeReturn(formData, "/admin/catalogue");
  if (!guard.ok) redirect(withMessage(returnTo, "error", guard.error));
  const result = await addProductAlias(guard.ctx, {
    productSlug: str(formData, "productSlug"),
    sourceCode: str(formData, "sourceCode"),
    sourceProductId: str(formData, "sourceProductId") || null,
    sourceProductName: str(formData, "sourceProductName"),
    variety: str(formData, "variety") || null,
  });
  revalidatePath("/admin/catalogue");
  if (!result.ok) redirect(withMessage(returnTo, "error", result.error));
  redirect(withMessage(returnTo, "notice", "Alias saved."));
}

export async function deleteAliasAction(formData: FormData): Promise<void> {
  const guard = await requirePermission("catalogue:write");
  const returnTo = safeReturn(formData, "/admin/catalogue");
  if (!guard.ok) redirect(withMessage(returnTo, "error", guard.error));
  await deleteProductAlias(guard.ctx, str(formData, "id"));
  revalidatePath("/admin/catalogue");
  redirect(withMessage(returnTo, "notice", "Alias removed."));
}

export async function toggleProductAction(formData: FormData): Promise<void> {
  const guard = await requirePermission("catalogue:write");
  const returnTo = safeReturn(formData, "/admin/catalogue");
  if (!guard.ok) redirect(withMessage(returnTo, "error", guard.error));
  const active = str(formData, "active") === "true";
  await setProductActive(guard.ctx, str(formData, "slug"), active);
  revalidatePath("/admin/catalogue");
  redirect(withMessage(returnTo, "notice", `Product ${active ? "activated" : "deactivated"}.`));
}

export async function addMarketAction(formData: FormData): Promise<void> {
  const guard = await requirePermission("catalogue:write");
  const returnTo = safeReturn(formData, "/admin/markets");
  if (!guard.ok) redirect(withMessage(returnTo, "error", guard.error));
  const result = await addMarket(guard.ctx, {
    name: str(formData, "name"),
    slug: str(formData, "slug"),
    district: str(formData, "district") || null,
    province: str(formData, "province") || null,
  });
  revalidatePath("/admin/markets");
  if (!result.ok) redirect(withMessage(returnTo, "error", result.error));
  redirect(withMessage(returnTo, "notice", "Market saved."));
}

export async function toggleMarketAction(formData: FormData): Promise<void> {
  const guard = await requirePermission("catalogue:write");
  const returnTo = safeReturn(formData, "/admin/markets");
  if (!guard.ok) redirect(withMessage(returnTo, "error", guard.error));
  const active = str(formData, "active") === "true";
  await setMarketActive(guard.ctx, str(formData, "slug"), active);
  revalidatePath("/admin/markets");
  redirect(withMessage(returnTo, "notice", `Market ${active ? "activated" : "deactivated"}.`));
}

export async function upsertUserAction(formData: FormData): Promise<void> {
  const guard = await requirePermission("admins:manage");
  const returnTo = safeReturn(formData, "/admin/users");
  if (!guard.ok) redirect(withMessage(returnTo, "error", guard.error));
  const password = str(formData, "password");
  const result = await upsertAdminUser(guard.ctx, {
    id: str(formData, "id") || null,
    email: str(formData, "email"),
    fullName: str(formData, "fullName") || null,
    role: str(formData, "role"),
    active: str(formData, "active") === "true",
    password: password ? password : null,
  });
  revalidatePath("/admin/users");
  if (!result.ok) redirect(withMessage(returnTo, "error", result.error));
  redirect(withMessage(returnTo, "notice", "Admin user saved."));
}

export async function deleteUserAction(formData: FormData): Promise<void> {
  const guard = await requirePermission("admins:manage");
  const returnTo = safeReturn(formData, "/admin/users");
  if (!guard.ok) redirect(withMessage(returnTo, "error", guard.error));
  const result = await deleteAdminUser(guard.ctx, str(formData, "id"));
  revalidatePath("/admin/users");
  if (!result.ok) redirect(withMessage(returnTo, "error", result.error));
  redirect(withMessage(returnTo, "notice", "Admin user deleted."));
}
