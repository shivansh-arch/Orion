// Orion theme. Moved unchanged from the inline Tailwind CDN config in index.html
// so Tailwind is built by Vite and no third-party script runs (Problem 7b, CSP).
import forms from '@tailwindcss/forms';
import containerQueries from '@tailwindcss/container-queries';

export default {
  content: ['./index.html', './src/**/*.js'],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        "surface-bright": "#3a3939",
        "on-tertiary-container": "#00031d",
        "on-primary-fixed-variant": "#2f2ebe",
        "on-surface-variant": "#c7c4d7",
        "on-primary-container": "#0d0096",
        "inverse-surface": "#e5e2e1",
        "on-secondary-container": "#00515d",
        "secondary-container": "#00cbe6",
        "background": "#131313",
        "secondary-fixed": "#a2eeff",
        "on-primary-fixed": "#07006c",
        "primary": "#c0c1ff",
        "surface-container-high": "#2a2a2a",
        "on-secondary-fixed-variant": "#004e5a",
        "secondary": "#5de6ff",
        "primary-fixed": "#e1e0ff",
        "tertiary": "#b8c4ff",
        "surface-variant": "#353534",
        "error-container": "#93000a",
        "surface-dim": "#131313",
        "surface-container-highest": "#353534",
        "outline-variant": "#464554",
        "on-secondary": "#00363e",
        "surface-container": "#201f1f",
        "secondary-fixed-dim": "#2fd9f4",
        "on-secondary-fixed": "#001f25",
        "surface-tint": "#c0c1ff",
        "on-tertiary-fixed": "#001354",
        "on-tertiary": "#1a2b6a",
        "tertiary-fixed": "#dde1ff",
        "outline": "#908fa0",
        "surface-container-lowest": "#0e0e0e",
        "on-tertiary-fixed-variant": "#334282",
        "inverse-primary": "#494bd6",
        "on-error-container": "#ffdad6",
        "on-error": "#690005",
        "on-background": "#e5e2e1",
        "tertiary-container": "#6473b6",
        "surface-container-low": "#1c1b1b",
        "tertiary-fixed-dim": "#b8c4ff",
        "primary-container": "#8083ff",
        "on-primary": "#1000a9",
        "inverse-on-surface": "#313030",
        "surface": "#131313",
        "on-surface": "#e5e2e1",
        "error": "#ffb4ab",
        "primary-fixed-dim": "#c0c1ff"
      },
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
  plugins: [forms, containerQueries],
};
