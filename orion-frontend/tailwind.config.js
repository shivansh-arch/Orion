// Orion theme. Moved unchanged from the inline Tailwind CDN config in index.html
// so Tailwind is built by Vite and no third-party script runs (Problem 7b, CSP).
import forms from '@tailwindcss/forms';
import containerQueries from '@tailwindcss/container-queries';
import plugin from 'tailwindcss/plugin.js';
import { DARK, LIGHT, cssVariables } from './src/theme/palette.js';

const themeColors = Object.fromEntries(Object.keys(DARK).map((name) => [name, `rgb(var(--c-${name}) / <alpha-value>)`]));

// Light values on :root, dark ones when <html> has the `dark` class.
const themeVariables = plugin(({ addBase }) => addBase({ ':root': cssVariables(LIGHT), '.dark': cssVariables(DARK) }));

export default {
  content: ['./index.html', './src/**/*.js'],
  darkMode: "class",
  theme: {
    extend: {
      // Every colour follows the light/dark theme (src/theme/palette.js).
      colors: themeColors,
      borderRadius: {
        DEFAULT: "0.25rem",
        lg: "0.5rem",
        xl: "0.75rem",
        full: "9999px"
      },
      spacing: {
        "margin-mobile": "16px",
        "container-max": "1440px",
        "unit": "4px",
        "gutter": "24px",
        "margin-desktop": "40px"
      },
      fontFamily: {
        "display-lg": ["Geist"],
        "headline-md": ["Geist"],
        "display-lg-mobile": ["Geist"],
        "label-sm": ["Geist"],
        "body-lg": ["Inter"],
        "body-md": ["Inter"],
        "code": ["Geist Mono"]
      },
      fontSize: {
        "display-lg": ["48px", { lineHeight: "1.1", letterSpacing: "-0.02em", fontWeight: "600" }],
        "headline-md": ["24px", { lineHeight: "1.3", letterSpacing: "-0.01em", fontWeight: "500" }],
        "display-lg-mobile": ["32px", { lineHeight: "1.2", letterSpacing: "-0.02em", fontWeight: "600" }],
        "label-sm": ["12px", { lineHeight: "1", letterSpacing: "0.05em", fontWeight: "500" }],
        "body-lg": ["16px", { lineHeight: "1.6", letterSpacing: "0", fontWeight: "400" }],
        "body-md": ["14px", { lineHeight: "1.5", letterSpacing: "0", fontWeight: "400" }],
        "code": ["14px", { lineHeight: "1.5", fontWeight: "400" }]
      }
    }
  },
  plugins: [forms, containerQueries, themeVariables],
};
