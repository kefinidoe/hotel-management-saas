import type { Config } from "tailwindcss";

// Shared hospitality design tokens used across operational and administrative UI.

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Neutral base
        bg: "#F6F4EF",
        surface: "#FFFFFF",
        border: "#E3E5E3",
        text: {
          primary: "#253449",
          secondary: "#617083",
          muted: "#778596",
        },
        primary: {
          DEFAULT: "#168C83",
          50: "#E9F5F3",
          100: "#CDE9E5",
          200: "#A9D8D2",
          300: "#77BDB5",
          400: "#3DA69D",
          500: "#168C83",
          600: "#116E68",
          700: "#0E5B57",
          800: "#124B49",
        },
        accent: {
          50: "#F8F2E8",
          100: "#F2E5D0",
          200: "#E7D1AD",
          400: "#D4B47B",
          500: "#C49A55",
          600: "#997238",
        },
        sidebar: {
          bg: "#14263D",
          hover: "#203B55",
          active: "#8DDED2",
          text: "#FFFFFF",
          textMuted: "rgba(237, 244, 248, 0.74)",
          border: "rgba(255, 255, 255, 0.10)",
        },
        success: "#16A36A",
        warning: "#D99A27",
        danger: "#DC5555",
        info: "#4385D1",
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
      },
      borderRadius: {
        card: "16px",
        control: "10px",
      },
      boxShadow: {
        card: "0 2px 5px rgba(20, 38, 61, 0.025), 0 12px 32px rgba(20, 38, 61, 0.045)",
        popover: "0 4px 16px rgba(31, 36, 33, 0.12)",
      },
      spacing: {
        4.5: "1.125rem",
      },
    },
  },
  plugins: [],
};

export default config;