"use client";

import { useEffect } from "react";
import { BRAND_COLORS, PRODUCT_NAME } from "@/lib/brand";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Root global error boundary:", error);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "1.5rem",
          backgroundColor: BRAND_COLORS.ivory,
          color: "#1A1D1A",
          fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
        }}
      >
        <main
          role="alert"
          style={{
            width: "100%",
            maxWidth: "34rem",
            backgroundColor: "#FFFFFF",
            border: "1px solid #EAE9E4",
            borderRadius: "24px",
            padding: "2rem",
            boxShadow: "0 10px 30px rgba(11, 2, 68, 0.08)",
            boxSizing: "border-box",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "1rem",
              paddingBottom: "1.25rem",
              borderBottom: "1px solid #EAE9E4",
            }}
          >
            <span
              style={{
                fontSize: "1.125rem",
                fontWeight: 700,
                letterSpacing: "-0.02em",
                color: BRAND_COLORS.navy,
              }}
            >
              {PRODUCT_NAME}
            </span>
            <span
              style={{
                fontSize: "0.75rem",
                fontWeight: 600,
                padding: "0.25rem 0.75rem",
                borderRadius: "9999px",
                backgroundColor: "#FEE2E2",
                color: "#B91C1C",
              }}
            >
              Application Recovery
            </span>
          </div>

          <div style={{ marginTop: "1.75rem" }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.5rem",
                fontSize: "0.6875rem",
                fontWeight: 700,
                letterSpacing: "0.16em",
                textTransform: "uppercase",
                color: "#0D5A5E",
                marginBottom: "0.75rem",
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: "1.25rem",
                  height: "2px",
                  borderRadius: "9999px",
                  backgroundColor: BRAND_COLORS.accent,
                }}
              />
              <span>Service Recovery</span>
            </div>

            <h1
              style={{
                margin: 0,
                fontSize: "1.625rem",
                fontWeight: 700,
                letterSpacing: "-0.02em",
                color: BRAND_COLORS.navy,
              }}
            >
              We ran into an unexpected application error
            </h1>
            <p
              style={{
                marginTop: "0.75rem",
                marginBottom: 0,
                fontSize: "0.9375rem",
                lineHeight: 1.6,
                color: "#5E635E",
              }}
            >
              Please retry loading the workspace. If the issue persists, reload the application from the home screen.
            </p>

            {error?.digest ? (
              <p
                style={{
                  marginTop: "0.75rem",
                  marginBottom: 0,
                  fontSize: "0.75rem",
                  color: "#767B75",
                }}
              >
                Reference ID:{" "}
                <span style={{ fontFamily: "ui-monospace, monospace", color: "#5E635E" }}>
                  {error.digest}
                </span>
              </p>
            ) : null}

            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "0.75rem",
                marginTop: "1.75rem",
              }}
            >
              <button
                type="button"
                onClick={() => reset()}
                style={{
                  border: "none",
                  borderRadius: "10px",
                  backgroundColor: "#0D5A5E",
                  color: "#FFFFFF",
                  padding: "0.625rem 1.125rem",
                  fontSize: "0.875rem",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Try again
              </button>
              <button
                type="button"
                onClick={() => window.location.assign("/")}
                style={{
                  border: "1px solid #EAE9E4",
                  borderRadius: "10px",
                  backgroundColor: "#FFFFFF",
                  color: "#1A1D1A",
                  padding: "0.625rem 1.125rem",
                  fontSize: "0.875rem",
                  fontWeight: 500,
                  cursor: "pointer",
                }}
              >
                Reload {PRODUCT_NAME}
              </button>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
