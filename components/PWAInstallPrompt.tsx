"use client";

import { useState } from "react";
import { Download, MoreVertical, Share, Smartphone, X } from "lucide-react";
import { usePWAInstall } from "@/lib/usePWAInstall";
import { PRODUCT_NAME } from "@/lib/brand";

function InstallGuideModal({
  isIOS,
  onClose,
}: {
  isIOS: boolean;
  onClose: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Install ${PRODUCT_NAME}`}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-navy/50 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-xl border border-border bg-surface p-5 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/imarisha-mark.png"
              alt=""
              className="h-10 w-10 rounded-lg border border-border bg-surface object-contain"
            />
            <div>
              <h2 className="text-base font-semibold text-navy">Install {PRODUCT_NAME}</h2>
              <p className="text-xs text-text-secondary">
                {isIOS ? "iPhone & iPad (Safari)" : "Android (Chrome / Browser)"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close install instructions"
            className="rounded-lg p-1 text-text-secondary hover:bg-surface-secondary hover:text-text-primary"
          >
            <X size={18} />
          </button>
        </div>

        <ol className="mt-4 space-y-3 text-sm text-text-primary">
          {isIOS ? (
            <>
              <li className="flex items-start gap-2.5">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary-50 text-xs font-semibold text-primary-700">
                  1
                </span>
                <span>
                  Tap the <Share className="inline h-4 w-4 align-text-bottom text-primary-600" />{" "}
                  <strong>Share</strong> button in Safari&apos;s toolbar.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary-50 text-xs font-semibold text-primary-700">
                  2
                </span>
                <span>
                  Scroll down and tap <strong>Add to Home Screen</strong>, then tap{" "}
                  <strong>Add</strong>.
                </span>
              </li>
            </>
          ) : (
            <>
              <li className="flex items-start gap-2.5">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary-50 text-xs font-semibold text-primary-700">
                  1
                </span>
                <span>
                  Tap the{" "}
                  <MoreVertical className="inline h-4 w-4 align-text-bottom text-primary-600" />{" "}
                  <strong>browser menu</strong> at the top-right corner of Chrome.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary-50 text-xs font-semibold text-primary-700">
                  2
                </span>
                <span>
                  Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>, then
                  confirm.
                </span>
              </li>
            </>
          )}
        </ol>

        <button
          type="button"
          onClick={onClose}
          className="mt-5 w-full rounded-lg bg-primary-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-primary-700 transition-colors"
        >
          Got it
        </button>
      </div>
    </div>
  );
}

/**
 * Floating install banner shown on phones (and whenever Chromium offers the
 * native install prompt) until the user installs the app or dismisses it.
 */
export default function PWAInstallPrompt() {
  const {
    mounted,
    isInstallable,
    isInstalled,
    isIOS,
    isMobile,
    dismissedRecently,
    install,
    dismiss,
  } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (!mounted || isInstalled) return null;

  const shouldShowBanner = !dismissedRecently && (isInstallable || isMobile);
  if (!shouldShowBanner && !showGuide) return null;

  return (
    <>
      {shouldShowBanner && (
        <aside
          aria-label="Install app"
          className="no-print fixed inset-x-3 bottom-3 z-40 mx-auto max-w-md rounded-xl border border-border bg-surface p-3.5 shadow-2xl"
        >
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/imarisha-mark.png"
              alt=""
              className="h-11 w-11 shrink-0 rounded-lg border border-border bg-surface object-contain"
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-navy leading-tight">
                Install {PRODUCT_NAME}
              </p>
              <p className="text-xs text-text-secondary mt-0.5 leading-snug">
                {isInstallable
                  ? "Add to your home screen for quick full-screen access."
                  : "Open like an app straight from your phone home screen."}
              </p>
            </div>
            <button
              type="button"
              onClick={dismiss}
              aria-label="Dismiss install banner"
              className="rounded-lg p-1 text-text-secondary hover:bg-surface-secondary hover:text-text-primary self-start"
            >
              <X size={16} />
            </button>
          </div>
          <div className="mt-3 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={dismiss}
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-text-secondary hover:bg-surface-secondary hover:text-text-primary"
            >
              Not now
            </button>
            {isInstallable ? (
              <button
                type="button"
                onClick={() => void install()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-primary-700 transition-colors"
              >
                <Download size={14} />
                Install App
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowGuide(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-primary-700 transition-colors"
              >
                <Smartphone size={14} />
                How to install
              </button>
            )}
          </div>
        </aside>
      )}

      {showGuide && <InstallGuideModal isIOS={isIOS} onClose={() => setShowGuide(false)} />}
    </>
  );
}

/**
 * Always-accessible install button for the sidebar or mobile menu so users can
 * still install after dismissing the floating banner or uninstalling the app.
 */
export function PWAInstallButton({
  variant = "sidebar",
  collapsed = false,
  onAction,
}: {
  variant?: "sidebar" | "landing";
  collapsed?: boolean;
  onAction?: () => void;
}) {
  const { mounted, isInstallable, isInstalled, isIOS, isMobile, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (!mounted || isInstalled || (!isInstallable && !isMobile)) return null;

  async function handleClick() {
    if (isInstallable) {
      await install();
      onAction?.();
      return;
    }
    setShowGuide(true);
  }

  return (
    <>
      {variant === "sidebar" ? (
        <button
          type="button"
          onClick={() => void handleClick()}
          title={collapsed ? "Install App" : undefined}
          className="flex w-full items-center gap-3 rounded-control px-3 py-2 text-sm font-medium text-sidebar-textMuted hover:bg-sidebar-hover hover:text-sidebar-text transition-colors"
        >
          <Download size={18} strokeWidth={1.8} className="shrink-0" />
          <span className={collapsed ? "lg:hidden" : undefined}>Install App</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[#168C83]/35 bg-[#E7F2EF] px-4 py-2.5 text-sm font-semibold text-[#116E68] transition-colors hover:bg-[#168C83] hover:text-white"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          Install App on Phone
        </button>
      )}
      {showGuide && (
        <InstallGuideModal
          isIOS={isIOS}
          onClose={() => {
            setShowGuide(false);
            onAction?.();
          }}
        />
      )}
    </>
  );
}
