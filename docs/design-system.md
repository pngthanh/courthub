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

| Component     | Variants                                                                                               |
| ------------- | ------------------------------------------------------------------------------------------------------ |
| Button        | `default`, `outline`, `secondary`, `ghost`, `destructive`, `link`; sizes `sm`, `default`, `lg`, `icon` |
| Badge         | `default`, `outline`, `neutral`, `success`, `warning`, `danger`, `info`                                |
| Alert         | `default`, `success`, `warning`, `danger`                                                              |
| Card          | Header, title, description, action, content, footer                                                    |
| Skeleton      | Loading placeholder; the container announces loading to screen readers                                 |
| Input         | Text field, 40 px high; `aria-invalid` turns the border red; read-only fields use the muted surface    |
| Label         | Field label (Radix), always visible: placeholders never replace labels                                 |
| Form          | react-hook-form binding: links label, control, description and message through `id`/`aria-*`           |
| PasswordInput | Input with a show/hide toggle (`aria-pressed`, Vietnamese label)                                       |
| DropdownMenu  | Radix menu: arrow keys, Home/End, Escape, typeahead; used for the account menu                         |
| AlertDialog   | Radix confirmation dialog: focus trapped, Escape and Cancel close it, focus back on the trigger (M4)   |
| NativeSelect  | Styled native `<select>`: keyboard, screen readers and the phone's picker for free (M4)                |
| FormAlert     | Message of a whole form: `role="alert"` for errors, `role="status"` for success                        |
| SubmitButton  | Disabled with a spinner and a "Đang …" label while the request runs, whatever `disabled` it is given   |
| Textarea      | Multi-line field with the Input styles (M5: court description)                                         |
| ListPager     | Previous / next links of a list whose page is in the address (M5)                                      |

The staff's booking grid is added with the module that needs it (front desk).

### Admin area (M4)

- Navigation: a row of tabs that scrolls sideways on phones, a sidebar from 1024 px; links a
  role cannot use are not shown.
- Lists: a table from 768 px (`<caption>`, `<th scope="col">`), the same rows as cards below it,
  so no page scrolls sideways on a phone. Filters live in the address, so a reload or the Back
  button shows the same list.
- Actions that change another person's access (role, lock, unlock) and changes of opening hours
  ask for confirmation in an AlertDialog that says what will happen. The dialog stays open while
  the request runs, the confirm button is disabled meanwhile, and a refusal is shown inside it.
- Status is always written: "Đang hoạt động", "Đã khóa", role names, booking statuses.

### Courts, prices and quotes (M5)

- Money is written in whole đồng with Vietnamese grouping, `80.000 đ` (`formatMoney`); price
  fields accept `100.000`, `100 000` or `100000`.
- Times are Vietnam time on the 30-minute grid, chosen from a list (`NativeSelect`), never typed;
  `24:00` is offered only as an end. A window across midnight is written
  `22:00 06/01/2027 – 06:00 07/01/2027`.
- The price editor checks rows while they are typed and says what is wrong on the row itself
  (overlap, price rule) and under the list (the part of the opening hours without a price); the
  save button stays disabled until the list is valid and changed.
- A refusal that names data in the way (bookings that hold a court, an overlapping window) lists
  it in a danger `Alert` with codes and Vietnam times.
- The quote shows the day type as a badge, one row per price band, then total, deposit and rest,
  next to a note that a quote holds no court.

### Online booking (M6)

- One page, two columns from 1024 px (choice left, price and confirmation right, sticky), stacked
  below. The choice is kept in the address, so a reload or a shared link shows it again.
- Courts are radio cards: a free court for the chosen times can be picked; a busy one is shown
  muted and disabled with "Không trống khung giờ này" (never why: another customer or a
  maintenance reason is not the customer's business), and every card lists its free ranges.
- The price card shows the day type badge, one row per band, total, deposit, rest, the hold
  minutes and the cancellation deadline. It appears only for the exact slot and only after a
  successful answer; while it loads a skeleton takes its place.
- One primary button, "Xác nhận đặt sân". It is disabled until a free court and a price are
  there, and while anything loads or the request runs ("Đang giữ chỗ…", spinner). When the
  outcome is unknown it reads "Thử lại" and a warning alert says that a retry never books twice.
  If the slot shows as taken meanwhile, the alert itself carries the button "Kiểm tra kết quả".
- Refusals are danger alerts with a title that says what happened ("Khung giờ không còn trống",
  "Giá đã thay đổi" with the old and new totals, "Đã đạt số lượt giữ chỗ tối đa" with a link to
  the customer's bookings).
- Booking states are badges with text: "Đang giữ chỗ, chờ đặt cọc" (warning), "Hết giờ giữ chỗ,
  đang chờ xác nhận" (neutral, hold over but not yet `EXPIRED` on the server), "Hết hạn giữ chỗ"
  (neutral), "Đã xác nhận" (success), "Đang chơi" (info), "Đã hoàn thành" (neutral), "Đã hủy" and
  "Vắng mặt" (danger).
- The hold countdown (`m:ss`, tabular figures) sits in a warning alert at the top of the booking,
  with the end time written out; screen readers get the end time, not a number that changes every
  second. No button promises a payment that does not exist yet: a note says the deposit cannot be
  paid online in this version.
- On phones the header keeps "Đặt sân" and the account menu; "Xem giá" moves into the menu.

### Booking screens (M7)

The M6 radio cards and start/end lists are replaced by the steps below; badges, alerts, money
and the countdown keep the M6 rules above.

- **Date bar.** Icon buttons "Ngày trước"/"Ngày sau" (accessible names), the native date field
  with `min`/`max` from the API, and seven quick days ("Hôm nay", "Ngày mai", then T2…CN) as
  toggle buttons with `aria-pressed`. A polite line repeats the chosen date and the window.
- **Slot grid** (`SlotGridView`). An ARIA `grid`: a sticky first column with the court name and
  code, one column per 30-minute slot, hour headers. Each cell is a button named
  "Sân 2, 15:30–16:00, còn trống, chọn làm giờ bắt đầu" (or "đã kín", "không đủ thời lượng tối
  thiểu…", "không còn đặt được", "đang chọn"). States are not colour only: a check icon on the
  chosen slots, a cross and a hatched pattern on taken ones, muted for past ones; a legend sits
  under the grid. One Tab stop; arrows, Home/End and Ctrl+Home/End move; Enter/Space choose.
  The grid scrolls sideways inside its card, never the page.
- **Per-court list** (`CourtSlotList`, default under 768 px). A court select that says how many
  starts are free, then start times as toggle chips grouped Sáng/Chiều/Tối, with a check icon on
  the chosen one. Same actions and content as the grid.
- **Pages and search.** "Sân a–b trên N · trang x/y" with "Trang trước"/"Trang sau"; a search form
  (`role="search"`) sent with its button only; "Bỏ tìm “…”" clears it.
- **Summary card.** Court, date, time "(giờ Việt Nam)", a duration select ("1 giờ 30 phút (đến
  17:00)") and one primary button "Tiếp tục".
- **Confirmation dialog** (`components/ui/dialog.tsx`, Radix). Title "Kiểm tra và giữ chỗ" gets
  the focus on open; focus is trapped; Escape, the close button and "Quay lại chọn giờ" close it
  and return the focus to "Tiếp tục" (or to the conflict alert). While the booking request runs
  it cannot be closed. On phones the content scrolls and the footer with the primary action stays
  at the bottom of the dialog.
- **Conflict.** A danger alert that takes the focus, then "Gợi ý khung còn trống gần 15:30 (1
  giờ)" with the scope searched ("Tìm trong 10 sân của trang 1/3, ngày …") and up to five buttons
  "Sân 4 · 15:30–16:30".
- **Booking detail.** An actions bar: "Làm mới trạng thái", "Đặt thêm sân" and "Cập nhật lúc …
  (giờ máy chủ)". A failed refresh is a warning above the last known data, not an error page.

### Forms

- Validation runs in the browser with the same rules as the API (zod schemas next to the form),
  first when a field is left, then on every change; the API checks everything again.
- Field errors appear under the field in red and are announced through `aria-describedby`;
  after a failed submit the focus moves to the first field to fix.
- Errors that concern the whole form (wrong password, rate limit, network) appear in a
  `FormAlert` above the fields, worded from the API error code, never from the API's English
  message.
- While a request runs, the fields (one `fieldset`) and the submit button are disabled, so a form
  cannot be sent twice.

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
- Before a module is accepted, its pages are checked at 360px (phone), 768px (tablet) and
  1366px (laptop) widths, without horizontal scrolling.
