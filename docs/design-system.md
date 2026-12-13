# CourtHub design system

The design tokens live in `apps/web/src/app/globals.css`. Components use semantic Tailwind
utilities (`bg-primary`, `text-muted-foreground`, `border-input`, ...) and never raw colour values,
so the brand can change in one place.

## Principles

- Light, calm and professional: a SaaS tool people use for hours at a front desk.
- One brand colour (dark green) used for primary actions and brand accents only.
- No gradients, no glassmorphism, motion only where it explains a state change, and
  `prefers-reduced-motion` is respected.
- Icons come from Lucide; emoji are never used as icons.
- Status is never conveyed by colour alone: every badge and alert also has a text label.
- Vietnamese interface, English code.

## Colour tokens

Contrast ratios follow WCAG 2.2: at least 4.5:1 for text, 3:1 for the boundary of form controls.

| Token                          | Value                 | Use                                    | Contrast              |
| ------------------------------ | --------------------- | -------------------------------------- | --------------------- |
| `background`                   | `#F8FAFC`             | Page background                        |                       |
| `foreground`                   | `#0F172A`             | Main text                              | 17.1:1 on background  |
| `card`                         | `#FFFFFF`             | Cards, header, dialogs                 |                       |
| `primary`                      | `#166534`             | Primary buttons, links, focus ring     | 7.1:1 with white text |
| `primary-foreground`           | `#FFFFFF`             | Text on primary                        |                       |
| `accent` / `accent-foreground` | `#DCFCE7` / `#14532D` | Hover backgrounds, icon tiles          | 8.3:1                 |
| `muted` / `muted-foreground`   | `#F1F5F9` / `#475569` | Secondary surfaces / secondary text    | 7.2:1 on background   |
| `border`                       | `#E2E8F0`             | Dividers and card borders (decorative) |                       |
| `input`                        | `#8492A6`             | Borders of inputs and outline buttons  | 3.2:1 on white        |
| `ring`                         | `#166534`             | Keyboard focus outline                 |                       |
| `destructive`                  | `#B91C1C`             | Destructive actions                    | 6.5:1 with white text |

### Status colours

Used by badges, alerts and, from M6, booking states.

| Status  | Background (`*-subtle`) | Text (`*-subtle-foreground`) | Contrast |
| ------- | ----------------------- | ---------------------------- | -------- |
| Success | `#DCFCE7`               | `#166534`                    | 6.5:1    |
| Warning | `#FEF3C7`               | `#92400E`                    | 6.4:1    |
| Danger  | `#FEE2E2`               | `#991B1B`                    | 6.8:1    |
| Info    | `#DBEAFE`               | `#1E40AF`                    | 7.2:1    |
| Neutral | `#F1F5F9`               | `#334155`                    | 9.5:1    |

## Typography

- Font: **Be Vietnam Pro** (weights 400, 500, 600, 700), self-hosted through
  `@fontsource/be-vietnam-pro`, with a system-font fallback.
- Scale (Tailwind): `text-xs` 12px for badges, `text-sm` 14px for secondary text and tables,
  `text-base` 16px body, `text-lg` 18px card titles, `text-2xl`–`text-4xl` page titles.
- Weights: 400 body, 500 labels and buttons, 600 titles, 700 page headings.

## Spacing, radius, elevation

- Spacing follows Tailwind's 4px scale; cards use 24px (`p-6`) padding, page gutters 16–24px.
- Radius: `--radius` = 8px (`rounded-lg`) for cards, 6px (`rounded-md`) for buttons, inputs and
  badges.
- Elevation: borders first; `shadow-sm` only on cards.

## Components

Built on shadcn/ui (copied into `apps/web/src/components/ui`, MIT licence) and adjusted to the
tokens above.

| Component | Variants                                                                                               |
| --------- | ------------------------------------------------------------------------------------------------------ |
| Button    | `default`, `outline`, `secondary`, `ghost`, `destructive`, `link`; sizes `sm`, `default`, `lg`, `icon` |
| Badge     | `default`, `outline`, `neutral`, `success`, `warning`, `danger`, `info`                                |
| Alert     | `default`, `warning`, `danger`                                                                         |
| Card      | Header, title, description, action, content, footer                                                    |
| Skeleton  | Loading placeholder; the container announces loading to screen readers                                 |

Forms, dialogs, tables and the booking grid are added with the modules that need them.

## Required states

Every screen that loads data shows: **loading** (skeletons shaped like the content),
**empty** (what is missing and what to do), **error** (Vietnamese message chosen from the API
error code, plus the request id when available) and **success** feedback for actions.

## Accessibility checklist

- All interactive elements are reachable with Tab and show a visible focus ring.
- A "skip to main content" link is the first focusable element of every page.
- Icons are decorative (`aria-hidden`) unless they are the only content of a control, in which
  case the control has an accessible name.
- Live regions (`aria-live="polite"`) announce asynchronous status changes.
- Before a module is accepted, its pages are checked at 390px (phone), 768px (tablet) and
  1366px (laptop) widths.
