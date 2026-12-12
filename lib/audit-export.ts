export const AUDIT_ACTION_LABELS: Record<string, string> = {
  PAYMENT_RECORDED: "Payment recorded",
  PAYMENT_REVERSED: "Payment reversed",
  CHECK_IN: "Guest checked in",
  CHECK_OUT: "Guest checked out",
  CHECK_OUT_WITH_BALANCE: "Checked out with a balance",
  STAFF_ADDED: "Staff added",
  STAFF_UPDATED: "Staff updated",
  STAFF_REMOVED: "Staff removed",
  STAFF_INVITATION_CREATED: "Staff invitation sent",
  STAFF_INVITATION_ACCEPTED: "Staff invitation accepted",
  STAFF_INVITATION_DECLINED: "Staff invitation declined",
  STAFF_INVITATION_REVOKED: "Staff invitation revoked",
  STAFF_MEMBERSHIP_SUSPENDED: "Staff membership suspended",
  STAFF_MEMBERSHIP_REMOVED: "Staff membership removed",
  HOTEL_SETTINGS_UPDATED: "Hotel settings changed",
  HOTEL_LOGO_UPLOADED: "Hotel logo uploaded",
  SUBSCRIPTION_UPDATED: "Subscription changed",
  SUBSCRIPTION_DATA_EXPORTED: "Subscription data exported",
  AUDIT_TRAIL_EXPORTED: "Audit trail exported",
  GUEST_UPDATED: "Guest profile updated",
  GUEST_ARCHIVED: "Guest archived",
  GUEST_RESTORED: "Guest restored",
  GUEST_DIRECTORY_EXPORTED: "Guest directory exported",
  INVITATION_SENT: "Invitation sent",
  PROFILE_UPDATED: "Profile updated",
  PASSWORD_CHANGED: "Password changed",
  PASSWORD_RESET_COMPLETED: "Password reset completed",
};

export function getAuditActionLabel(action: string): string {
  return (
    AUDIT_ACTION_LABELS[action] ??
    action
      .toLowerCase()
      .split("_")
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" ")
  );
}

export function summariseAuditMetadata(
  metadata: Record<string, unknown> | null | undefined
): string {
  const meta = metadata ?? {};
  const parts: string[] = [];
  if (typeof meta.amount === "number") {
    parts.push(`Amount ${Number(meta.amount).toLocaleString()} (currency unverified)`);
  }
  if (typeof meta.reference === "string" && meta.reference) parts.push(`ref ${meta.reference}`);
  if (typeof meta.email === "string" && meta.email) parts.push(meta.email);
  if (typeof meta.role === "string" && meta.role) {
    parts.push(String(meta.role).replace(/_/g, " ").toLowerCase());
  }
  if (typeof meta.planId === "string" && meta.planId) parts.push(`plan ${meta.planId}`);
  if (typeof meta.method === "string" && meta.method) {
    parts.push(`via ${meta.method.replace(/_/g, " ").toLowerCase()}`);
  }
  if (typeof meta.format === "string" && meta.format) {
    parts.push(`format ${meta.format.toUpperCase()}`);
  }
  if (typeof meta.exportedCount === "number") parts.push(`${meta.exportedCount} records`);
  if (Array.isArray(meta.changedFields) && meta.changedFields.length > 0) {
    const fields = meta.changedFields.filter((field): field is string => typeof field === "string" && field.length > 0);
    if (fields.length > 0) parts.push(`updated ${fields.join(", ")}`);
  }
  if (typeof meta.reason === "string" && meta.reason) parts.push(meta.reason);
  return parts.join(" · ");
}

/**
 * Neutralize spreadsheet formula injection (=, +, -, @, tab, CR) before RFC-4180 CSV quoting.
 * Finite numeric literals stay unprefixed so numbers remain sortable/summable.
 */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  let text = typeof value === "object" ? JSON.stringify(value) : String(value);
  text = text.replace(/\r\n|\r|\n/g, " ");
  if (/^[\s\u0000-\u001f]*[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text) || text.startsWith("'") || text !== text.trim()) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export type AuditCsvRow = {
  createdAt: string | Date;
  action: string;
  actorName: string;
  actorEmail: string | null;
  entity: string;
  entityId: string | null;
  ipAddress: string | null;
  metadata: Record<string, unknown> | null;
};

export function buildAuditTrailCsv(rows: AuditCsvRow[]): string {
  const header = [
    "Timestamp (ISO)",
    "Action",
    "Action Label",
    "Actor Name",
    "Actor Email",
    "Entity",
    "Entity ID",
    "IP Address",
    "Details",
  ].join(",");

  const lines = rows.map((row) => {
    const iso =
      row.createdAt instanceof Date
        ? row.createdAt.toISOString()
        : new Date(row.createdAt).toISOString();
    return [
      csvCell(iso),
      csvCell(row.action),
      csvCell(getAuditActionLabel(row.action)),
      csvCell(row.actorName),
      csvCell(row.actorEmail ?? ""),
      csvCell(row.entity),
      csvCell(row.entityId ?? ""),
      csvCell(row.ipAddress ?? ""),
      csvCell(summariseAuditMetadata(row.metadata) || ""),
    ].join(",");
  });

  return [header, ...lines].join("\r\n");
}
