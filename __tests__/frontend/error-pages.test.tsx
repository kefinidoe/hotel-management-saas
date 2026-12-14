// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import NotFound from "@/app/not-found";
import RootError from "@/app/error";
import GlobalError from "@/app/global-error";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Branded 404 and error recovery pages", () => {
  it("renders branded NotFound page with recovery links and legal navigation", () => {
    render(<NotFound />);

    expect(screen.getByText("404")).toBeTruthy();
    expect(screen.getByRole("heading", { name: /couldn.t find that page/i })).toBeTruthy();

    const dashboardLink = screen.getByRole("link", { name: /return to dashboard/i });
    expect(dashboardLink.getAttribute("href")).toBe("/dashboard");

    const loginLink = screen.getByRole("link", { name: /sign in/i });
    expect(loginLink.getAttribute("href")).toBe("/login");

    expect(screen.getByRole("link", { name: /terms of service/i }).getAttribute("href")).toBe("/terms");
    expect(screen.getByRole("link", { name: /privacy policy/i }).getAttribute("href")).toBe("/privacy");
  });

  it("renders RootError without leaking raw error messages and triggers reset on retry", () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const reset = vi.fn();
    const error = Object.assign(new Error("SENSITIVE_INTERNAL_SQL_TOKEN"), {
      digest: "DIGEST_42",
    });

    render(<RootError error={error} reset={reset} />);

    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.getByRole("heading", { name: /something went wrong/i })).toBeTruthy();
    expect(screen.queryByText(/SENSITIVE_INTERNAL_SQL_TOKEN/)).toBeNull();
    expect(screen.getByText("DIGEST_42")).toBeTruthy();
    expect(screen.getByRole("link", { name: /back to dashboard/i }).getAttribute("href")).toBe("/dashboard");

    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(reset).toHaveBeenCalledTimes(1);
    expect(consoleSpy).toHaveBeenCalled();
  });

  it("switches RootError copy for transient database connection issues", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const reset = vi.fn();
    const error = new Error("Can't reach database server (P1001)");

    render(<RootError error={error} reset={reset} />);

    expect(screen.getByRole("heading", { name: /connection hiccup/i })).toBeTruthy();
    expect(screen.getByText(/Temporary Connection Issue/i)).toBeTruthy();
  });

  it("renders standalone GlobalError HTML document structure and handles recovery actions", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const reset = vi.fn();
    const error = Object.assign(new Error("Root layout crash"), { digest: "ROOT_99" });

    const html = renderToStaticMarkup(<GlobalError error={error} reset={reset} />);
    expect(html).toContain("<html lang=\"en\"");
    expect(html).toContain("<body");
    expect(html).toContain("ROOT_99");
    expect(html).toContain("We ran into an unexpected application error");

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const assignMock = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign: assignMock });

    const htmlRoot = document.createElement("html");
    render(<GlobalError error={error} reset={reset} />, { container: htmlRoot });
    const scope = within(htmlRoot);
    fireEvent.click(scope.getByRole("button", { name: /try again/i }));
    expect(reset).toHaveBeenCalledTimes(1);

    fireEvent.click(scope.getByRole("button", { name: /reload/i }));
    expect(assignMock).toHaveBeenCalledWith("/");
    errorSpy.mockRestore();
  });
});
