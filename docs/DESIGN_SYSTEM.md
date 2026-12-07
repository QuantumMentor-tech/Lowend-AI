# Design system

Tokens live in `src/renderer/styles.css` as CSS variables plus Tailwind v4 `@theme` names. The typed
components live in `src/renderer/design-system/`. Existing screens are migrated gradually; new screens
must use these primitives.

## Tokens

- **Colours:** `background`, `surface`, `surface-raised`, `border`, `text`, `text-muted`, `primary`,
  `success`, `warning`, `danger`, `info`. Dark is the default; `.dark` on `<html>` and the light theme
  are both supported.
- **Spacing:** 4/8 px scale plus `gutter` (16 px) and `section` (24 px).
- **Radius:** `sm`, `md`, `lg`, `xl`, `pill`.
- **Type:** `title`, `section`, `body`, `caption`.
- **Elevation:** `shadow-raised`, `shadow-overlay`.
- **Focus:** `--ds-focus` ring, 2 px visible outline.
- **Motion:** `fast` 120 ms, `base` 200 ms, `slow` 320 ms; `prefers-reduced-motion` collapses them.
- **Rules:** no inline pixel values in screens; use token classes.

## Components

All components are typed React exports with props documented in code:

| Component | Key props |
| --- | --- |
| `Button` | `variant: primary/secondary/ghost/danger`, `size`, `loading`, `disabled`, `icon` |
| `IconButton` | `label` (required), `icon`, `variant`, `size` |
| `Badge` | `tone: neutral/success/warning/danger/info/tier`, `icon`, children |
| `Card` | `children`, `className`, `as` |
| `ListRow` | title/subtitle/leading/trailing, selected/disabled, `onClick` |
| `ProgressBar` | `value: number \| null` (null = indeterminate), `label` |
| `Stepper` | `steps`, `current` |
| `Tabs` | `tabs`, `value`, `onChange` (arrow-key navigation) |
| `SegmentedControl` | `options`, `value`, `onChange`, `label` |
| `Tooltip` | `label`, children |
| `Popover` | `trigger`, children, `label` (Escape/outside closes) |
| `Menu` | overflow `items` with danger/disabled/icon |
| `Dialog` | `open`, `onClose`, `title`, `footer` (Escape closes) |
| `Drawer` | `open`, `onClose`, `title`, `side` |
| `Toast` | `tone`, `message`, `onClose` |
| `EmptyState` | title, body, icon, action |
| `Skeleton` | `lines`, `label` |
| `SearchInput` | `value`, `onChange`, `label`, placeholder |
| `Banner` | `tone`, title, children, action |
| `KeyValueList` | `rows: { label, value, mono? }[]` |

## Rules

1. One primary action per card or row. Secondary actions go in the `...` `Menu`.
2. Every status has an icon and text, never colour alone.
3. Minimum interactive target is 36 px.
4. Text contrast is at least 4.5:1; use the semantic text tokens.
5. Every interactive element is keyboard reachable with the token focus ring.
6. All strings come from `src/renderer/i18n/*.json`.
7. No inline pixel values in screens; use spacing/radius/type tokens.

## Developer gallery

Open `index.html#/dev/ui-kit` (hidden from the sidebar). It shows tokens, every component and every
state in both themes. `tests/e2e/ui-kit.spec.ts` captures dark/light snapshots with animations disabled.
