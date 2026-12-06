// Orion's colours, one entry per Tailwind colour name. Dark is the original
// Material 3 palette, unchanged; light is its Material 3 light counterpart.
// Tailwind reads them as CSS variables (tailwind.config.js), so switching the
// `dark` class on <html> recolours the whole app at once.

// "fixed" colours are the same in both themes by Material 3's definition.
const FIXED = {
  'primary-fixed': '#e1e0ff',
  'primary-fixed-dim': '#c0c1ff',
  'on-primary-fixed': '#07006c',
  'on-primary-fixed-variant': '#2f2ebe',
  'secondary-fixed': '#a2eeff',
  'secondary-fixed-dim': '#2fd9f4',
  'on-secondary-fixed': '#001f25',
  'on-secondary-fixed-variant': '#004e5a',
  'tertiary-fixed': '#dde1ff',
  'tertiary-fixed-dim': '#b8c4ff',
  'on-tertiary-fixed': '#001354',
  'on-tertiary-fixed-variant': '#334282',
};

export const DARK = {
  ...FIXED,
  background: '#131313',
  'on-background': '#e5e2e1',
  surface: '#131313',
  'surface-dim': '#131313',
  'surface-bright': '#3a3939',
  'surface-container-lowest': '#0e0e0e',
  'surface-container-low': '#1c1b1b',
  'surface-container': '#201f1f',
  'surface-container-high': '#2a2a2a',
  'surface-container-highest': '#353534',
  'surface-variant': '#353534',
  'surface-tint': '#c0c1ff',
  'on-surface': '#e5e2e1',
  'on-surface-variant': '#c7c4d7',
  'inverse-surface': '#e5e2e1',
  'inverse-on-surface': '#313030',
  outline: '#908fa0',
  'outline-variant': '#464554',
  primary: '#c0c1ff',
  'on-primary': '#1000a9',
  'primary-container': '#8083ff',
  'on-primary-container': '#0d0096',
  'inverse-primary': '#494bd6',
  secondary: '#5de6ff',
  'on-secondary': '#00363e',
  'secondary-container': '#00cbe6',
  'on-secondary-container': '#00515d',
  tertiary: '#b8c4ff',
  'on-tertiary': '#1a2b6a',
  'tertiary-container': '#6473b6',
  'on-tertiary-container': '#00031d',
  error: '#ffb4ab',
  'on-error': '#690005',
  'error-container': '#93000a',
  'on-error-container': '#ffdad6',
  // Glass, hover and divider tints: white on dark, black on light.
  tint: '#ffffff',
  shadow: '#000000',
};

export const LIGHT = {
  ...FIXED,
  background: '#fbf8fd',
  'on-background': '#1b1b1f',
  surface: '#fbf8fd',
  'surface-dim': '#dbd9dd',
  'surface-bright': '#fbf8fd',
  'surface-container-lowest': '#ffffff',
  'surface-container-low': '#f5f2f7',
  'surface-container': '#efedf1',
  'surface-container-high': '#e9e7ec',
  'surface-container-highest': '#e4e1e6',
  'surface-variant': '#e4e1ec',
  'surface-tint': '#494bd6',
  'on-surface': '#1b1b1f',
  'on-surface-variant': '#46464f',
  'inverse-surface': '#303034',
  'inverse-on-surface': '#f2f0f4',
  outline: '#777680',
  'outline-variant': '#c7c5d0',
  primary: '#494bd6',
  'on-primary': '#ffffff',
  'primary-container': '#e1e0ff',
  'on-primary-container': '#07006c',
  'inverse-primary': '#c0c1ff',
  secondary: '#006876',
  'on-secondary': '#ffffff',
  'secondary-container': '#a2eeff',
  'on-secondary-container': '#001f25',
  tertiary: '#4c5c9f',
  'on-tertiary': '#ffffff',
  'tertiary-container': '#dde1ff',
  'on-tertiary-container': '#001354',
  error: '#ba1a1a',
  'on-error': '#ffffff',
  'error-container': '#ffdad6',
  'on-error-container': '#410002',
  tint: '#000000',
  shadow: '#000000',
};

// { primary: '#c0c1ff' } -> { '--c-primary': '192 193 255' }: the form
// rgb(var(--c-primary) / 0.5) needs, so Tailwind's opacity modifiers work.
export function cssVariables(palette) {
  return Object.fromEntries(Object.entries(palette).map(([name, hex]) => [
    `--c-${name}`,
    [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' '),
  ]));
}
