import { SEMANTIC, NEUTRAL } from "@/styles/accents";

// Words, colours and sizes for the audit log (AuditLogDays and both audit pages).

/** How many entries a page holds; the first is the default. */
export const AUDIT_PAGE_SIZES = [30, 50, 100, 200];

/** One entry as a list sends it (the before/after JSON is fetched only for the one opened). */
export interface AuditLogEntry {
  auditLogId: string; createdAt: string; actionType: string; moduleName: string; tableName?: string | null;
  ipAddress?: string | null; deviceInfo?: string | null; userId: string; user?: { firstName: string; lastName: string };
}

/** Plain-language labels - an admin should not have to decode SCREAMING_CASE. */
const ACTION_LABEL: Record<string, string> = {
  CREATE: "Created",
  UPDATE: "Updated",
  DELETE: "Deleted",
  STATUS_CHANGE: "Status changed",
  LOGIN: "Signed in",
  LOGOUT: "Signed out",
  LOGIN_FAILED: "Failed sign-in",
  PASSWORD_CHANGE: "Password changed",
  VIEW: "Opened",
  EXPORT: "Exported",
};

/**
 * Colour by what the action means, not by how it is spelled. The old version
 * knew only CREATE/UPDATE/DELETE, so every sign-in and every failed sign-in
 * rendered in the same flat grey as an unrecognised value.
 */
const ACTION_TONE: Record<string, string> = {
  CREATE: SEMANTIC.success,
  UPDATE: SEMANTIC.info,
  DELETE: SEMANTIC.danger,
  STATUS_CHANGE: SEMANTIC.warning,
  LOGIN: NEUTRAL.muted,
  LOGOUT: NEUTRAL.muted,
  LOGIN_FAILED: SEMANTIC.danger,
  PASSWORD_CHANGE: SEMANTIC.warning,
  VIEW: NEUTRAL.muted,
  EXPORT: SEMANTIC.warning,
};

export const toneOf = (action: string) => ACTION_TONE[action] ?? NEUTRAL.muted;
export const labelOf = (action: string) => ACTION_LABEL[action] ?? action;
export const whoOf = (log: AuditLogEntry) => (log.user ? `${log.user.firstName} ${log.user.lastName}` : log.userId);
