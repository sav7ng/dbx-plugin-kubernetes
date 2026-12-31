package service

import (
	"context"
	"fmt"
	"net/http"
	"sort"
	"strings"

	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/k8s"
)

func (s *Service) ListServices(ctx context.Context, namespace, keyword string) ([]k8s.ServiceSummary, *k8s.APIError) {
	path, err := namespacedPath("/api/v1", namespace, "services")
	if err != nil {
		return nil, err
	}
	var list struct {
		Items []map[string]any `json:"items"`
	}
	if err := s.client.ListJSON(ctx, path, nil, k8s.MaxLimit, &list); err != nil {
		return nil, err
	}

	// Best-effort endpoints readiness counts.
	type epCount struct{ ready, notReady int }
	epCounts := map[string]epCount{}
	if epPath, eErr := namespacedPath("/api/v1", namespace, "endpoints"); eErr == nil {
		var epList struct {
			Items []map[string]any `json:"items"`
		}
		if err := s.client.ListJSON(ctx, epPath, nil, k8s.MaxLimit, &epList); err == nil {
			for _, ep := range epList.Items {
				key := getString(ep, "metadata", "namespace") + "/" + getString(ep, "metadata", "name")
				var c epCount
				for _, rawSub := range getSlice(ep, "subsets") {
					sub := asMap(rawSub)
					c.ready += len(asSlice(sub["addresses"]))
					c.notReady += len(asSlice(sub["notReadyAddresses"]))
				}
				epCounts[key] = c
			}
		}
	}

	kw := strings.ToLower(strings.TrimSpace(keyword))
	out := make([]k8s.ServiceSummary, 0, len(list.Items))
	for _, item := range list.Items {
		name := getString(item, "metadata", "name")
		ns := getString(item, "metadata", "namespace")
		if kw != "" && !strings.Contains(strings.ToLower(name), kw) && !strings.Contains(strings.ToLower(ns), kw) {
			continue
		}
		ports := make([]string, 0)
		for _, rawP := range getSlice(item, "spec", "ports") {
			p := asMap(rawP)
			port := getInt(p, "port")
			proto := getString(p, "protocol")
			if proto == "" {
				proto = "TCP"
			}
			nodePort := getInt(p, "nodePort")
			if nodePort > 0 {
				ports = append(ports, fmt.Sprintf("%d:%d/%s", port, nodePort, proto))
			} else {
				ports = append(ports, fmt.Sprintf("%d/%s", port, proto))
			}
		}
		extIPs := make([]string, 0)
		for _, raw := range getSlice(item, "spec", "externalIPs") {
			if str, ok := raw.(string); ok {
				extIPs = append(extIPs, str)
			}
		}
		for _, rawLB := range getSlice(item, "status", "loadBalancer", "ingress") {
			m := asMap(rawLB)
			if ip := getString(m, "ip"); ip != "" {
				extIPs = append(extIPs, ip)
			} else if host := getString(m, "hostname"); host != "" {
				extIPs = append(extIPs, host)
			}
		}
		c := epCounts[ns+"/"+name]
		out = append(out, k8s.ServiceSummary{
			Name:              name,
			Namespace:         ns,
			Type:              getString(item, "spec", "type"),
			ClusterIP:         getString(item, "spec", "clusterIP"),
			ExternalIPs:       extIPs,
			Ports:             ports,
			Selector:          getStringMap(item, "spec", "selector"),
			ReadyEndpoints:    c.ready,
			NotReadyEndpoints: c.notReady,
			CreationTimestamp: getString(item, "metadata", "creationTimestamp"),
		})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Namespace != out[j].Namespace {
			return out[i].Namespace < out[j].Namespace
		}
		return out[i].Name < out[j].Name
	})
	return out, nil
}

func (s *Service) GetServiceEndpoints(ctx context.Context, namespace, name string) (*k8s.EndpointsDetail, *k8s.APIError) {
	encNS, err := k8s.EncodeSegment(namespace)
	if err != nil {
		return nil, err
	}
	encName, err := k8s.EncodeSegment(name)
	if err != nil {
		return nil, err
	}
	var ep map[string]any
	if err := s.client.DoJSON(ctx, http.MethodGet, fmt.Sprintf("/api/v1/namespaces/%s/endpoints/%s", encNS, encName), nil, nil, &ep); err != nil {
		return nil, err
	}
	detail := &k8s.EndpointsDetail{
		Name:      name,
		Namespace: namespace,
		Addresses: []k8s.EndpointAddressItem{},
		Ports:     []string{},
	}
	for _, rawSub := range getSlice(ep, "subsets") {
		sub := asMap(rawSub)
		for _, rawA := range asSlice(sub["addresses"]) {
			a := asMap(rawA)
			target := ""
			if tr := getMap(a, "targetRef"); tr != nil {
				target = getString(tr, "kind") + "/" + getString(tr, "name")
			}
			detail.Addresses = append(detail.Addresses, k8s.EndpointAddressItem{
				IP:       getString(a, "ip"),
				NodeName: getString(a, "nodeName"),
				Target:   target,
				Ready:    true,
			})
		}
		for _, rawA := range asSlice(sub["notReadyAddresses"]) {
			a := asMap(rawA)
			target := ""
			if tr := getMap(a, "targetRef"); tr != nil {
				target = getString(tr, "kind") + "/" + getString(tr, "name")
			}
			detail.Addresses = append(detail.Addresses, k8s.EndpointAddressItem{
				IP:       getString(a, "ip"),
				NodeName: getString(a, "nodeName"),
				Target:   target,
				Ready:    false,
			})
		}
		for _, rawP := range asSlice(sub["ports"]) {
			p := asMap(rawP)
			proto := getString(p, "protocol")
			if proto == "" {
				proto = "TCP"
			}
			detail.Ports = append(detail.Ports, fmt.Sprintf("%s:%d/%s", getString(p, "name"), getInt(p, "port"), proto))
		}
	}
	return detail, nil
}

func (s *Service) ListIngresses(ctx context.Context, namespace, keyword string) ([]k8s.IngressSummary, *k8s.APIError) {
	path, err := namespacedPath("/apis/networking.k8s.io/v1", namespace, "ingresses")
	if err != nil {
		return nil, err
	}
	var list struct {
		Items []map[string]any `json:"items"`
	}
	if err := s.client.ListJSON(ctx, path, nil, k8s.MaxLimit, &list); err != nil {
		return nil, err
	}
	kw := strings.ToLower(strings.TrimSpace(keyword))
	out := make([]k8s.IngressSummary, 0, len(list.Items))
	for _, item := range list.Items {
		name := getString(item, "metadata", "name")
		ns := getString(item, "metadata", "namespace")
		hosts := make([]string, 0)
		rules := make([]k8s.IngressRuleSummary, 0)
		for _, rawRule := range getSlice(item, "spec", "rules") {
			rm := asMap(rawRule)
			host := getString(rm, "host")
			if host != "" {
				hosts = append(hosts, host)
			}
			for _, rawP := range getSlice(rm, "http", "paths") {
				pm := asMap(rawP)
				svcName := getString(pm, "backend", "service", "name")
				svcPortNum := getInt(pm, "backend", "service", "port", "number")
				svcPortName := getString(pm, "backend", "service", "port", "name")
				svcPort := svcPortName
				if svcPortNum > 0 {
					svcPort = fmt.Sprintf("%d", svcPortNum)
				}
				rules = append(rules, k8s.IngressRuleSummary{
					Host:        host,
					Path:        getString(pm, "path"),
					PathType:    getString(pm, "pathType"),
					Backend:     svcName,
					ServicePort: svcPort,
				})
			}
		}
		if kw != "" && !strings.Contains(strings.ToLower(name), kw) && !strings.Contains(strings.ToLower(strings.Join(hosts, " ")), kw) {
			continue
		}
		addrs := make([]string, 0)
		for _, rawLB := range getSlice(item, "status", "loadBalancer", "ingress") {
			m := asMap(rawLB)
			if ip := getString(m, "ip"); ip != "" {
				addrs = append(addrs, ip)
			} else if h := getString(m, "hostname"); h != "" {
				addrs = append(addrs, h)
			}
		}
		out = append(out, k8s.IngressSummary{
			Name:              name,
			Namespace:         ns,
			IngressClass:      getString(item, "spec", "ingressClassName"),
			Hosts:             hosts,
			TLS:               len(getSlice(item, "spec", "tls")) > 0,
			Rules:             rules,
			Addresses:         addrs,
			CreationTimestamp: getString(item, "metadata", "creationTimestamp"),
		})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Namespace != out[j].Namespace {
			return out[i].Namespace < out[j].Namespace
		}
		return out[i].Name < out[j].Name
	})
	return out, nil
}
