# MovieMux CSS / Tailwind style convention

Use Tailwind CSS v4 for new ordinary presentation and reuse shared semantic components. It is compiled by the official Vite plugin (matching pinned versions); no CDN or component framework. The CSS-first entry is `src/core/ui/tailwind.css`. Preflight is intentionally omitted so existing reset, native form controls, table and chart behavior remain under MovieMux's control.

- Utilities use the official `tw:` prefix while legacy styles coexist: `tw:flex tw:items-center tw:gap-3 tw:rounded-mm-control`. Use complete literal class names (including conditional classes) so the build can detect them.
- Use semantic tokens, not a competing hardcoded palette: `tw:bg-mm-glass tw:text-mm-text tw:border-mm-border tw:shadow-mm-panel`, `tw:bg-mm-overlay` for readable popovers. Theme switching is inherited from existing `--mm-*` variables; `@theme inline` maps them to utilities.
- For a shared semantic selector consumed by many screens (especially toolbar, table and controls), use `@reference './tailwind.css'` and concise `@apply` in a plain CSS file where it reduces duplication. Keep existing semantic class names used by JavaScript, QA and contextual styles.
- Use ordinary scoped CSS for geometry tied to container queries, complex responsive grid tracks, special pseudo-element blur/gradients, native controls, focus and animation when clearer. Do not add Tailwind directives to Sass; existing Sass can coexist until safely migrated.
- Decorative translucency and blur belong behind the foreground; menu/dialog/tooltips use opaque readable overlay surfaces. Don't filter navigation foreground or add blanket blur everywhere.
- Test both themes, responsive layout and meaningful keyboard/focus behavior. Every new feature/fix/refactor has its own published private OpenSpec before editing.

Official docs: https://tailwindcss.com/docs/installation/framework-guides/nuxt , https://tailwindcss.com/docs/theme , https://tailwindcss.com/docs/preflight .
