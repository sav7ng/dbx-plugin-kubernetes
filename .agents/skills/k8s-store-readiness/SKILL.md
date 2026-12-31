---
name: k8s-store-readiness
description: Verify DBX Store metadata, deterministic .dbxp packaging cleanliness, version parity, and brand logo conformance.
---

# Kubernetes Store Readiness

1. Verify version parity across `manifest.json`, `.dbx-store.json`, `backend/main.go`, and `ui-src/package.json`.
2. Verify `.dbx-store.json` includes `Apache-2.0`, `zh-CN` localization, and minimal permissions.
3. Run `node scripts/package-target.mjs` and inspect archive entries with `unzip -l` to confirm `openspec/`, `.agents/`, `ui-src/`, and `.git/` are excluded.
4. Run `node ../scripts/verify-logos.mjs` and confirm `dbx-plugin-kubernetes` passes all 3 SVG checks.
