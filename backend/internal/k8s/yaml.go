package k8s

import (
	"fmt"
	"sort"
	"strconv"
	"strings"
)

// StripManagedFields removes verbose metadata.managedFields from a Kubernetes resource map.
func StripManagedFields(obj map[string]any) {
	if obj == nil {
		return
	}
	if meta, ok := obj["metadata"].(map[string]any); ok {
		delete(meta, "managedFields")
	}
}

// MaskSecretObject replaces every value in data/stringData of a Secret object with <REDACTED>.
func MaskSecretObject(obj map[string]any) {
	if obj == nil {
		return
	}
	kind, _ := obj["kind"].(string)
	if !strings.EqualFold(kind, "Secret") {
		return
	}
	for _, field := range []string{"data", "stringData"} {
		if m, ok := obj[field].(map[string]any); ok {
			masked := make(map[string]any, len(m))
			for k := range m {
				masked[k] = "<REDACTED>"
			}
			obj[field] = masked
		}
	}
}

// MarshalYAML produces clean, deterministic YAML output from JSON-decoded Go values.
func MarshalYAML(v any) string {
	var b strings.Builder
	writeYAML(&b, v, 0, false)
	out := b.String()
	if !strings.HasSuffix(out, "\n") {
		out += "\n"
	}
	return out
}

func writeYAML(b *strings.Builder, v any, indent int, inline bool) {
	pad := strings.Repeat("  ", indent)
	switch x := v.(type) {
	case nil:
		if !inline {
			b.WriteString(pad)
		}
		b.WriteString("null\n")
	case bool:
		if !inline {
			b.WriteString(pad)
		}
		if x {
			b.WriteString("true\n")
		} else {
			b.WriteString("false\n")
		}
	case float64:
		if !inline {
			b.WriteString(pad)
		}
		if x == float64(int64(x)) {
			b.WriteString(strconv.FormatInt(int64(x), 10))
		} else {
			b.WriteString(strconv.FormatFloat(x, 'f', -1, 64))
		}
		b.WriteByte('\n')
	case int:
		if !inline {
			b.WriteString(pad)
		}
		b.WriteString(strconv.Itoa(x))
		b.WriteByte('\n')
	case int64:
		if !inline {
			b.WriteString(pad)
		}
		b.WriteString(strconv.FormatInt(x, 10))
		b.WriteByte('\n')
	case string:
		if !inline {
			b.WriteString(pad)
		}
		if strings.Contains(x, "\n") {
			b.WriteString("|\n")
			subPad := strings.Repeat("  ", indent+1)
			for _, line := range strings.Split(strings.TrimSuffix(x, "\n"), "\n") {
				b.WriteString(subPad)
				b.WriteString(line)
				b.WriteByte('\n')
			}
		} else {
			b.WriteString(formatYAMLScalar(x))
			b.WriteByte('\n')
		}
	case []any:
		if len(x) == 0 {
			if !inline {
				b.WriteString(pad)
			}
			b.WriteString("[]\n")
			return
		}
		if inline {
			b.WriteByte('\n')
		}
		for _, item := range x {
			switch item.(type) {
			case map[string]any:
				m := item.(map[string]any)
				if len(m) == 0 {
					b.WriteString(pad)
					b.WriteString("- {}\n")
					continue
				}
				keys := sortedKeys(m)
				b.WriteString(pad)
				b.WriteString("- ")
				for idx, k := range keys {
					if idx > 0 {
						b.WriteString(pad)
						b.WriteString("  ")
					}
					b.WriteString(formatYAMLKey(k))
					b.WriteByte(':')
					if isScalar(m[k]) {
						b.WriteByte(' ')
						writeYAML(b, m[k], indent+2, true)
					} else if isEmptyContainer(m[k]) {
						b.WriteByte(' ')
						writeYAML(b, m[k], indent+2, true)
					} else {
						b.WriteByte('\n')
						writeYAML(b, m[k], indent+2, false)
					}
				}
			default:
				b.WriteString(pad)
				b.WriteString("- ")
				writeYAML(b, item, indent+1, true)
			}
		}
	case map[string]any:
		if len(x) == 0 {
			if !inline {
				b.WriteString(pad)
			}
			b.WriteString("{}\n")
			return
		}
		if inline {
			b.WriteByte('\n')
		}
		keys := sortedKeys(x)
		for _, k := range keys {
			val := x[k]
			b.WriteString(pad)
			b.WriteString(formatYAMLKey(k))
			b.WriteByte(':')
			if isScalar(val) || isEmptyContainer(val) {
				b.WriteByte(' ')
				writeYAML(b, val, indent+1, true)
			} else {
				b.WriteByte('\n')
				writeYAML(b, val, indent+1, false)
			}
		}
	default:
		if !inline {
			b.WriteString(pad)
		}
		b.WriteString(formatYAMLScalar(fmt.Sprint(x)))
		b.WriteByte('\n')
	}
}

func isScalar(v any) bool {
	switch v.(type) {
	case nil, bool, float64, int, int64, string:
		return true
	default:
		return false
	}
}

func isEmptyContainer(v any) bool {
	switch x := v.(type) {
	case []any:
		return len(x) == 0
	case map[string]any:
		return len(x) == 0
	default:
		return false
	}
}

func sortedKeys(m map[string]any) []string {
	priority := map[string]int{
		"apiVersion": 0,
		"kind":       1,
		"metadata":   2,
		"spec":       3,
		"data":       4,
		"stringData": 5,
		"status":     99,
	}
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Slice(keys, func(i, j int) bool {
		pi, oki := priority[keys[i]]
		pj, okj := priority[keys[j]]
		if oki && okj {
			return pi < pj
		}
		if oki {
			return true
		}
		if okj {
			return false
		}
		return keys[i] < keys[j]
	})
	return keys
}

func formatYAMLKey(k string) string {
	if k == "" || strings.ContainsAny(k, ": \t\r\n{}[],&*#?|-<>=!%@`\"'") {
		return strconv.Quote(k)
	}
	return k
}

func formatYAMLScalar(s string) string {
	if s == "" {
		return `""`
	}
	lower := strings.ToLower(s)
	if lower == "true" || lower == "false" || lower == "null" || lower == "yes" || lower == "no" || lower == "on" || lower == "off" || lower == "~" {
		return strconv.Quote(s)
	}
	if _, err := strconv.ParseFloat(s, 64); err == nil {
		return strconv.Quote(s)
	}
	if strings.ContainsAny(s, ":{}[],&*#?|-<>=!%@`\"'\t\r\n") || strings.HasPrefix(s, " ") || strings.HasSuffix(s, " ") {
		return strconv.Quote(s)
	}
	return s
}
