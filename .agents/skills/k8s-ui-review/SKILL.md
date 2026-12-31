---
name: k8s-ui-review
description: Review React 18 + Ant Design 5 UI changes for DBX sandbox compliance, theme polarity guard, Secret masking, YAML Diff, and SafeHtml usage.
---

# Kubernetes UI Review

1. Read `.agents/rules/k8s-react-antd-quality.mdc`.
2. Verify `MemoryRouter`, `base: "./"`, no native `alert`/`confirm`/`prompt`, no external CDNs, no top-bar read-only lock, and no UI Delete buttons for Namespace/Node/Deployment.
3. Verify `themeTokens` are passed ONLY in `auto` mode and pass luminance polarity checks in `theme.ts`.
4. Verify Secrets are masked by default, YAML Apply requires `js-yaml` validation + Diff confirmation Modal, and all external HTML passes through `SafeHtml`.
5. Verify table explicit column widths + `scroll.x` + `ellipsis`, global Namespace persistence, and inline SVG uses `k8s-nav-*` IDs with `sav7ng-ceramic-halo`.
