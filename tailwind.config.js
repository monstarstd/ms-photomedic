/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Segoe UI Variable Text"', '"Segoe UI"', "system-ui", "sans-serif"],
        mono: ['"Cascadia Mono"', '"Consolas"', "ui-monospace", "monospace"],
      },
      colors: {
        paper: {
          50: "#FAF9F6",
          100: "#F4F1EA",
          200: "#E7E2D8",
          300: "#D2CBBF",
        },
        darkroom: {
          950: "#121110",
          900: "#1A1917",
          800: "#24221F",
          700: "#34312D",
          600: "#4A4640",
        },
        safelight: {
          600: "#B45309",
          700: "#92400E",
          400: "#F59E0B",
          300: "#FBBF24",
        },
      },
    },
  },
  plugins: [],
};
