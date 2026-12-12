"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Link2, Mail, X } from "lucide-react";
import { buildStaffInvitationSharePack } from "@/lib/staff-invite-share";

export type ShareableStaffInvite = {
  id: string;
  name: string;
  email: string;
  role: string;
  department: string | null;
};

async function writeToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand check when permission is restricted.
    }
  }
  if (typeof document !== "undefined" && typeof document.execCommand === "function") {
    const helper = document.createElement("textarea");
    helper.value = text;
    helper.setAttribute("readonly", "");
    helper.style.position = "fixed";
    helper.style.left = "-9999px";
    document.body.appendChild(helper);
    helper.select();
    try {
      return document.execCommand("copy") === true;
    } catch {
      return false;
    } finally {
      document.body.removeChild(helper);
    }
  }
  return false;
}

export default function StaffInviteShareModal({
  member,
  hotelName,
  onClose,
}: {
  member: ShareableStaffInvite;
  hotelName?: string | null;
  onClose: () => void;
}) {
  const [origin, setOrigin] = useState<string | null>(null);
  const [copiedTarget, setCopiedTarget] = useState<"link" | "message" | null>(null);
  const [clipboardError, setClipboardError] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, [onClose]);

  const pack = useMemo(
    () =>
      buildStaffInvitationSharePack({
        staffName: member.name,
        staffEmail: member.email,
        role: member.role,
        department: member.department,
        hotelName,
        origin,
      }),
    [member.name, member.email, member.role, member.department, hotelName, origin]
  );

  async function handleCopy(target: "link" | "message", text: string) {
    setClipboardError(null);
    const ok = await writeToClipboard(text);
    if (!ok) {
      setCopiedTarget(null);
      setClipboardError("Clipboard access is restricted here. Select and copy the text directly from the field above.");
      return;
    }
    setCopiedTarget(target);
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => {
      setCopiedTarget(null);
    }, 2500);
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-navy/45 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="staff-invite-share-title"
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-card border border-border bg-surface p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
          <div className="min-w-0">
            <h2 id="staff-invite-share-title" className="text-lg font-bold text-navy">
              Share Staff Invitation
            </h2>
            <p className="mt-1 text-xs text-text-secondary">
              {[pack.recipientName, pack.roleLabel, pack.departmentLabel, pack.hotelLabel]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close share invitation"
            onClick={onClose}
            className="rounded-lg p-2 text-text-secondary hover:bg-surface-secondary hover:text-text-primary transition-colors shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <p className="rounded-control border border-border bg-bg/70 px-3.5 py-2.5 text-xs leading-relaxed text-text-secondary">
            Invitation delivery is manual. Share the workspace link or copy the message below so they can sign in and accept access within 7 days.
          </p>

          <div>
            <label htmlFor="invite-workspace-link" className="block text-xs font-medium text-text-secondary mb-1.5">
              Workspace Acceptance Link
            </label>
            <div className="flex items-center gap-2">
              <input
                id="invite-workspace-link"
                type="text"
                readOnly
                value={pack.acceptUrl}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full min-w-0 rounded-control border border-border bg-bg px-3 py-2 text-xs font-mono tabular-nums text-text-primary"
              />
              <button
                type="button"
                onClick={() => void handleCopy("link", pack.acceptUrl)}
                className="btn-secondary whitespace-nowrap shrink-0 text-xs px-3 py-2"
              >
                {copiedTarget === "link" ? <Check size={14} className="text-success" /> : <Link2 size={14} />}
                {copiedTarget === "link" ? "Copied link" : "Copy link"}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="invite-share-message" className="block text-xs font-medium text-text-secondary mb-1.5">
              Ready-to-Send Message
            </label>
            <textarea
              id="invite-share-message"
              readOnly
              rows={7}
              value={pack.message}
              onFocus={(e) => e.currentTarget.select()}
              className="w-full rounded-control border border-border bg-bg px-3 py-2.5 text-xs leading-relaxed text-text-primary"
            />
          </div>

          {copiedTarget && (
            <p role="status" aria-live="polite" className="flex items-center gap-1.5 text-xs font-medium text-success">
              <Check size={14} />
              {copiedTarget === "link" ? "Workspace link copied to clipboard." : "Invitation message copied to clipboard."}
            </p>
          )}

          {clipboardError && (
            <p role="alert" className="rounded-control border border-danger/20 bg-danger/10 px-3 py-2 text-xs text-danger">
              {clipboardError}
            </p>
          )}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5 border-t border-border pt-4">
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary whitespace-nowrap shrink-0"
          >
            Done
          </button>
          {pack.mailtoHref && (
            <a
              href={pack.mailtoHref}
              className="btn-secondary whitespace-nowrap shrink-0"
            >
              <Mail size={15} /> Open email app
            </a>
          )}
          <button
            type="button"
            onClick={() => void handleCopy("message", pack.message)}
            className="btn-primary whitespace-nowrap shrink-0"
          >
            {copiedTarget === "message" ? <Check size={15} /> : <Copy size={15} />}
            {copiedTarget === "message" ? "Copied message" : "Copy invite message"}
          </button>
        </div>
      </div>
    </div>
  );
}
