package mcp

// ToolDescriptor matches the DBX mcp/tools response schema.
type ToolDescriptor struct {
	Name        string         `json:"name"`
	Title       string         `json:"title,omitempty"`
	Description string         `json:"description"`
	InputSchema map[string]any `json:"inputSchema"`
	Annotations map[string]any `json:"annotations,omitempty"`
}

func readAnnotations() map[string]any {
	return map[string]any{"readOnlyHint": true, "destructiveHint": false}
}

func writeAnnotations() map[string]any {
	return map[string]any{"readOnlyHint": false, "destructiveHint": false}
}

func destructiveAnnotations() map[string]any {
	return map[string]any{"readOnlyHint": false, "destructiveHint": true}
}

func objSchema(props map[string]any, required ...string) map[string]any {
	if props == nil {
		props = map[string]any{}
	}
	schema := map[string]any{
		"type":       "object",
		"properties": props,
	}
	if len(required) > 0 {
		schema["required"] = required
	}
	return schema
}

func strProp(desc string) map[string]any {
	return map[string]any{"type": "string", "description": desc}
}

func intProp(desc string) map[string]any {
	return map[string]any{"type": "integer", "description": desc}
}

func boolProp(desc string) map[string]any {
	return map[string]any{"type": "boolean", "description": desc}
}

func strArrayProp(desc string) map[string]any {
	return map[string]any{
		"type":        "array",
		"description": desc,
		"items":       map[string]any{"type": "string"},
	}
}

// Tools returns the canonical 38 MCP tools across 7 toolsets.
// Must remain strictly in sync with manifest.json contributions[mcp].tools.
func Tools() []ToolDescriptor {
	return []ToolDescriptor{
		// cluster (5)
		{
			Name:        "get_cluster_overview",
			Title:       "Get Cluster Overview",
			Description: "Fetch Kubernetes cluster version, node counts, pod phase summary, workload counts, Metrics Server availability, and recent Warning events.",
			InputSchema: objSchema(map[string]any{
				"namespace": strProp("Optional namespace filter. Omit for all namespaces."),
			}),
			Annotations: readAnnotations(),
		},
		{
			Name:        "list_nodes",
			Title:       "List Cluster Nodes",
			Description: "List Kubernetes nodes with Ready status, roles, unschedulable flag, kubelet version, pod counts, and capacity/usage metrics.",
			InputSchema: objSchema(nil),
			Annotations: readAnnotations(),
		},
		{
			Name:        "get_node",
			Title:       "Get Node Details",
			Description: "Fetch detailed metadata, conditions, taints, and scheduled pods for a specific node.",
			InputSchema: objSchema(map[string]any{
				"name": strProp("Node name."),
			}, "name"),
			Annotations: readAnnotations(),
		},
		{
			Name:        "cordon_node",
			Title:       "Cordon or Uncordon Node",
			Description: "Mark a Kubernetes node unschedulable (cordon) or schedulable again (uncordon).",
			InputSchema: objSchema(map[string]any{
				"name":          strProp("Node name."),
				"unschedulable": boolProp("True to cordon (disable scheduling), false to uncordon."),
			}, "name", "unschedulable"),
			Annotations: writeAnnotations(),
		},
		{
			Name:        "drain_node",
			Title:       "Drain Node Safely",
			Description: "Cordon a node and evict eligible pods via policy/v1 Eviction (skipping DaemonSet/mirror/terminated pods). Requires full access.",
			InputSchema: objSchema(map[string]any{
				"name": strProp("Node name."),
			}, "name"),
			Annotations: destructiveAnnotations(),
		},
		{
			Name:        "list_namespaces",
			Title:       "List Namespaces",
			Description: "List all Kubernetes namespaces with status and creation timestamp.",
			InputSchema: objSchema(nil),
			Annotations: readAnnotations(),
		},
		{
			Name:        "list_quotas",
			Title:       "List ResourceQuotas",
			Description: "List Kubernetes ResourceQuotas with hard limits and used counts.",
			InputSchema: objSchema(map[string]any{
				"namespace": strProp("Optional namespace filter."),
			}),
			Annotations: readAnnotations(),
		},

		// workloads (8)
		{
			Name:        "list_workloads",
			Title:       "List Workloads",
			Description: "List Kubernetes workloads (Deployment, StatefulSet, DaemonSet, Job, or CronJob) optionally filtered by namespace and keyword.",
			InputSchema: objSchema(map[string]any{
				"kind":      strProp("Workload kind: Deployment, StatefulSet, DaemonSet, Job, or CronJob."),
				"namespace": strProp("Optional namespace filter. Omit for all namespaces."),
				"keyword":   strProp("Optional case-insensitive substring filter on name."),
			}, "kind"),
			Annotations: readAnnotations(),
		},
		{
			Name:        "get_workload",
			Title:       "Get Workload Details",
			Description: "Fetch workload summary, spec (managedFields stripped), owned pods, events, and Deployment ReplicaSet revision history.",
			InputSchema: objSchema(map[string]any{
				"kind":      strProp("Workload kind: Deployment, StatefulSet, DaemonSet, Job, or CronJob."),
				"namespace": strProp("Namespace name."),
				"name":      strProp("Workload name."),
			}, "kind", "namespace", "name"),
			Annotations: readAnnotations(),
		},
		{
			Name:        "scale_workload",
			Title:       "Scale Workload",
			Description: "Scale a Deployment or StatefulSet to a target replica count (0-200).",
			InputSchema: objSchema(map[string]any{
				"kind":      strProp("Deployment or StatefulSet."),
				"namespace": strProp("Namespace name."),
				"name":      strProp("Workload name."),
				"replicas":  intProp("Desired replica count between 0 and 200."),
			}, "kind", "namespace", "name", "replicas"),
			Annotations: writeAnnotations(),
		},
		{
			Name:        "restart_workload",
			Title:       "Rollout Restart Workload",
			Description: "Trigger a rolling restart of a Deployment, StatefulSet, or DaemonSet by updating the restartedAt annotation.",
			InputSchema: objSchema(map[string]any{
				"kind":      strProp("Deployment, StatefulSet, or DaemonSet."),
				"namespace": strProp("Namespace name."),
				"name":      strProp("Workload name."),
			}, "kind", "namespace", "name"),
			Annotations: writeAnnotations(),
		},
		{
			Name:        "update_workload_image",
			Title:       "Update Workload Image",
			Description: "Update the container image of a Deployment, StatefulSet, or DaemonSet.",
			InputSchema: objSchema(map[string]any{
				"kind":      strProp("Deployment, StatefulSet, or DaemonSet."),
				"namespace": strProp("Namespace name."),
				"name":      strProp("Workload name."),
				"container": strProp("Optional container name (defaults to the first container)."),
				"image":     strProp("New container image reference with tag or digest."),
			}, "kind", "namespace", "name", "image"),
			Annotations: writeAnnotations(),
		},
		{
			Name:        "rollback_deployment",
			Title:       "Rollback Deployment",
			Description: "Roll back a Deployment to a previous ReplicaSet revision.",
			InputSchema: objSchema(map[string]any{
				"namespace": strProp("Namespace name."),
				"name":      strProp("Deployment name."),
				"revision":  intProp("Target revision number. Omit or 0 to roll back to the previous revision."),
			}, "namespace", "name"),
			Annotations: writeAnnotations(),
		},
		{
			Name:        "trigger_cronjob",
			Title:       "Trigger CronJob Manually",
			Description: "Instantiate a one-off Job immediately from a CronJob jobTemplate.",
			InputSchema: objSchema(map[string]any{
				"namespace": strProp("Namespace name."),
				"name":      strProp("CronJob name."),
			}, "namespace", "name"),
			Annotations: writeAnnotations(),
		},
		{
			Name:        "suspend_cronjob",
			Title:       "Suspend or Resume CronJob",
			Description: "Toggle spec.suspend on a CronJob to pause or resume scheduled runs.",
			InputSchema: objSchema(map[string]any{
				"namespace": strProp("Namespace name."),
				"name":      strProp("CronJob name."),
				"suspend":   boolProp("True to pause scheduling, false to resume."),
			}, "namespace", "name", "suspend"),
			Annotations: writeAnnotations(),
		},
		{
			Name:        "list_hpas",
			Title:       "List HorizontalPodAutoscalers",
			Description: "List autoscaling/v2 HPAs with target ref, min/max/current/desired replicas, and metrics summary.",
			InputSchema: objSchema(map[string]any{
				"namespace": strProp("Optional namespace filter."),
				"keyword":   strProp("Optional name filter."),
			}),
			Annotations: readAnnotations(),
		},
		{
			Name:        "delete_workload",
			Title:       "Delete Workload",
			Description: "Permanently delete a Kubernetes workload (Deployment, StatefulSet, DaemonSet, Job, or CronJob). Requires full access.",
			InputSchema: objSchema(map[string]any{
				"kind":      strProp("Workload kind."),
				"namespace": strProp("Namespace name."),
				"name":      strProp("Workload name."),
			}, "kind", "namespace", "name"),
			Annotations: destructiveAnnotations(),
		},

		// pods (5)
		{
			Name:        "list_pods",
			Title:       "List Pods",
			Description: "List Kubernetes Pods with phase, ready container counts, restarts, node, and IP.",
			InputSchema: objSchema(map[string]any{
				"namespace":     strProp("Optional namespace filter. Omit for all namespaces."),
				"keyword":       strProp("Optional substring filter on name, node, or status."),
				"nodeName":      strProp("Optional filter by spec.nodeName."),
				"labelSelector": strProp("Optional Kubernetes label selector (e.g. 'app=web')."),
				"limit":         intProp("Maximum items to return (default 200, max 500)."),
			}),
			Annotations: readAnnotations(),
		},
		{
			Name:        "get_pod",
			Title:       "Get Pod Details",
			Description: "Fetch detailed Pod metadata, container states, events, and spec (sensitive env values masked).",
			InputSchema: objSchema(map[string]any{
				"namespace": strProp("Namespace name."),
				"name":      strProp("Pod name."),
			}, "namespace", "name"),
			Annotations: readAnnotations(),
		},
		{
			Name:        "get_pod_logs",
			Title:       "Get Pod Logs",
			Description: "Fetch redacted Pod container logs (capped at 512KB), with optional previous container, tailLines, and timestamps.",
			InputSchema: objSchema(map[string]any{
				"namespace":    strProp("Namespace name."),
				"name":         strProp("Pod name."),
				"container":    strProp("Optional container or initContainer name."),
				"previous":     boolProp("True to fetch logs from the previously terminated container instance."),
				"tailLines":    intProp("Number of trailing lines (1-2000, default 200)."),
				"sinceSeconds": intProp("Optional relative duration in seconds."),
				"timestamps":   boolProp("Include RFC3339 timestamps per line."),
			}, "namespace", "name"),
			Annotations: readAnnotations(),
		},
		{
			Name:        "list_events",
			Title:       "List Events",
			Description: "List Kubernetes Events sorted newest first, optionally filtered by namespace and type (Normal/Warning).",
			InputSchema: objSchema(map[string]any{
				"namespace": strProp("Optional namespace filter."),
				"eventType": strProp("Optional type filter: Normal or Warning."),
				"limit":     intProp("Maximum items to return (default 200, max 500)."),
			}),
			Annotations: readAnnotations(),
		},
		{
			Name:        "exec_pod_command",
			Title:       "Execute Command in Pod",
			Description: "Run a bounded non-interactive command inside a Pod container (timeout 1-30s, output redacted and capped at 64KB). Requires full access.",
			InputSchema: objSchema(map[string]any{
				"namespace":      strProp("Namespace name."),
				"name":           strProp("Pod name."),
				"container":      strProp("Optional container name."),
				"command":        strArrayProp("Command argv array (e.g. ['ls', '-la', '/app'])."),
				"timeoutSeconds": intProp("Execution timeout in seconds (default 15, max 30)."),
			}, "namespace", "name", "command"),
			Annotations: destructiveAnnotations(),
		},
		{
			Name:        "delete_pod",
			Title:       "Delete Pod",
			Description: "Delete (recreate if controller-managed) a Kubernetes Pod. Requires full access.",
			InputSchema: objSchema(map[string]any{
				"namespace": strProp("Namespace name."),
				"name":      strProp("Pod name."),
			}, "namespace", "name"),
			Annotations: destructiveAnnotations(),
		},

		// network (3)
		{
			Name:        "list_services",
			Title:       "List Services",
			Description: "List Kubernetes Services with type, ClusterIP, external IPs, ports, and ready/not-ready Endpoints counts.",
			InputSchema: objSchema(map[string]any{
				"namespace": strProp("Optional namespace filter."),
				"keyword":   strProp("Optional name filter."),
			}),
			Annotations: readAnnotations(),
		},
		{
			Name:        "get_service_endpoints",
			Title:       "Get Service Endpoints",
			Description: "Fetch ready and not-ready backend Endpoint addresses for a Service.",
			InputSchema: objSchema(map[string]any{
				"namespace": strProp("Namespace name."),
				"name":      strProp("Service name."),
			}, "namespace", "name"),
			Annotations: readAnnotations(),
		},
		{
			Name:        "list_ingresses",
			Title:       "List Ingresses",
			Description: "List Kubernetes Ingress rules, classes, hosts, TLS status, and backend services.",
			InputSchema: objSchema(map[string]any{
				"namespace": strProp("Optional namespace filter."),
				"keyword":   strProp("Optional name or host filter."),
			}),
			Annotations: readAnnotations(),
		},
		{
			Name:        "list_network_policies",
			Title:       "List NetworkPolicies",
			Description: "List Kubernetes NetworkPolicies with podSelector, policyTypes, and ingress/egress rule counts.",
			InputSchema: objSchema(map[string]any{
				"namespace": strProp("Optional namespace filter."),
				"keyword":   strProp("Optional name filter."),
			}),
			Annotations: readAnnotations(),
		},

		// configs (4)
		{
			Name:        "list_configmaps",
			Title:       "List ConfigMaps",
			Description: "List Kubernetes ConfigMaps with key counts and key names.",
			InputSchema: objSchema(map[string]any{
				"namespace": strProp("Optional namespace filter."),
				"keyword":   strProp("Optional name filter."),
			}),
			Annotations: readAnnotations(),
		},
		{
			Name:        "get_configmap",
			Title:       "Get ConfigMap",
			Description: "Fetch full key/value data for a specific ConfigMap.",
			InputSchema: objSchema(map[string]any{
				"namespace": strProp("Namespace name."),
				"name":      strProp("ConfigMap name."),
			}, "namespace", "name"),
			Annotations: readAnnotations(),
		},
		{
			Name:        "list_secrets",
			Title:       "List Secrets Metadata",
			Description: "List Kubernetes Secret metadata, type, and key names ONLY. Secret values are never exposed via MCP.",
			InputSchema: objSchema(map[string]any{
				"namespace": strProp("Optional namespace filter."),
				"keyword":   strProp("Optional name filter."),
			}),
			Annotations: readAnnotations(),
		},
		{
			Name:        "list_storage",
			Title:       "List Storage Resources",
			Description: "List PersistentVolumeClaims (pvc), PersistentVolumes (pv), or StorageClasses (storageclass).",
			InputSchema: objSchema(map[string]any{
				"kind":      strProp("Storage resource kind: pvc, pv, or storageclass."),
				"namespace": strProp("Optional namespace filter (for pvc)."),
			}),
			Annotations: readAnnotations(),
		},

		// extensions (4)
		{
			Name:        "list_crds",
			Title:       "List CustomResourceDefinitions",
			Description: "List Kubernetes CustomResourceDefinitions (apiextensions.k8s.io/v1) with group, kind, plural, scope, and preferred version.",
			InputSchema: objSchema(map[string]any{
				"keyword": strProp("Optional case-insensitive filter on CRD name, group, or kind."),
			}),
			Annotations: readAnnotations(),
		},
		{
			Name:        "list_custom_resources",
			Title:       "List Custom Resources",
			Description: "List instances of a CustomResourceDefinition by group, version, and plural (read-only).",
			InputSchema: objSchema(map[string]any{
				"group":     strProp("API group (e.g. 'cert-manager.io')."),
				"version":   strProp("API version (e.g. 'v1')."),
				"plural":    strProp("Resource plural name (e.g. 'certificates')."),
				"namespace": strProp("Optional namespace for namespaced CRDs."),
				"keyword":   strProp("Optional substring filter on name."),
				"limit":     intProp("Maximum items to return (default 200, max 500)."),
			}, "group", "version", "plural"),
			Annotations: readAnnotations(),
		},
		{
			Name:        "list_helm_releases",
			Title:       "List Helm v3 Releases",
			Description: "List Helm v3 releases decoded read-only from helm.sh/release.v1 Secrets (metadata only, no values or manifests).",
			InputSchema: objSchema(map[string]any{
				"namespace": strProp("Optional namespace filter."),
				"keyword":   strProp("Optional filter on release name or chart name."),
			}),
			Annotations: readAnnotations(),
		},
		{
			Name:        "get_helm_release",
			Title:       "Get Helm v3 Release Details",
			Description: "Fetch Helm v3 release history, notes, redacted values YAML, and resource index (never returns Secret manifest values).",
			InputSchema: objSchema(map[string]any{
				"namespace": strProp("Namespace name."),
				"name":      strProp("Helm release name."),
			}, "namespace", "name"),
			Annotations: readAnnotations(),
		},

		// release (3)
		{
			Name:        "check_cluster_readiness",
			Title:       "Check Cluster Readiness Gate",
			Description: "Atomic pre-release gate checking API reachability, minimum Ready schedulable nodes, target workloads health, and CrashLoop/ImagePull pods.",
			InputSchema: objSchema(map[string]any{
				"namespace":     strProp("Target namespace (defaults to 'default')."),
				"workloads":     strArrayProp("Optional workload refs like 'order-api' or 'StatefulSet/redis'."),
				"minReadyNodes": intProp("Minimum schedulable Ready nodes required (default 1)."),
			}),
			Annotations: readAnnotations(),
		},
		{
			Name:        "rollout_image_and_wait",
			Title:       "Rollout Image and Wait",
			Description: "Update a Deployment or StatefulSet container image and wait up to 600s for rollout completion; returns failing pod events and redacted log tail on timeout.",
			InputSchema: objSchema(map[string]any{
				"kind":           strProp("Deployment or StatefulSet (default Deployment)."),
				"namespace":      strProp("Namespace name."),
				"name":           strProp("Workload name."),
				"container":      strProp("Optional container name (defaults to first container)."),
				"image":          strProp("Target container image reference."),
				"timeoutSeconds": intProp("Timeout in seconds (default 180, max 600)."),
			}, "namespace", "name", "image"),
			Annotations: writeAnnotations(),
		},
		{
			Name:        "get_resource_yaml",
			Title:       "Get Resource YAML",
			Description: "Fetch a Kubernetes resource rendered as clean YAML (managedFields stripped). Secret data/stringData values are ALWAYS masked as <REDACTED>.",
			InputSchema: objSchema(map[string]any{
				"kind":      strProp("Resource kind (e.g. Deployment, Pod, Service, ConfigMap, Secret, Ingress, Node, PVC)."),
				"namespace": strProp("Namespace name (omit for cluster-scoped kinds like Node, Namespace, PV, StorageClass)."),
				"name":      strProp("Resource name."),
			}, "kind", "name"),
			Annotations: readAnnotations(),
		},
	}
}

func ListResponse() map[string]any {
	return map[string]any{"tools": Tools()}
}
