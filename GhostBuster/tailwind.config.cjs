/**
 * Tailwind theme for GhostBuster, copied from the Stitch design export (the design system's colors,
 * radii, spacing, type scale, and motion tokens). Pages under src/pages use these classes so they
 * match the mockups exactly.
 */
const config = {
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        'accent': '#8B89D2',
        'lavender-soft': '#F2EFFF',
        'lavender-border': '#E2DFFF',
        'success': '#1F7A53',
        'success-container': '#E8F5EE',
        'warning': '#9A5B13',
        'warning-container': '#FDF3E6',
        'light-primary': '#3D35B5',
        'light-on-primary': '#FFFFFF',
        'light-primary-container': '#E2DFFF',
        'light-on-primary-container': '#1D166B',
        'light-secondary': '#58579B',
        'light-on-secondary': '#FFFFFF',
        'light-secondary-container': '#F2EFFF',
        'light-on-secondary-container': '#3A3778',
        'light-tertiary': '#7E3000',
        'light-on-tertiary': '#FFFFFF',
        'light-tertiary-container': '#FFEDE6',
        'light-on-tertiary-container': '#571F00',
        'light-error': '#BA1A1A',
        'light-on-error': '#FFFFFF',
        'light-error-container': '#FFDAD6',
        'light-on-error-container': '#93000A',
        'light-background': '#FAF9F6',
        'light-on-background': '#161B2E',
        'light-surface': '#FAF9F6',
        'light-surface-dim': '#E8E5DE',
        'light-surface-bright': '#FFFFFF',
        'light-surface-container-lowest': '#FFFFFF',
        'light-surface-container-low': '#F5F3EE',
        'light-surface-container': '#EFECE5',
        'light-surface-container-high': '#E8E4DC',
        'light-surface-container-highest': '#E1DDD3',
        'light-on-surface': '#161B2E',
        'light-surface-variant': '#EAE7F5',
        'light-on-surface-variant': '#4B5268',
        'light-outline': '#72788D',
        'light-outline-variant': '#E2DFD7',
        'light-inverse-surface': '#1F2437',
        'light-inverse-on-surface': '#F5F3EE',
        'light-inverse-primary': '#C3C0FF',
        'light-shadow': '#161B2E',
        'light-scrim': '#161B2E',
        'dark-primary': '#C3C0FF',
        'dark-on-primary': '#1D00A5',
        'dark-primary-container': '#3D35B5',
        'dark-on-primary-container': '#E2DFFF',
        'dark-secondary': '#C3C0FF',
        'dark-on-secondary': '#2A276A',
        'dark-secondary-container': '#413F82',
        'dark-on-secondary-container': '#E2DFFF',
        'dark-tertiary': '#FFB695',
        'dark-on-tertiary': '#571F00',
        'dark-tertiary-container': '#7E3000',
        'dark-on-tertiary-container': '#FFDBCC',
        'dark-error': '#FFB4AB',
        'dark-on-error': '#690005',
        'dark-error-container': '#93000A',
        'dark-on-error-container': '#FFDAD6',
        'dark-background': '#131520',
        'dark-on-background': '#ECEDF4',
        'dark-surface': '#131520',
        'dark-surface-dim': '#10121B',
        'dark-surface-bright': '#2A2E42',
        'dark-surface-container-lowest': '#0D0F18',
        'dark-surface-container-low': '#191C2A',
        'dark-surface-container': '#1F2333',
        'dark-surface-container-high': '#272B3E',
        'dark-surface-container-highest': '#30354B',
        'dark-on-surface': '#ECEDF4',
        'dark-surface-variant': '#30354B',
        'dark-on-surface-variant': '#B8BDD0',
        'dark-outline': '#8A90A6',
        'dark-outline-variant': '#2F3448',
        'dark-inverse-surface': '#ECEDF4',
        'dark-inverse-on-surface': '#191C2A',
        'dark-inverse-primary': '#3D35B5',
        'dark-shadow': '#000000',
        'dark-scrim': '#000000',
      },
      borderRadius: {
        'sm': '6px',
        'DEFAULT': '10px',
        'md': '12px',
        'lg': '16px',
        'xl': '20px',
        'full': '9999px',
      },
      spacing: {
        'gutter-xs': '4px',
        'gutter-sm': '8px',
        'gutter-md': '16px',
        'gutter-lg': '24px',
        'gutter-xl': '32px',
        'section': '40px',
        'page-margin': '32px',
      },
      fontFamily: {
        'display': ['"Wix Madefor Display"', 'sans-serif'],
        'headline': ['"Wix Madefor Display"', 'sans-serif'],
        'title': ['"Instrument Sans"', 'sans-serif'],
        'body': ['"Instrument Sans"', 'sans-serif'],
        'label': ['"Instrument Sans"', 'sans-serif'],
        'mono': ['"Spline Sans Mono"', 'monospace'],
      },
      fontSize: {
        'display-lg': ['36px', { lineHeight: '44px', letterSpacing: '-0.5px', fontWeight: '600' }],
        'display-lg-mobile': ['28px', { lineHeight: '34px', letterSpacing: '-0.25px', fontWeight: '600' }],
        'headline-lg': ['28px', { lineHeight: '36px', letterSpacing: '-0.35px', fontWeight: '600' }],
        'headline-md': ['22px', { lineHeight: '28px', letterSpacing: '-0.2px', fontWeight: '600' }],
        'headline-sm': ['18px', { lineHeight: '24px', letterSpacing: '-0.1px', fontWeight: '600' }],
        'title-lg': ['16px', { lineHeight: '22px', letterSpacing: '0px', fontWeight: '600' }],
        'title-md': ['15px', { lineHeight: '20px', letterSpacing: '0px', fontWeight: '600' }],
        'title-sm': ['13px', { lineHeight: '18px', letterSpacing: '0px', fontWeight: '600' }],
        'body-lg': ['15px', { lineHeight: '22px', letterSpacing: '0px', fontWeight: '400' }],
        'body-md': ['14px', { lineHeight: '20px', letterSpacing: '0px', fontWeight: '400' }],
        'body-sm': ['13px', { lineHeight: '18px', letterSpacing: '0px', fontWeight: '400' }],
        'label-lg': ['13px', { lineHeight: '18px', letterSpacing: '0.1px', fontWeight: '500' }],
        'label-md': ['12px', { lineHeight: '16px', letterSpacing: '0.15px', fontWeight: '500' }],
        'label-sm': ['11px', { lineHeight: '14px', letterSpacing: '0.25px', fontWeight: '500' }],
        'mono-sm': ['12px', { lineHeight: '16px', letterSpacing: '0px', fontWeight: '400' }],
      },
      transitionDuration: {
        'state-change': '120ms',
        'surface-enter': '220ms',
        'surface-exit': '150ms',
      },
      transitionDelay: {
        'state-change': '0ms',
        'surface-enter': '0ms',
        'surface-exit': '0ms',
      },
      transitionTimingFunction: {
        'state-change': 'ease-out',
        'surface-enter': 'cubic-bezier(0.2, 0, 0, 1)',
        'surface-exit': 'cubic-bezier(0.3, 0, 1, 1)',
      },
    },
  },
};

/*
 * Light/dark: every page class like bg-light-surface or text-lavender-soft points at a CSS
 * variable. :root holds the light value and html[data-theme="dark"] (set by applyTheme in
 * src/theme.js from Settings > Appearance) swaps in the design's dark palette, so pages need no
 * dark: variants. Opacity modifiers (bg-lavender-soft/60) still work.
 */
const SHARED_DARK = {
  'accent': '#A9A7F0',
  'lavender-soft': '#24233F',
  'lavender-border': '#38366A',
  'success': '#6FD3A2',
  'success-container': '#13301F',
  'warning': '#F0B566',
  'warning-container': '#3A2A12',
}
const channels = (hex) => {
  const h = hex.replace('#', '')
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).join(' ')
}
const palette = config.theme.extend.colors
const lightVars = {}
const darkVars = {}
for (const [name, value] of Object.entries({ ...palette })) {
  if (name.startsWith('dark-')) continue
  const token = name.replace(/^light-/, '')
  const dark = name.startsWith('light-') ? palette[`dark-${token}`] : SHARED_DARK[name]
  if (!dark) continue
  lightVars[`--gb-c-${name}`] = channels(value)
  darkVars[`--gb-c-${name}`] = channels(dark)
  palette[name] = `rgb(var(--gb-c-${name}) / <alpha-value>)`
}

config.content = ["./index.html", "./src/**/*.{js,jsx}"];
config.plugins = [
  require("@tailwindcss/forms"),
  require("@tailwindcss/container-queries"),
  ({ addBase }) => addBase({ ':root': lightVars, 'html[data-theme="dark"]': darkVars }),
];

module.exports = config;
