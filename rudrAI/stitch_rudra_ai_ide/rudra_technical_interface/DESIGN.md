---
name: Rudra Technical Interface
colors:
  surface: '#131313'
  surface-dim: '#131313'
  surface-bright: '#393939'
  surface-container-lowest: '#0e0e0e'
  surface-container-low: '#1b1c1c'
  surface-container: '#1f2020'
  surface-container-high: '#2a2a2a'
  surface-container-highest: '#353535'
  on-surface: '#e4e2e1'
  on-surface-variant: '#c2c6d6'
  inverse-surface: '#e4e2e1'
  inverse-on-surface: '#303030'
  outline: '#8c909f'
  outline-variant: '#424754'
  surface-tint: '#adc6ff'
  primary: '#adc6ff'
  on-primary: '#002e6a'
  primary-container: '#4d8eff'
  on-primary-container: '#00285d'
  inverse-primary: '#005ac2'
  secondary: '#d0bcff'
  on-secondary: '#3c0091'
  secondary-container: '#571bc1'
  on-secondary-container: '#c4abff'
  tertiary: '#c9c6c5'
  on-tertiary: '#313030'
  tertiary-container: '#929090'
  on-tertiary-container: '#2a2a29'
  error: '#ffb4ab'
  on-error: '#690005'
  error-container: '#93000a'
  on-error-container: '#ffdad6'
  primary-fixed: '#d8e2ff'
  primary-fixed-dim: '#adc6ff'
  on-primary-fixed: '#001a42'
  on-primary-fixed-variant: '#004395'
  secondary-fixed: '#e9ddff'
  secondary-fixed-dim: '#d0bcff'
  on-secondary-fixed: '#23005c'
  on-secondary-fixed-variant: '#5516be'
  tertiary-fixed: '#e5e2e1'
  tertiary-fixed-dim: '#c9c6c5'
  on-tertiary-fixed: '#1c1b1b'
  on-tertiary-fixed-variant: '#474646'
  background: '#131313'
  on-background: '#e4e2e1'
  surface-variant: '#353535'
typography:
  display-lg:
    fontFamily: Geist
    fontSize: 48px
    fontWeight: '600'
    lineHeight: 56px
    letterSpacing: -0.02em
  headline-md:
    fontFamily: Geist
    fontSize: 24px
    fontWeight: '500'
    lineHeight: 32px
    letterSpacing: -0.01em
  headline-md-mobile:
    fontFamily: Geist
    fontSize: 20px
    fontWeight: '500'
    lineHeight: 28px
  body-base:
    fontFamily: Geist
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 24px
  code-base:
    fontFamily: JetBrains Mono
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 20px
  label-sm:
    fontFamily: Geist
    fontSize: 12px
    fontWeight: '500'
    lineHeight: 16px
    letterSpacing: 0.02em
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  unit: 4px
  gutter: 16px
  margin-desktop: 24px
  margin-mobile: 16px
  container-max: 1440px
---

## Brand & Style

This design system is engineered for high-performance software engineering environments. The brand personality is technical, precise, and intellectually focused, aiming to reduce cognitive load during complex coding sessions.

The visual style merges **Minimalism** with **Glassmorphism** and **Tonal Layering**. It draws heavy inspiration from high-end developer tools, utilizing a "Deep Dark" aesthetic where depth is conveyed through subtle border luminescence and monochromatic surface shifts rather than heavy shadows. The emotional response should be one of "Flow State"—calm, authoritative, and frictionless. 

Key attributes include:
- **Precision-First:** Every element is aligned to a strict grid.
- **Subdued Atmosphere:** Deep charcoal bases prevent eye strain during long-night sessions.
- **Focused Accents:** Electric Blue and Deep Purple are used sparingly to denote action and AI-augmented intelligence respectively.

## Colors

The palette is anchored in a true-dark spectrum to maximize contrast for syntax highlighting. 

- **Primary (Electric Blue):** Reserved for primary actions, active states, and system notifications.
- **Secondary (Deep Purple):** Exclusively signifies AI-driven features, code suggestions, and "Magic" interactions.
- **Neutrals:** The background (#0A0A0A) serves as the "void," while the Surface (#161616) provides the container for primary workspace elements. 
- **Typography Colors:** Primary text uses a high-contrast off-white (#EDEDED) to remain legible without being jarring. Secondary text (#A1A1A1) is used for metadata and inactive UI states.

## Typography

Typography in this design system prioritizes scanning and technical clarity. **Geist** provides a clean, geometric sans-serif aesthetic for the interface, while **JetBrains Mono** is utilized for any data, code, or terminal output.

- **Headlines:** Use tight letter-spacing and medium weights to appear "engineered."
- **Body:** Set at 14px for the IDE workspace to maximize information density while maintaining readability.
- **Mono:** Used for file paths, variable names within prose, and the editor itself. 
- **Scale:** On mobile, large display type should scale down significantly (approx 30%) to maintain structural integrity.

## Layout & Spacing

The layout utilizes a **Fixed-Fluid Hybrid** model. The main IDE editor is a fluid region, while sidebars (File Explorer, AI Chat, Debugger) occupy fixed widths (typically 260px - 320px).

- **Grid:** A 4px baseline grid governs all internal padding.
- **Rhythm:** Use 8px (2 units) for related elements and 16px (4 units) for distinct sections.
- **Responsive:** On mobile, sidebars collapse into bottom sheets or full-screen overlays. The primary code view remains the priority, utilizing a 16px safe margin on the horizontal axis.

## Elevation & Depth

Depth is achieved through **Tonal Layers** and **Subtle Outlines** rather than traditional shadows.

- **Level 0 (Background):** #0A0A0A - The base layer.
- **Level 1 (Panels):** #161616 - Floating panels or sidebars. These feature a 1px solid border (#262626).
- **Level 2 (Popovers/Menus):** #1C1C1C - Elevated states like dropdowns or command palettes. These use a slightly brighter border (#333333) and a very soft, 20% opacity black shadow to create a "lift" effect.
- **AI-State:** Elements touched by AI (Secondary color) use a subtle glow effect (2px blur, Deep Purple at 15% opacity) to signify their enhanced nature.

## Shapes

The design system employs a **Rounded** corner strategy to soften the technical edge of the interface.

- **Standard Elements:** 8px (0.5rem) for buttons, input fields, and small cards.
- **Large Containers:** 16px (1rem) for main editor windows and secondary panels.
- **Outer Shells:** 24px (1.5rem) for large dashboard cards or onboarding modals.
- **Consistency:** All nested elements should have a border-radius 2px smaller than their parent to maintain visual concentricity.

## Components

### Buttons
- **Primary:** Electric Blue background, white text. No gradient. 8px radius.
- **Ghost/Tertiary:** No background, #A1A1A1 text. Transitions to #EDEDED text and #1F1F1F background on hover.
- **AI Action:** Deep Purple background with a subtle "shimmer" animation for active processing states.

### Inputs & Search
- **Command Palette:** Large, centered, 16px padding. #161616 background with a 1px #3B82F6 border when focused.
- **Form Fields:** #0A0A0A background, 1px #262626 border. Labels are always 12px Medium, #A1A1A1.

### Chips & Badges
- **Status Badges:** Small, pill-shaped. Use low-opacity fills of semantic colors (e.g., Green for 'Success' at 10% opacity) with high-saturation text.

### Cards & Code Blocks
- **Cards:** #161616 background, 1px #262626 border. Header and Body separated by a 1px line.
- **Code Syntax:** High-contrast palette (Pastels like mint, soft pink, and light blue) against the #0A0A0A editor background.

### Lists
- **File Tree:** 8px padding-left per nesting level. Active file uses a subtle Electric Blue left-border (2px) and a #1F1F1F row highlight.