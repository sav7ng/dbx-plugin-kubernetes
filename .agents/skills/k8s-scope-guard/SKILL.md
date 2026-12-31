---
name: k8s-scope-guard
description: Enforce dbx-plugin-kubernetes v1 scope boundaries, zero-dep Go rule, API bounds, and Release Manager orchestration compatibility.
---

# Kubernetes Scope Guard

1. Check the active change's `01-requirements-summary.md` and `08-tasks.md`.
2. Ensure changes stay within Sprint 2 scope (no external Go deps in `backend/go.mod`, no destructive UI delete buttons for Namespace/Node/Deployment, loopback-only `127.0.0.1` port-forward, read-only CRD/Helm views).
3. Verify all Kubernetes list queries clamp `limit` (default 200, max 500), Pod logs cap at 512KB, and `metrics.k8s.io` / RBAC 403 degrade gracefully.
4. Preserve backward compatibility for the Release Manager orchestration primitives (`check_cluster_readiness`, `rollout_image_and_wait`, `get_resource_yaml`).
