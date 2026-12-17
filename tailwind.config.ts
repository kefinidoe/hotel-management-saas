import type { Config } from "tailwindcss";

// Shared luxury hospitality design tokens used across operational, financial, and platform UI.
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "#FAF9F6",
        surface: {
          DEFAULT: "#FFFFFF",
          secondary: "#F5F4EF",
        },
        border: "#EAE9E4",
        text: {
          primary: "#1A1D1A",
          secondary: "#5E635E",
          muted: "#767B75",
        },
        navy: {
          DEFAULT: "#0B0244",
          light: "#170C63",
          muted: "#2D2568",
        },
        primary: {
          DEFAULT: "#1C989E",
          50: "#EEF9F9",
          100: "#D5F0F1",
          200: "#AEE2E4",
          300: "#78CCD0",
          400: "#3FB1B6",
          500: "#1C989E",
          600: "#127378",
          700: "#0D5A5E",
          800: "#0A4649",
          900: "#073436",
        },
        accent: {
          50: "#FDF7EA",
          100: "#FAECD0",
          200: "#F4D69D",
          300: "#ECC06D",
          400: "#E4A842",
          500: "#DB921F",
          600: "#A86D10",
          700: "#7E500A",
        },
        sidebar: {
          bg: "#0B0244",
          hover: "#170C63",
          active: "#D5F0F1",
          text: "#FFFFFF",
          textMuted: "rgba(255, 255, 255, 0.72)",
          border: "rgba(255, 255, 255, 0.12)",
        },
        success: {
          DEFAULT: "#15803D",
          bg: "#DCFCE7",
        },
        warning: {
          DEFAULT: "#B45309",
          bg: "#FEF3C7",
        },
        danger: {
          DEFAULT: "#B91C1C",
          bg: "#FEE2E2",
        },
        info: {
          DEFAULT: "#0369A1",
          bg: "#E0F2FE",
        },
      },
      fontFamily: {
        display: ["Georgia", "Cambria", "\"Times New Roman\"", "serif"],
        sans: ["var(--font-sans)", "Plus Jakarta Sans", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "JetBrains Mono", "ui-monospace", "monospace"],
      },
      opacity: {
        2: "0.02",
        6: "0.06",
        8: "0.08",
        12: "0.12",
        14: "0.14",
        18: "0.18",
        22: "0.22",
        78: "0.78",
        88: "0.88",
        92: "0.92",
      },
      borderRadius: {
        card: "16px",
        control: "10px",
        pill: "9999px",
      },
      boxShadow: {
        card: "0 1px 2px rgba(11, 2, 68, 0.04), 0 8px 24px rgba(11, 2, 68, 0.04)",
        popover: "0 10px 30px rgba(11, 2, 68, 0.14)",
      },
      spacing: {
        4.5: "1.125rem",
      },
    },
  },
  plugins: [],
};

export default config;
