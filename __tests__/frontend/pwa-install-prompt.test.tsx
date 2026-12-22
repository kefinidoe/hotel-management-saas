// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import PWAInstallPrompt, { PWAInstallButton } from "@/components/PWAInstallPrompt";
import { PWA_DISMISS_STORAGE_KEY } from "@/lib/usePWAInstall";

const originalUA = window.navigator.userAgent;
const originalMatchMedia = window.matchMedia;

function mockEnv({ ua, standalone = false }: { ua: string; standalone?: boolean }) {
  Object.defineProperty(window.navigator, "userAgent", {
    value: ua,
    configurable: true,
  });
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query === "(display-mode: standalone)" ? standalone : false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  Object.defineProperty(window.navigator, "userAgent", {
    value: originalUA,
    configurable: true,
  });
  window.matchMedia = originalMatchMedia;
  vi.restoreAllMocks();
});

describe("PWAInstallPrompt and PWAInstallButton", () => {
  it("triggers native Chrome install when beforeinstallprompt is available", async () => {
    mockEnv({
      ua: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36",
    });
    render(<PWAInstallPrompt />);

    const promptSpy = vi.fn(async () => undefined);
    const event = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
    };
    event.prompt = promptSpy;
    event.userChoice = Promise.resolve({ outcome: "accepted", platform: "web" });

    act(() => {
      window.dispatchEvent(event);
    });

    const installBtn = await screen.findByRole("button", { name: "Install App" });
    fireEvent.click(installBtn);

    await waitFor(() => expect(promptSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Install app" })).toBeNull());
  });

  it("shows Chrome manual install instructions on Android when native prompt is suppressed", async () => {
    mockEnv({
      ua: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36",
    });
    render(<PWAInstallPrompt />);

    fireEvent.click(await screen.findByRole("button", { name: "How to install" }));
    const dialog = screen.getByRole("dialog", { name: /Install Imarisha Lodge System/ });
    expect(dialog.textContent).toContain("Install app");
    expect(dialog.textContent).toContain("Add to Home screen");
  });

  it("shows Safari Share instructions on iPhone", async () => {
    mockEnv({
      ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1",
    });
    render(<PWAInstallPrompt />);

    fireEvent.click(await screen.findByRole("button", { name: "How to install" }));
    const dialog = screen.getByRole("dialog", { name: /Install Imarisha Lodge System/ });
    expect(dialog.textContent).toContain("Share");
    expect(dialog.textContent).toContain("Add to Home Screen");
  });

  it("hides banner and sidebar button when running in standalone mode", () => {
    mockEnv({
      ua: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36",
      standalone: true,
    });
    render(
      <>
        <PWAInstallPrompt />
        <PWAInstallButton variant="sidebar" />
      </>
    );

    expect(screen.queryByRole("complementary", { name: "Install app" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Install App" })).toBeNull();
  });

  it("suppresses the floating banner after dismissal but keeps the sidebar button available", async () => {
    mockEnv({
      ua: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36",
    });
    render(
      <>
        <PWAInstallPrompt />
        <PWAInstallButton variant="sidebar" />
      </>
    );

    fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
    expect(window.localStorage.getItem(PWA_DISMISS_STORAGE_KEY)).toBeTruthy();
    expect(screen.queryByRole("complementary", { name: "Install app" })).toBeNull();
    expect(screen.getByRole("button", { name: "Install App" })).toBeTruthy();
  });
});
