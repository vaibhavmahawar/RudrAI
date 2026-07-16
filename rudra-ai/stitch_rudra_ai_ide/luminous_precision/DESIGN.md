---
name: Luminous Precision
colors:
  surface: '#f9f9ff'
  surface-dim: '#d3daef'
  surface-bright: '#f9f9ff'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f1f3ff'
  surface-container: '#e9edff'
  surface-container-high: '#e1e8fd'
  surface-container-highest: '#dce2f7'
  on-surface: '#141b2b'
  on-surface-variant: '#424754'
  inverse-surface: '#293040'
  inverse-on-surface: '#edf0ff'
  outline: '#727785'
  outline-variant: '#c2c6d6'
  surface-tint: '#005ac2'
  primary: '#0058be'
  on-primary: '#ffffff'
  primary-container: '#2170e4'
  on-primary-container: '#fefcff'
  inverse-primary: '#adc6ff'
  secondary: '#4648d4'
  on-secondary: '#ffffff'
  secondary-container: '#6063ee'
  on-secondary-container: '#fffbff'
  tertiary: '#924700'
  on-tertiary: '#ffffff'
  tertiary-container: '#b75b00'
  on-tertiary-container: '#fffbff'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#d8e2ff'
  primary-fixed-dim: '#adc6ff'
  on-primary-fixed: '#001a42'
  on-primary-fixed-variant: '#004395'
  secondary-fixed: '#e1e0ff'
  secondary-fixed-dim: '#c0c1ff'
  on-secondary-fixed: '#07006c'
  on-secondary-fixed-variant: '#2f2ebe'
  tertiary-fixed: '#ffdcc6'
  tertiary-fixed-dim: '#ffb786'
  on-tertiary-fixed: '#311400'
  on-tertiary-fixed-variant: '#723600'
  background: '#f9f9ff'
  on-background: '#141b2b'
  surface-variant: '#dce2f7'
typography:
  headline-lg:
    fontFamily: Geist
    fontSize: 32px
    fontWeight: '600'
    lineHeight: 40px
    letterSpacing: -0.02em
  headline-md:
    fontFamily: Geist
    fontSize: 24px
    fontWeight: '600'
    lineHeight: 32px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Geist
    fontSize: 20px
    fontWeight: '600'
    lineHeight: 28px
  body-lg:
    fontFamily: Geist
    fontSize: 16px
    fontWeight: '400'
    lineHeight: 24px
  body-md:
    fontFamily: Geist
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 20px
  label-md:
    fontFamily: Geist
    fontSize: 12px
    fontWeight: '500'
    lineHeight: 16px
    letterSpacing: 0.02em
  code-sm:
    fontFamily: jetbrainsMono
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 18px
rounded:
  sm: 0.125rem
  DEFAULT: 0.25rem
  md: 0.375rem
  lg: 0.5rem
  xl: 0.75rem
  full: 9999px
spacing:
  base: 4px
  unit-1: 4px
  unit-2: 8px
  unit-3: 12px
  unit-4: 16px
  unit-6: 24px
  unit-8: 32px
  unit-12: 48px
  gutter: 16px
  margin-mobile: 16px
  margin-desktop: 32px
---

## Brand & Style

The design system evolves into a high-clarity, high-utility technical interface. It targets developers and technical operators who require maximum legibility and a distraction-free environment. 

The aesthetic is **Minimalist-Technical**, drawing heavy inspiration from modern engineering tools. It prioritizes white space, surgical precision in alignment, and a sophisticated "airy" quality. By utilizing high-contrast typography against stark white surfaces, the UI evokes a sense of intellectual clarity and professional reliability. The emotional response is one of controlled efficiency and "speed of thought" interaction.

## Colors

The palette transition centers on a "Paper & Ink" philosophy. The primary workspace is absolute white (`#FFFFFF`), while structural depth is defined by a rigorous hierarchy of cool grays. 

- **Primary Action**: Electric Blue (`#3b82f6`) is reserved for the highest intent actions, providing a singular point of focus.
- **Surfaces**: Use `#F9FAFB` for sidebars or secondary navigation areas and `#F3F4F6` for subtle grouping containers or input backgrounds.
- **Typography**: Headings use Deep Slate (`#111827`) for maximum punch. Body text uses Medium Gray (`#4B5563`) to reduce optical fatigue during long reading sessions.
- **Lines**: Borders and dividers must remain faint (`#E5E7EB`) to maintain the "airy" feel without losing structure.

## Typography

The design system utilizes **Geist** for all UI elements to reinforce the technical and minimal aesthetic. Its geometric purity and tight tracking make it ideal for data-dense interfaces.

- **Scale**: Use a tight scale to maximize information density.
- **Letter Spacing**: Apply slight negative tracking to larger headlines to maintain a "locked-in" professional look.
- **Code**: For technical data strings, logs, or snippets, fallback to **JetBrains Mono** to distinguish raw data from UI labels.
- **Contrast**: Ensure all `body-md` text maintains at least a 4.5:1 contrast ratio against `#F9FAFB` surfaces.

## Layout & Spacing

The layout follows a **Fluid-Fixed Hybrid** model. Navigation and sidebars are fixed-width to ensure tool accessibility, while the primary content area is fluid with a maximum readable width of 1200px.

- **Rhythm**: A strict 4px grid system governs all padding and margins. 
- **Density**: Prefer `unit-4` (16px) for standard component padding to maintain the "airy" feel.
- **Breakpoints**: 
  - Mobile (<768px): Single column, margins reduced to 16px. 
  - Desktop (>1024px): Multi-pane view with persistent side-nav.

## Elevation & Depth

This design system eschews traditional heavy shadows in favor of **Tonal Layering** and **Low-Contrast Outlines**.

- **Level 0 (Base)**: `#FFFFFF` - The main canvas.
- **Level 1 (Subtle)**: `#F9FAFB` with a 1px border of `#E5E7EB`. Used for sidebars and card backgrounds.
- **Level 2 (Floating)**: Used for dropdowns and modals. Use a very soft, diffused ambient shadow: `0 4px 12px rgba(0, 0, 0, 0.05)` combined with a 1px `#E5E7EB` border to define the edge against white backgrounds.
- **Interactive Depth**: Use a slight background shift to `#F3F4F6` on hover for interactive elements, rather than increasing shadow.

## Shapes

The shape language is **Soft-Technical**. A base radius of `0.25rem` (4px) is applied to buttons, inputs, and small components. This creates a modern, slightly approachable feel without sacrificing the precise, "engineered" look of sharp corners. Large containers or modals may scale up to `0.5rem` (8px) for `rounded-lg`.

## Components

- **Buttons**:
  - **Primary**: Solid `#3b82f6` with white text. No gradient. 
  - **Secondary**: White background, 1px `#E5E7EB` border, Slate text.
- **Inputs**: Use `#FFFFFF` with a 1px `#E5E7EB` border. On focus, the border shifts to `#3b82f6` with a subtle 2px outer glow of the same color at 10% opacity.
- **Chips/Badges**: Use `#F3F4F6` background with `label-md` typography. Status indicators should use small 6px dots in semantic colors (Green for success, Amber for warning).
- **Cards**: Minimal styling. A simple 1px `#E5E7EB` border on a `#FFFFFF` surface. No shadow unless the card is draggable or floating.
- **Lists**: Rows separated by 1px `#F3F4F6` horizontal lines. Hover state uses a full row background of `#F9FAFB`.
- **Command Menu**: A centered modal with a `0.5rem` radius, featuring a search input at the top and a `#F9FAFB` section for keyboard shortcuts.