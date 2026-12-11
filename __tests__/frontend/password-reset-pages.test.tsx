// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import ForgotPasswordPage from "@/app/forgot-password/page";
import ResetPasswordPage from "@/app/reset-password/page";
import LoginPage from "@/app/login/page";
import TermsOfServicePage from "@/app/terms/page";
import PrivacyPolicyPage from "@/app/privacy/page";

const searchParamToken = vi.hoisted(() => ({ current: "" }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(searchParamToken.current ? `token=${searchParamToken.current}` : ""),
}));

describe("Password recovery and legal pages", () => {
  beforeEach(() => {
    searchParamToken.current = "";
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("links to forgot-password, terms, and privacy from the login page", () => {
    render(<LoginPage />);
    expect(screen.getByRole("link", { name: /Forgot password\?/i }).getAttribute("href")).toBe("/forgot-password");
    expect(screen.getByRole("link", { name: /Terms of Service/i }).getAttribute("href")).toBe("/terms");
    expect(screen.getByRole("link", { name: /Privacy Policy/i }).getAttribute("href")).toBe("/privacy");
  });

  it("submits forgot-password form and shows neutral confirmation", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            ok: true,
            message: "If an active account matches that email address, a password reset link has been sent.",
          }),
          { status: 200 }
        )
      )
    );

    render(<ForgotPasswordPage />);
    fireEvent.change(screen.getByLabelText(/Work Email/i), {
      target: { value: "manager@hotel.test" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Send Reset Link/i }));

    expect(
      await screen.findByText(/If an active account matches that email address/i)
    ).toBeTruthy();
  });

  it("validates token on ResetPasswordPage and completes password update", async () => {
    searchParamToken.current = "valid-sample-token";
    const fetchMock = vi.fn(async (url: string) => {
      if (url.startsWith("/api/auth/reset-password?token=")) {
        return new Response(JSON.stringify({ valid: true }), { status: 200 });
      }
      return new Response(
        JSON.stringify({ ok: true, message: "Your password has been updated. You can now sign in with your new password." }),
        { status: 200 }
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<ResetPasswordPage />);

    const newPwd = await screen.findByLabelText("New Password");
    const confirmPwd = screen.getByLabelText("Confirm New Password");

    fireEvent.change(newPwd, { target: { value: "NewSecurePass123!" } });
    fireEvent.change(confirmPwd, { target: { value: "NewSecurePass123!" } });
    fireEvent.click(screen.getByRole("button", { name: /Update Password/i }));

    expect(await screen.findByText(/Your password has been updated/i)).toBeTruthy();
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/auth/reset-password",
        expect.objectContaining({ method: "POST" })
      )
    );
  });

  it("renders Terms of Service and Privacy Policy pages cleanly", () => {
    const terms = render(<TermsOfServicePage />);
    expect(screen.getByRole("heading", { name: "Terms of Service" })).toBeTruthy();
    terms.unmount();

    render(<PrivacyPolicyPage />);
    expect(screen.getByRole("heading", { name: "Privacy Policy" })).toBeTruthy();
  });
});
