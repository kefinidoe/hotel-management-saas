"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, Printer, X } from "lucide-react";
import { PRODUCT_NAME } from "@/lib/brand";
import { downloadFolioStatementPdf } from "@/lib/receipt-pdf";
import StatusBadge from "@/components/ui/StatusBadge";
import Decimal from "decimal.js";
import { ApiRequestError, apiErrorMessage, requestJson, responseErrorMessage } from "@/lib/client-api";
import ClosedFolioCorrection from "@/components/frontdesk/ClosedFolioCorrection";
import { useDurableMutation } from "@/components/recovery/DurableMutationProvider";

type FolioDetail = {
  id: string;
  guestName: string;
  isClosed: boolean;
  financialFingerprint?: string;
  settlementAudit?: { events: { id: string; paymentId: string | null; actorId: string | null; createdAt: string; reason: string | null }[]; truncated: boolean } | null;
  items: {
    id: string;
    description: string;
    type?: string;
    createdAt?: string;
    quantity: number;
    unitPrice: number;
    total: number;
  }[];
  payments: {
    id: string;
    amount: number;
    status?: string;
    reversalOfId?: string | null;
    reversalReason?: string | null;
    recordedById?: string;
    method: string;
    reference: string | null;
    createdAt: string;
  }[];
  required: number;
  paid: number;
  balance: number;
};

type CheckoutReview = { revision: string; folios: { id: string; isClosed: boolean; balance: number; financialFingerprint: string }[] };
function parseCheckoutReview(value: unknown): CheckoutReview | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  if (typeof data.revision !== "string" || !/^(0|[1-9]\d{0,18})$/.test(data.revision) || BigInt(data.revision) > 9223372036854775807n || !Array.isArray(data.folios) || data.folios.length === 0) return null;
  const folios: CheckoutReview["folios"] = [];
  for (const item of data.folios) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" || !row.id || typeof row.isClosed !== "boolean" || typeof row.balance !== "string" || row.balance.length > 24 || !/^-?\d+(?:\.\d{1,2})?$/.test(row.balance) || !Number.isFinite(Number(row.balance)) || new Decimal(row.balance).abs().gt("99999999.99") || typeof row.fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(row.fingerprint)) return null;
    folios.push({ id: row.id, isClosed: row.isClosed, balance: Number(row.balance), financialFingerprint: row.fingerprint });
  }
  if (new Set(folios.map(f => f.id)).size !== folios.length) return null;
  return { revision: data.revision, folios };
}

type PaymentMethod = { id: string; name: string };
type PaymentPayload = {
  folioId: string;
  paymentMethodId: string;
  amount: number;
  reference: string;
  closedFolioSettlement?: { reason: string };
};
type PendingPaymentAttempt = {
  /** null marks a legacy or malformed tenant association; it must never be retried. */
  hotelId: string | null;
  /** Older saved attempts have no trustworthy actor and require manual verification. */
  actorId: string | null;
  key: string;
  payload: PaymentPayload;
  outcome: "uncertain" | "confirmed";
  confirmedPaymentId?: string;
};

function pendingPaymentStorageKey(folioId: string) {
  return `hotel-flow:pending-folio-payment:v1:${folioId}`;
}

function readPendingPaymentAttempt(folioId: string): PendingPaymentAttempt | null | "blocked" {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(pendingPaymentStorageKey(folioId));
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return "blocked";
    const candidate = value as Record<string, unknown>;
    const payloadValue = candidate.payload;
    if (!payloadValue || typeof payloadValue !== "object" || Array.isArray(payloadValue)) return "blocked";
    const payload = payloadValue as Record<string, unknown>;
    if (
      typeof candidate.key !== "string" || candidate.key.length < 4 || candidate.key.length > 128 ||
      (candidate.outcome !== "uncertain" && candidate.outcome !== "confirmed") ||
      payload.folioId !== folioId || typeof payload.paymentMethodId !== "string" ||
      typeof payload.reference !== "string" || typeof payload.amount !== "number" ||
      !Number.isFinite(payload.amount) || payload.amount <= 0 ||
      (payload.closedFolioSettlement !== undefined && (
        !payload.closedFolioSettlement || typeof payload.closedFolioSettlement !== "object" ||
        typeof (payload.closedFolioSettlement as Record<string, unknown>).reason !== "string" ||
        ((payload.closedFolioSettlement as Record<string, string>).reason.trim().length < 5)
      ))
    ) return "blocked";

    const hotelId = typeof candidate.hotelId === "string" && candidate.hotelId.trim()
      ? candidate.hotelId
      : null;
    return {
      hotelId,
      actorId: typeof candidate.actorId === "string" && candidate.actorId.trim() ? candidate.actorId : null,
      key: candidate.key,
      payload: {
        folioId,
        paymentMethodId: payload.paymentMethodId,
        amount: payload.amount,
        reference: payload.reference,
        ...(payload.closedFolioSettlement !== undefined ? { closedFolioSettlement: { reason: (payload.closedFolioSettlement as { reason: string }).reason } } : {}),
      },
      // Older confirmed records lack a verifiable payment ID. Preserve them as
      // uncertain and require the exact idempotent replay before clearing.
      outcome: candidate.outcome === "confirmed" && !(typeof candidate.confirmedPaymentId === "string" && candidate.confirmedPaymentId.length > 0 && candidate.confirmedPaymentId.length <= 200) ? "uncertain" : candidate.outcome,
      ...(typeof candidate.confirmedPaymentId === "string" && candidate.confirmedPaymentId.length > 0 && candidate.confirmedPaymentId.length <= 200 ? { confirmedPaymentId: candidate.confirmedPaymentId } : {}),
    };
  } catch {
    return "blocked";
  }
}

function isFolioDetail(value: unknown): value is FolioDetail {
  if (!value || typeof value !== "object") return false;
  const folio = value as Partial<FolioDetail>;
  const audit = folio.settlementAudit;
  if (audit != null && (!Array.isArray(audit.events) || typeof audit.truncated !== "boolean" || !audit.events.every(event => event && typeof event.id === "string" && (event.paymentId === null || typeof event.paymentId === "string") && (event.actorId === null || typeof event.actorId === "string") && typeof event.createdAt === "string" && !Number.isNaN(Date.parse(event.createdAt)) && (event.reason === null || typeof event.reason === "string")))) return false;
  return (
    typeof folio.id === "string" && typeof folio.guestName === "string" &&
    typeof folio.isClosed === "boolean" && Array.isArray(folio.items) &&
    Array.isArray(folio.payments) && Number.isFinite(folio.required) &&
    Number.isFinite(folio.paid) && Number.isFinite(folio.balance)
  );
}

function isPaymentResult(value: unknown): value is { id: string; required: number; paid: number; balance: number } {
  if (!value || typeof value !== "object") return false;
  const payment = value as Record<string, unknown>;
  return typeof payment.id === "string" && payment.id.length > 0 &&
    Number.isFinite(payment.required) && Number.isFinite(payment.paid) && Number.isFinite(payment.balance);
}

function money(value: number) {
  return `${value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function FolioModal({
  currency = "currency unavailable",
  hotelName,
  reservationCode,
  roomNumbers,
  activeTenantId,
  activeUserId,
  folioId,
  reservationId,
  folioSummaries,
  canCheckout,
  canOverrideBalance,
  financialRevisionsEnabled = false,
  onClose,
  onDone,
}: {
  currency?: string;
  hotelName?: string;
  reservationCode?: string | null;
  roomNumbers?: string | null;
  activeTenantId: string;
  activeUserId: string;
  folioId: string;
  reservationId: string;
  folioSummaries?: { id: string; isClosed: boolean; balance: number; financialFingerprint?: string }[];
  canCheckout: boolean;
  canOverrideBalance: boolean;
  financialRevisionsEnabled?: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [folio, setFolio] = useState<FolioDetail | null>(null);
  const [knownGuestName, setKnownGuestName] = useState<string | null>(null);
  const [submittingNewPayment, setSubmittingNewPayment] = useState(false);
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [methodId, setMethodId] = useState("");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const [settlementReason, setSettlementReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [paymentNotice, setPaymentNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [loadingFolio, setLoadingFolio] = useState(true);
  const [folioLoadAttempt, setFolioLoadAttempt] = useState(0);
  const [pendingAttempt, setPendingAttempt] = useState<PendingPaymentAttempt | null>(null);
  const checkoutRecovery = useDurableMutation();
  const [pendingReadyForFolioId, setPendingReadyForFolioId] = useState<string | null>(null);
  const [pendingStorageBlocked, setPendingStorageBlocked] = useState(false);
  const pendingStorageBlockedRef = useRef(false);
  const [revisionReview, setRevisionReview] = useState<{ folio: FolioDetail; value: CheckoutReview } | null>(null);
  const [revisionError, setRevisionError] = useState(false);
  const [revisionReviewAttempt, setRevisionReviewAttempt] = useState(0);
  const pendingAttemptRef = useRef<PendingPaymentAttempt | null>(null);
  const operationInFlightRef = useRef(false);
  const retryConfirmedRefreshRef = useRef<() => Promise<void>>(async () => {});
  const currentContext = useRef({ hotelId: activeTenantId, actorId: activeUserId, folioId });
  currentContext.current = { hotelId: activeTenantId, actorId: activeUserId, folioId };
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  function contextIsCurrent() {
    return mounted.current && currentContext.current.hotelId === activeTenantId && currentContext.current.actorId === activeUserId && currentContext.current.folioId === folioId;
  }


  function storePendingAttempt(attempt: PendingPaymentAttempt | null): boolean {
    try {
      if (attempt) {
        window.sessionStorage.setItem(pendingPaymentStorageKey(folioId), JSON.stringify(attempt));
      } else {
        window.sessionStorage.removeItem(pendingPaymentStorageKey(folioId));
      }
      pendingAttemptRef.current = attempt;
      setPendingAttempt(attempt);
      return true;
    } catch {
      // The caller must not start a new payment unless its exact attempt was saved.
      return false;
    }
  }

  const readOptions = useMemo(() => ({ cache: "no-store" as const, headers: { "X-Expected-Hotel-Id": activeTenantId, "X-Expected-Actor-Id": activeUserId } }), [activeTenantId, activeUserId]);

  const fetchFolio = useCallback(async (): Promise<FolioDetail> => {
    const data = await requestJson<unknown>(`/api/folios/${encodeURIComponent(folioId)}`, readOptions);
    if (!isFolioDetail(data) || data.id !== folioId) throw new Error("The server returned an invalid folio response.");
    return data;
  }, [folioId, readOptions]);

  async function loadFolio() {
    const data = await fetchFolio();
    if (!contextIsCurrent()) throw new Error("Folio context changed.");
    setFolio(data);
    setKnownGuestName(data.guestName);
    setAmount(data.balance > 0 ? String(data.balance) : "");
    return data;
  }

  async function refreshConfirmedPayment(attempt: PendingPaymentAttempt) {
    if ((attempt.hotelId !== activeTenantId || attempt.actorId !== activeUserId)) {
      setFolio(null);
      setPaymentNotice("A saved payment belongs to another or unknown hotel or user and was preserved.");
      setError("Switch back to the original hotel and user to refresh this confirmed payment. No recovery record was cleared.");
      setLoadingFolio(false);
      return null;
    }
    setLoadingFolio(true);
    setFolio(null); // Never present the pre-payment balance as current.
    setError(null);
    try {
      const refreshed = await fetchFolio();
      if (!contextIsCurrent()) return null;
      // A successful POST is not proof that an unrelated or stale read includes
      // the recorded payment. Keep the recovery record until it is visible.
      if (!attempt.confirmedPaymentId || !refreshed.payments.some(payment => payment.id === attempt.confirmedPaymentId && payment.status === "COMPLETED" && payment.recordedById === attempt.actorId && payment.amount === attempt.payload.amount)) throw new Error("Recorded payment not visible in refreshed folio.");
      setFolio(refreshed);
      setKnownGuestName(refreshed.guestName);
      setAmount(refreshed.balance > 0 ? String(refreshed.balance) : "");
      if (!storePendingAttempt(null)) throw new Error("Payment recovery record could not be cleared.");
      setReference("");
      setPaymentNotice("Payment recorded. The folio has been refreshed.");
      setLoadingFolio(false);
      onDone();

      if (methods.length === 0) {
        try {
          const methodsData = await requestJson<unknown>("/api/payment-methods", readOptions);
          if (!Array.isArray(methodsData) || !methodsData.every((method) =>
            method && typeof method === "object" && typeof (method as PaymentMethod).id === "string" && typeof (method as PaymentMethod).name === "string"
          )) throw new Error("The server returned an invalid payment-method list.");
          setMethods(methodsData as PaymentMethod[]);
          setMethodId((methodsData[0] as PaymentMethod | undefined)?.id ?? "");
        } catch {
          setError("Payment recorded and folio refreshed, but payment methods could not be loaded. Reopen the folio before recording another payment.");
        }
      }
      return;
    } catch {
      if (!contextIsCurrent()) return null;
      // Keep the confirmed attempt and its key until the folio can be refreshed.
      storePendingAttempt({ ...attempt, outcome: "confirmed" });
      setPaymentNotice("Payment recorded successfully.");
      setError("The payment was recorded, but the folio could not be refreshed. No further payment can be submitted until the current balance is loaded.");
      setFolio(null);
      return null;
    } finally {
      setLoadingFolio(false);
    }
  }

  async function retryConfirmedRefresh() {
    const attempt = pendingAttemptRef.current;
    if (!attempt || attempt.outcome !== "confirmed" || operationInFlightRef.current) return;
    operationInFlightRef.current = true;
    setLoading(true);
    try {
      await refreshConfirmedPayment(attempt);
    } finally {
      operationInFlightRef.current = false;
      setSubmittingNewPayment(false);
      setLoading(false);
    }
  }

  retryConfirmedRefreshRef.current = retryConfirmedRefresh;

  useEffect(() => {
    const stored = readPendingPaymentAttempt(folioId);
    const storageBlocked = stored === "blocked";
    const storedAttempt = storageBlocked ? null : stored;
    pendingStorageBlockedRef.current = storageBlocked;
    setPendingStorageBlocked(storageBlocked);
    pendingAttemptRef.current = storedAttempt;
    setPendingAttempt(storedAttempt);
    setFolio(null);
    setKnownGuestName(null);
    setSubmittingNewPayment(false);
    const tenantMismatch = Boolean(storedAttempt && (storedAttempt.hotelId !== activeTenantId || storedAttempt.actorId !== activeUserId));
    setError(storageBlocked
      ? "The saved payment recovery record is invalid or unavailable. Do not submit another payment; verify the transaction with a manager."
      : tenantMismatch ? "A saved payment belongs to another or unknown hotel or user. Its recovery record was preserved; switch back to the original hotel and user."
      : null);
    setPaymentNotice(tenantMismatch ? "No payment was retried or cleared under the current hotel or user." : null);
    setLoadingFolio(!tenantMismatch && !storageBlocked);
    setPendingReadyForFolioId(folioId);
  }, [folioId, activeTenantId, activeUserId]);

  useEffect(() => {
    if (pendingReadyForFolioId !== folioId) return;
    let cancelled = false;
    const storedAttempt = pendingAttemptRef.current;
    if (pendingStorageBlockedRef.current) { setLoadingFolio(false); return () => { cancelled = true; }; }

    if (storedAttempt && (storedAttempt.hotelId !== activeTenantId || storedAttempt.actorId !== activeUserId)) {
      setFolio(null);
      setLoadingFolio(false);
      setError("A saved payment belongs to another or unknown hotel or user. Its recovery record was preserved; switch back to the original hotel and user.");
      return () => { cancelled = true; };
    }
    if (storedAttempt?.outcome === "uncertain") {
      setLoadingFolio(false);
      return () => { cancelled = true; };
    }
    if (storedAttempt?.outcome === "confirmed") {
      void retryConfirmedRefreshRef.current();
      return () => { cancelled = true; };
    }

    async function load() {
      setLoadingFolio(true);
      setError(null);
      try {
        const [folioData, methodsData] = await Promise.all([
          fetchFolio(),
          requestJson<unknown>("/api/payment-methods", readOptions),
        ]);
        if (!isFolioDetail(folioData)) throw new Error("The server returned an invalid folio response.");
        if (!Array.isArray(methodsData) || !methodsData.every((method) =>
          method && typeof method === "object" && typeof (method as PaymentMethod).id === "string" && typeof (method as PaymentMethod).name === "string"
        )) throw new Error("The server returned an invalid payment-method list.");
        if (!cancelled) {
          setFolio(folioData);
          setKnownGuestName(folioData.guestName);
          setAmount(folioData.balance > 0 ? String(folioData.balance) : "");
          setMethods(methodsData as PaymentMethod[]);
          setMethodId((methodsData[0] as PaymentMethod | undefined)?.id ?? "");
        }
      } catch (loadError) {
        if (!cancelled) setError(apiErrorMessage(loadError, "Could not load the folio."));
      } finally {
        if (!cancelled) setLoadingFolio(false);
      }
    }

    void load();
    return () => { cancelled = true; };
  }, [folioId, activeTenantId, activeUserId, folioLoadAttempt, pendingReadyForFolioId, fetchFolio, readOptions]);

  async function postPaymentAttempt(attempt: PendingPaymentAttempt) {
    if ((attempt.hotelId !== activeTenantId || attempt.actorId !== activeUserId)) {
      setFolio(null);
      setError("This saved payment belongs to another or unknown hotel or user. Its recovery record was preserved; switch to the original hotel and user before retrying.");
      return;
    }
    if (operationInFlightRef.current || pendingStorageBlockedRef.current) return;
    const existingAttempt = pendingAttemptRef.current;
    if (existingAttempt && (existingAttempt.key !== attempt.key || existingAttempt.outcome !== "uncertain")) return;

    operationInFlightRef.current = true;
    setLoading(true);
    setSubmittingNewPayment(!existingAttempt);
    setError(null);
    setPaymentNotice(null);
    // A retry already has this exact attempt saved. For a new attempt, require
    // session storage to accept its complete payload and key before any POST.
    if (!existingAttempt && !storePendingAttempt({ ...attempt, outcome: "uncertain" })) {
      setError("Payment was not submitted because this browser could not save the pending payment attempt. Check browser storage settings and try again.");
      operationInFlightRef.current = false;
      setSubmittingNewPayment(false);
      setLoading(false);
      return;
    }
    setLoadingFolio(false);
    setFolio(null);

    try {
      let result: unknown;
      try {
        result = await requestJson<unknown>("/api/payments", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Expected-Hotel-Id": activeTenantId,
            "X-Expected-Actor-Id": activeUserId,
            "Idempotency-Key": attempt.key,
          },
          body: JSON.stringify({ ...attempt.payload, idempotencyKey: attempt.key }),
        });
        if (!isPaymentResult(result)) throw new Error("The server returned an invalid payment response.");
      } catch (paymentError) {
        if (!contextIsCurrent()) return;
        setSubmittingNewPayment(false);
        const definitelyRejected = !existingAttempt && paymentError instanceof ApiRequestError && (
          (paymentError.kind === "http" && [400, 404].includes(paymentError.status ?? 0)) ||
          (paymentError.kind === "unauthorized" && paymentError.status === 401) ||
          (paymentError.kind === "forbidden" && paymentError.status === 403)
        );
        if (definitelyRejected) {
          if (!storePendingAttempt(null)) {
            setError("The request was rejected, but its recovery record could not be cleared. Do not submit another payment until it is resolved.");
            return;
          }
          const rejectionMessage = apiErrorMessage(paymentError, "The payment was rejected.");
          setError(`Payment was not submitted. ${rejectionMessage}`);
          setLoadingFolio(true);
          try {
            await loadFolio();
          } catch {
            setError(`Payment was not submitted. ${rejectionMessage} The folio could not be refreshed.`);
          } finally {
            setLoadingFolio(false);
          }
        } else {
          storePendingAttempt({ ...attempt, outcome: "uncertain" });
          setError(`The payment outcome is uncertain. Do not submit a new payment. Retry this same attempt to safely verify it. ${apiErrorMessage(paymentError, "")}`.trim());
        }
        return;
      }

      if (!contextIsCurrent()) return;
      const confirmedAttempt = { ...attempt, outcome: "confirmed" as const, confirmedPaymentId: (result as { id: string }).id };
      if (!storePendingAttempt(confirmedAttempt)) {
        setError("Payment was recorded, but the recovery record could not be updated. Retry the same payment to verify it; do not submit a new payment.");
        return;
      }
      setPaymentNotice("Payment recorded successfully. Refreshing the folio…");
      await refreshConfirmedPayment(confirmedAttempt);
    } finally {
      operationInFlightRef.current = false;
      setLoading(false);
    }
  }

  async function collectPayment(event: React.FormEvent) {
    event.preventDefault();
    if (operationInFlightRef.current) return;

    const retainedAttempt = pendingAttemptRef.current;
    if (retainedAttempt) {
      if (retainedAttempt.outcome === "uncertain") await postPaymentAttempt(retainedAttempt);
      else await retryConfirmedRefresh();
      return;
    }

    const paymentAmount = Number(amount);
    if (!methodId || !Number.isFinite(paymentAmount) || paymentAmount <= 0) return;
    if (folio?.isClosed && (!canOverrideBalance || settlementReason.trim().length < 5)) return;
    await postPaymentAttempt({
      hotelId: activeTenantId,
      actorId: activeUserId,
      key: crypto.randomUUID(),
      payload: { folioId, paymentMethodId: methodId, amount: paymentAmount, reference, ...(folio?.isClosed ? { closedFolioSettlement: { reason: settlementReason.trim() } } : {}) },
      outcome: "uncertain",
    });
  }

  async function retryUncertainPayment() {
    const attempt = pendingAttemptRef.current;
    if (!attempt || attempt.outcome !== "uncertain") return;
    await postPaymentAttempt(attempt);
  }

  useEffect(() => {
    let cancelled = false;
    setRevisionReview(null); setRevisionError(false);
    if (!financialRevisionsEnabled || !canCheckout || !folio || folio.isClosed || pendingAttempt) return () => { cancelled = true; };
    const reviewedFolio = folio;
    requestJson<unknown>(`/api/reservations/${encodeURIComponent(reservationId)}/checkout-review`, readOptions)
      .then(data => {
        const review = parseCheckoutReview(data);
        if (!review || !review.folios.some(row => row.id === reviewedFolio.id && !row.isClosed)) throw new Error("Invalid checkout review.");
        if (!cancelled) setRevisionReview({ folio: reviewedFolio, value: review });
      }).catch(() => { if (!cancelled) setRevisionError(true); });
    return () => { cancelled = true; };
  }, [financialRevisionsEnabled, canCheckout, folio, reservationId, readOptions, pendingAttempt, revisionReviewAttempt]);

  const currentReview = financialRevisionsEnabled && revisionReview?.folio === folio ? revisionReview.value : null;
  const checkoutBalances = financialRevisionsEnabled ? (currentReview?.folios ?? []) : folio && folioSummaries?.some((summary) => summary.id === folio.id)
    ? folioSummaries.map((summary) => summary.id === folio.id ? { ...summary, isClosed: folio.isClosed, balance: folio.balance, financialFingerprint: folio.financialFingerprint } : summary)
    : folio ? [{ id: folio.id, isClosed: folio.isClosed, balance: folio.balance, financialFingerprint: folio.financialFingerprint }] : [];
  const checkoutDebt = checkoutBalances.reduce((sum, entry) => entry.balance > 0 ? sum.plus(entry.balance) : sum, new Decimal(0)).toNumber();
  const hasCredit = checkoutBalances.some((entry) => entry.balance < 0);

  async function completeCheckout() {
    if (!folio || pendingAttempt || checkoutRecovery.blocked) return;
    if (financialRevisionsEnabled && !currentReview) {
      setError("The current financial review is unavailable. Refresh it before checkout.");
      return;
    }

    const hasBalance = checkoutDebt > 0;
    if (hasCredit) {
      setError("A folio has a guest credit that must be reconciled before checkout.");
      return;
    }
    if (hasBalance && !canOverrideBalance) {
      setError("The outstanding balance must be paid before checkout.");
      return;
    }
    if (checkoutBalances.some((entry) => !entry.financialFingerprint || !/^[a-f0-9]{64}$/.test(entry.financialFingerprint))) {
      setError("The financial snapshot is unavailable. Refresh the front desk and review all folios before checkout.");
      return;
    }
    if (hasBalance && (overrideReason.trim().length < 5 || overrideReason.trim().length > 2000)) {
      setError("Enter an override reason between 5 and 2000 characters.");
      return;
    }
    if (!confirm(hasBalance
      ? `The folios shown still owe ${money(checkoutDebt)}. Use the Admin/Manager override and check out anyway?`
      : "Have you reviewed the displayed folio balances and confirmed checkout?")) {
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const response = await checkoutRecovery.submit("RESERVATION_CHECK_OUT", "/api/check-out", "POST", {
        reservationId,
        allowOutstandingBalance: hasBalance,
        ...(hasBalance ? { overrideReason: overrideReason.trim() } : {}),
        expectedFolioBalances: checkoutBalances.map((entry) => ({ folioId: entry.id, balance: new Decimal(entry.balance).toFixed(2), fingerprint: entry.financialFingerprint })),
        ...(currentReview ? { expectedFinancialRevision: currentReview.revision } : {}),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        const { message, code } = responseErrorMessage(payload, response.status);
        throw new ApiRequestError(message, { kind: response.status === 401 ? "unauthorized" : response.status === 403 ? "forbidden" : "http", status: response.status, code });
      }
      if (!contextIsCurrent()) return;
      onDone();
      onClose();
    } catch (checkoutError) {
      if (checkoutError instanceof ApiRequestError && checkoutError.status === 409) {
        setRevisionReview(null);
        if (financialRevisionsEnabled) setRevisionError(true);
        setError(`${apiErrorMessage(checkoutError, "Could not complete checkout.")} Close this folio and check the recovery panel before reviewing again.`);
        onDone();
      } else {
        setError(`${apiErrorMessage(checkoutError, "Could not complete checkout.")} Close this folio and check the recovery panel before attempting checkout again.`);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if ((!pendingAttemptRef.current || (pendingAttempt && (pendingAttempt.hotelId !== activeTenantId || pendingAttempt.actorId !== activeUserId))) && !operationInFlightRef.current && !loading) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [loading, onClose, pendingAttempt, activeTenantId, activeUserId]);

  async function handleDownloadPdf() {
    if (!folio || downloadingPdf) return;
    setDownloadingPdf(true);
    setError(null);
    try {
      await downloadFolioStatementPdf({
        hotelName,
        folioId: folio.id,
        guestName: folio.guestName,
        isClosed: folio.isClosed,
        reservationCode,
        roomNumbers,
        items: folio.items,
        payments: folio.payments,
        required: folio.required,
        paid: folio.paid,
        balance: folio.balance,
      });
    } catch {
      if (contextIsCurrent()) {
        setError("Could not generate the PDF statement. You can still use Print Statement.");
      }
    } finally {
      if (contextIsCurrent()) setDownloadingPdf(false);
    }
  }

  const pendingAttemptTenantMismatch = Boolean(
    pendingAttempt && (pendingAttempt.hotelId !== activeTenantId || pendingAttempt.actorId !== activeUserId),
  );

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-navy/40 backdrop-blur-[2px] p-4 print:static print:bg-transparent print:p-0">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="folio-modal-title"
        className="card w-full max-w-lg max-h-[88vh] overflow-y-auto print-folio-sheet"
      >
        {/* Print-only luxury masthead (no duplicate line items) */}
        <div className="print-only mb-5 border-b-2 border-accent-500 bg-navy px-5 py-4 text-white rounded-t-card">
          <p className="text-sm font-bold uppercase tracking-[0.14em] text-white">{(hotelName || PRODUCT_NAME).trim() || PRODUCT_NAME}</p>
          <p className="mt-0.5 text-[10px] font-bold uppercase tracking-[0.2em] text-accent-300">Guest Folio Statement</p>
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 font-mono text-xs text-white/85">
            <span>Folio Ref: {folioId}</span>
            {reservationCode && <span>Reservation: {reservationCode}</span>}
            {roomNumbers && <span>Room: {roomNumbers}</span>}
          </div>
        </div>
        <div className="flex items-start justify-between gap-3 pb-3 mb-4 border-b border-border">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-primary-700 no-print">Guest Folio</p>
            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              <h2 id="folio-modal-title" className="text-lg font-semibold text-navy">{folio?.guestName ?? knownGuestName ?? "Folio"}</h2>
              {folio && (
                <StatusBadge tone={folio.isClosed ? "neutral" : folio.balance > 0 ? "warning" : "success"}>
                  {folio.isClosed ? "Closed" : "Open"}
                </StatusBadge>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5 no-print">
            {folio && (
              <>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={downloadingPdf}
                  className="btn-secondary px-2.5 py-1.5 text-xs disabled:opacity-50"
                  title="Download Guest Folio Statement (PDF)"
                >
                  <Download size={14} />
                  {downloadingPdf ? "Generating..." : "Download PDF"}
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="btn-secondary px-2.5 py-1.5 text-xs"
                  title="Print folio statement (A4)"
                >
                  <Printer size={14} />
                  Print Statement
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                if ((!pendingAttemptRef.current || pendingAttemptTenantMismatch) && !operationInFlightRef.current) onClose();
              }}
              disabled={(pendingAttempt !== null && !pendingAttemptTenantMismatch) || loading}
              aria-label="Close folio"
              className="rounded-lg p-1.5 text-text-secondary hover:bg-surface-secondary hover:text-text-primary disabled:opacity-50"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <p className="mb-3 text-xs text-text-secondary">Historical folio and payment currency is not reliably recorded; amounts may combine currencies. Verify before settling or checking out. No conversion is performed.</p>
        {paymentNotice && (
          <p role="status" className="mb-3 text-sm text-success bg-success/5 border border-success/20 rounded-control px-3 py-2">
            {paymentNotice}
          </p>
        )}

        {pendingAttemptTenantMismatch && (
          <div className="mb-3 space-y-2 text-sm text-danger bg-danger/5 border border-danger/20 rounded-control px-3 py-2">
            <p role="alert">
              This saved payment belongs to another or unknown hotel or user. Its exact recovery record was preserved; no retry, refresh, or cleanup was performed under the current hotel or user. If the original user is unknown, verify the payment with a manager before taking further action.
            </p>
            <p>Switch back to the original hotel to continue recovery. You may close this view without deleting the saved attempt.</p>
          </div>
        )}

        {pendingAttempt?.outcome === "uncertain" && submittingNewPayment && !pendingAttemptTenantMismatch && (
          <div
            role="status"
            aria-live="polite"
            className="mb-3 rounded-control border border-border bg-surface-secondary/70 px-4 py-3.5 text-sm space-y-1.5"
          >
            <div className="flex items-center gap-2.5 font-medium text-navy">
              <span
                aria-hidden="true"
                className="h-4 w-4 shrink-0 rounded-full border-2 border-primary-700/25 border-t-primary-700 animate-spin"
              />
              <span>Processing payment…</span>
            </div>
            <p className="text-xs leading-relaxed text-text-secondary tabular-nums">
              Recording {money(pendingAttempt.payload.amount)} and updating the folio balance. Keep this window open until confirmation completes.
            </p>
          </div>
        )}

        {pendingAttempt?.outcome === "uncertain" && !submittingNewPayment && !pendingAttemptTenantMismatch && (
          <div className="mb-3 space-y-3 text-sm text-danger bg-danger/5 border border-danger/20 rounded-control px-4 py-3.5">
            <p role="alert" className="leading-relaxed">
              The payment outcome is not yet confirmed. The previous balance is hidden; retrying will use the exact same amount, method, reference, and idempotency key.
            </p>
            <p className="text-xs text-text-secondary tabular-nums">
              Saved attempt: <span className="font-medium text-text-primary">{money(pendingAttempt.payload.amount)}</span>
              {pendingAttempt.payload.reference ? ` · Ref: ${pendingAttempt.payload.reference}` : ""}
            </p>
            <button
              type="button"
              onClick={retryUncertainPayment}
              disabled={loading}
              className="btn-secondary w-full"
            >
              {loading ? "Verifying payment…" : "Retry same payment"}
            </button>
          </div>
        )}

        {pendingAttempt?.outcome === "confirmed" && !folio && !pendingAttemptTenantMismatch && (
          <div className="mb-3 space-y-3 text-sm text-success bg-success/5 border border-success/20 rounded-control px-4 py-3.5">
            <div className="flex items-center gap-2.5">
              {loading && (
                <span
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 rounded-full border-2 border-success/25 border-t-success animate-spin"
                />
              )}
              <p role="status" className="leading-relaxed">
                Payment is confirmed, but the folio balance is not current yet. No new payment will be submitted.
              </p>
            </div>
            {error && <p role="alert" className="text-danger">{error}</p>}
            <button
              type="button"
              onClick={retryConfirmedRefresh}
              disabled={loading}
              className="btn-secondary w-full"
            >
              {loading ? "Refreshing folio…" : "Retry folio refresh"}
            </button>
          </div>
        )}

        {!folio && !error && !pendingAttempt && (
          <p role="status" className="text-sm text-text-secondary">
            {loadingFolio ? "Loading folio…" : "Folio details are not available."}
          </p>
        )}

        {folio && (
          <div className="space-y-4">
            <div className="border border-border rounded-control divide-y divide-border">
              {folio.items.map((item) => (
                <div key={item.id} className="flex justify-between gap-3 px-3 py-2 text-sm">
                  <span>{item.description}{item.type && <span className="block text-xs text-text-muted">{item.type}{item.createdAt && !Number.isNaN(Date.parse(item.createdAt)) ? ` · ${new Date(item.createdAt).toLocaleString()}` : ""}</span>}</span>
                  <span className="font-medium whitespace-nowrap tabular-nums">{money(item.total)}</span>
                </div>
              ))}
              {folio.items.length === 0 && (
                <p className="px-3 py-2 text-sm text-text-secondary">No charges yet.</p>
              )}
            </div>

            <div className="border border-border rounded-control px-3 py-3 text-sm space-y-2">
              <div className="flex justify-between">
                <span className="text-text-secondary">Amount required</span>
                <span className="tabular-nums">{money(folio.required)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-secondary">Amount paid</span>
                <span className="text-success tabular-nums">{money(folio.paid)}</span>
              </div>
              <div className="flex justify-between font-semibold pt-2 border-t border-border">
                <span>{folio.balance < 0 ? "Credit" : "Balance due"}</span>
                <span className={`tabular-nums ${folio.balance > 0 ? "text-danger" : "text-success"}`}>
                  {money(Math.abs(folio.balance))}
                </span>
              </div>
            </div>

            {folio.payments.length > 0 && (
              <div>
                <p className="text-sm font-medium mb-2">Payment history</p>
                <div className="border border-border rounded-control divide-y divide-border">
                  {folio.payments.map((payment) => (
                    <div key={payment.id} className="px-3 py-2 text-sm">
                      <div className="flex justify-between gap-3">
                        <span>
                          <span className="font-medium">{payment.reversalOfId ? "Payment reversal" : payment.amount < 0 ? "Negative payment adjustment" : payment.status && payment.status !== "COMPLETED" ? "Payment entry" : "Payment received"}</span>
                          {" · "}{payment.status === "REFUNDED" ? "REFUNDED (legacy status; disbursement unverified)" : payment.status ?? "COMPLETED"} · {payment.method} · {new Date(payment.createdAt).toLocaleString()}
                          {payment.status && payment.status !== "COMPLETED" && <span> · excluded from balance; reconcile status</span>}
                        </span>
                        <span className="font-medium whitespace-nowrap">
                          {money(payment.amount)}
                        </span>
                      </div>
                      {payment.reversalOfId && (
                        <p className="text-xs text-text-muted mt-1">Reverses payment: {payment.reversalOfId}</p>
                      )}
                      {payment.reversalReason && <p className="text-xs text-text-muted mt-1">Reversal reason: {payment.reversalReason}</p>}
                      {payment.recordedById && <p className="text-xs text-text-muted mt-1">Recorded by: {payment.recordedById}</p>}
                      {payment.reference && (
                        <p className="text-xs text-text-muted mt-1">
                          Reference: {payment.reference}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {folio.isClosed && canOverrideBalance && (
              <ClosedFolioCorrection hotelId={activeTenantId} actorId={activeUserId} folioId={folio.id} sources={folio.items.map(item => ({ id: item.id, description: item.description }))} onVerified={async () => { await loadFolio(); onDone(); }} />
            )}

            {folio.settlementAudit && folio.settlementAudit.events.length > 0 && (
              <section aria-label="Closed-folio settlement audit" className="border border-border rounded-control px-3 py-3 text-sm space-y-2">
                <p className="font-medium">Closed-folio settlement audit</p>
                {folio.settlementAudit.events.map(event => <div key={event.id} className="text-text-secondary">
                  <p>Payment {event.paymentId ?? "unavailable"} · {new Date(event.createdAt).toLocaleString()}</p>
                  <p>Actor: {event.actorId ?? "unavailable"} · Reason: {event.reason ?? "unavailable"}</p>
                </div>)}
                {folio.settlementAudit.truncated && <p>Only the latest 200 settlement audit events are shown.</p>}
              </section>
            )}

            {error && (
              <p role="alert" className="text-sm text-danger bg-danger/5 border border-danger/20 rounded-control px-3 py-2">
                {error}
              </p>
            )}

            {folio.balance > 0 && (!folio.isClosed || canOverrideBalance) && (
              <form onSubmit={collectPayment} className="space-y-2.5 border-t border-border pt-4 no-print">
                <p className="text-sm font-medium">{folio.isClosed ? "Record closed-folio debt settlement" : "Collect Payment"}</p>
                {folio.isClosed && <p className="text-xs text-text-secondary">Record money already received. The folio stays closed; partial payments are permitted.</p>}
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={methodId}
                    onChange={(event) => setMethodId(event.target.value)}
                    required
                    className="rounded-control border border-border px-3 py-2 text-sm"
                  >
                    {methods.length === 0 && <option value="">No methods available</option>}
                    {methods.map((method) => (
                      <option key={method.id} value={method.id}>
                        {method.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min="0.01"
                    max={folio.balance}
                    step="0.01"
                    placeholder={`Amount (${currency}, page setting)`}
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                    required
                    className="rounded-control border border-border px-3 py-2 text-sm"
                  />
                </div>
                <input
                  placeholder="Reference (for example, M-Pesa code) — optional"
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                  className="w-full rounded-control border border-border px-3 py-2 text-sm"
                />
                {folio.isClosed && <label className="block text-sm">Reason for settlement
                  <textarea required minLength={5} maxLength={2000} value={settlementReason} onChange={(event) => setSettlementReason(event.target.value)} className="mt-1 w-full rounded-control border border-border px-3 py-2 text-sm" />
                </label>}
                <button
                  type="submit"
                  disabled={loading || !methodId || (folio.isClosed && settlementReason.trim().length < 5)}
                  className="btn-secondary w-full"
                >
                  {loading ? "Recording..." : "Record Payment"}
                </button>
              </form>
            )}

            {!folio.isClosed && folio.balance === 0 && (
              <p className="text-sm text-success bg-success/5 border border-success/20 rounded-control px-3 py-2 text-center">
                This folio is fully paid.
              </p>
            )}
            {!folio.isClosed && folio.balance < 0 && (
              <p className="text-sm text-danger text-center">This folio has a guest credit that must be reconciled before checkout.</p>
            )}

            {financialRevisionsEnabled && canCheckout && !folio.isClosed && !currentReview && (
              <div className="text-sm text-text-secondary" role={revisionError ? "alert" : "status"}>
                {revisionError ? <>Financial review is unavailable. Checkout is disabled. <button type="button" className="underline" onClick={() => { setError(null); setRevisionReviewAttempt(value => value + 1); }}>Retry financial review</button></> : "Loading financial review…"}
              </div>
            )}
            {(checkoutBalances.length > 1 || (financialRevisionsEnabled && currentReview)) && (
              <div aria-label="Checkout folio balances" className="rounded-control border border-border p-3 text-sm">
                <p className="font-semibold">Review all folio balances</p>
                {checkoutBalances.map((entry, index) => <p key={entry.id}>Folio {index + 1} ({entry.isClosed ? "closed" : "open"}): {money(entry.balance)}</p>)}
                <p>Outstanding across folios: {money(checkoutDebt)}</p>
                <p className="text-xs text-text-secondary">{financialRevisionsEnabled ? "These balances and the financial revision were read together. Checkout checks them again." : "Other folio balances reflect the last page refresh. Checkout verifies them again."}</p>
              </div>
            )}

            {!folio.isClosed && canCheckout && checkoutDebt > 0 && !canOverrideBalance && (
              <p className="text-sm text-danger text-center">
                Collect the outstanding balance before checkout. An Admin or Manager may override.
              </p>
            )}

            {!folio.isClosed && canCheckout && canOverrideBalance && checkoutDebt > 0 && !hasCredit && (
              <label className="block text-sm text-text-secondary">
                Reason for outstanding balance override
                <textarea
                  value={overrideReason}
                  onChange={(event) => setOverrideReason(event.target.value)}
                  minLength={5}
                  maxLength={2000}
                  className="mt-1 w-full rounded-control border border-border px-3 py-2 text-sm"
                />
              </label>
            )}

            {!folio.isClosed &&
              canCheckout &&
              !hasCredit &&
              (checkoutDebt === 0 || canOverrideBalance) && (
                <button
                  type="button"
                  onClick={completeCheckout}
                  disabled={loading || checkoutRecovery.blocked || (financialRevisionsEnabled && !currentReview)}
                  className="btn-primary w-full no-print"
                >
                  {loading
                    ? "Processing..."
                    : checkoutDebt > 0
                    ? "Manager Override & Check Out"
                    : "Complete Checkout"}
                </button>
              )}

            {folio.isClosed && (
              <p className="text-sm text-text-secondary text-center">This folio is closed.</p>
            )}
            {folio.isClosed && folio.balance < 0 && (
              <p className="text-sm text-danger text-center">This closed folio has guest credit. Refund reconciliation is not yet available.</p>
            )}
          </div>
        )}

        {!folio && error && !pendingAttempt && (
          <div role="alert" className="flex items-center justify-between gap-3 text-sm text-danger bg-danger/5 border border-danger/20 rounded-control px-3 py-2">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => {
                setLoadingFolio(true);
                setFolioLoadAttempt((attempt) => attempt + 1);
              }}
              disabled={loadingFolio || pendingStorageBlocked}
              className="underline disabled:opacity-50"
            >
              Retry
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
