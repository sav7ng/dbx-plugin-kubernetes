package k8s

import (
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

const maxKubeconfigBytes = 2 * 1024 * 1024

type ParsedKubeconfig struct {
	CurrentContext string   `json:"currentContext"`
	ActiveContext  string   `json:"activeContext"`
	Contexts       []string `json:"contexts"`
	Server         string   `json:"server"`
	Namespace      string   `json:"namespace,omitempty"`
	AuthType       string   `json:"authType"`
	InsecureTLS    bool     `json:"insecureTls"`
	BearerToken    string   `json:"-"`
	Username       string   `json:"-"`
	Password       string   `json:"-"`
	CACertPEM      []byte   `json:"-"`
	ClientCertPEM  []byte   `json:"-"`
	ClientKeyPEM   []byte   `json:"-"`
}

type kubeconfigDoc struct {
	CurrentContext string              `json:"current-context"`
	Clusters       []kubeconfigCluster `json:"clusters"`
	Contexts       []kubeconfigContext `json:"contexts"`
	Users          []kubeconfigUser    `json:"users"`
}

type kubeconfigCluster struct {
	Name    string `json:"name"`
	Cluster struct {
		Server                   string `json:"server"`
		CertificateAuthorityData string `json:"certificate-authority-data"`
		CertificateAuthority     string `json:"certificate-authority"`
		InsecureSkipTLSVerify    bool   `json:"insecure-skip-tls-verify"`
	} `json:"cluster"`
}

type kubeconfigContext struct {
	Name    string `json:"name"`
	Context struct {
		Cluster   string `json:"cluster"`
		User      string `json:"user"`
		Namespace string `json:"namespace"`
	} `json:"context"`
}

type kubeconfigUser struct {
	Name string `json:"name"`
	User struct {
		Token                 string         `json:"token"`
		Username              string         `json:"username"`
		Password              string         `json:"password"`
		ClientCertificateData string         `json:"client-certificate-data"`
		ClientKeyData         string         `json:"client-key-data"`
		ClientCertificate     string         `json:"client-certificate"`
		ClientKey             string         `json:"client-key"`
		Exec                  map[string]any `json:"exec"`
		AuthProvider          map[string]any `json:"auth-provider"`
	} `json:"user"`
}

// LoadKubeconfigFile reads a local kubeconfig file with size limit and ~ expansion.
func LoadKubeconfigFile(rawPath string) (string, string, *APIError) {
	p := strings.TrimSpace(rawPath)
	if p == "" {
		return "", "", NewError(ErrInvalidParams, "未提供 Kubeconfig 文件路径或内容")
	}
	if strings.HasPrefix(p, "~/") || p == "~" {
		if home, err := os.UserHomeDir(); err == nil {
			if p == "~" {
				p = home
			} else {
				p = filepath.Join(home, p[2:])
			}
		}
	}
	cleaned := filepath.Clean(p)
	info, err := os.Stat(cleaned)
	if err != nil {
		return "", "", NewError(ErrInvalidParams, "无法访问 Kubeconfig 文件，请检查路径或直接粘贴内容")
	}
	if info.IsDir() {
		return "", "", NewError(ErrInvalidParams, "Kubeconfig 路径不能是目录")
	}
	if info.Size() > maxKubeconfigBytes {
		return "", "", NewError(ErrInvalidParams, "Kubeconfig 文件过大（上限 2MB）")
	}
	data, err := os.ReadFile(cleaned)
	if err != nil {
		return "", "", NewError(ErrInvalidParams, "读取 Kubeconfig 文件失败")
	}
	return string(data), filepath.Dir(cleaned), nil
}

// ParseKubeconfig parses a JSON or standard YAML kubeconfig without external dependencies.
func ParseKubeconfig(raw, desiredContext, baseDir string) (*ParsedKubeconfig, *APIError) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil, NewError(ErrInvalidParams, "Kubeconfig 内容为空")
	}
	var doc kubeconfigDoc
	if strings.HasPrefix(trimmed, "{") {
		if err := json.Unmarshal([]byte(trimmed), &doc); err != nil {
			return nil, NewError(ErrInvalidParams, "无法解析 JSON 格式的 Kubeconfig")
		}
	} else {
		doc = parseKubeconfigYAML(trimmed)
	}
	if len(doc.Contexts) == 0 && len(doc.Clusters) == 0 {
		return nil, NewError(ErrInvalidParams, "Kubeconfig 缺少有效的 contexts 或 clusters 配置")
	}

	ctxNames := make([]string, 0, len(doc.Contexts))
	for _, c := range doc.Contexts {
		if c.Name != "" {
			ctxNames = append(ctxNames, c.Name)
		}
	}

	activeCtxName := strings.TrimSpace(desiredContext)
	if activeCtxName == "" {
		activeCtxName = strings.TrimSpace(doc.CurrentContext)
	}
	if activeCtxName == "" && len(doc.Contexts) > 0 {
		activeCtxName = doc.Contexts[0].Name
	}

	var activeCtx *kubeconfigContext
	for i := range doc.Contexts {
		if doc.Contexts[i].Name == activeCtxName {
			activeCtx = &doc.Contexts[i]
			break
		}
	}
	if activeCtx == nil {
		return nil, NewError(ErrInvalidParams, "未找到指定的 kubeconfig context："+activeCtxName)
	}

	var cluster *kubeconfigCluster
	for i := range doc.Clusters {
		if doc.Clusters[i].Name == activeCtx.Context.Cluster {
			cluster = &doc.Clusters[i]
			break
		}
	}
	if cluster == nil || strings.TrimSpace(cluster.Cluster.Server) == "" {
		return nil, NewError(ErrInvalidParams, "context 引用的 cluster 或 server 地址缺失："+activeCtx.Context.Cluster)
	}

	serverURL, urlErr := BuildServerURL("", cluster.Cluster.Server, 0)
	if urlErr != nil {
		return nil, urlErr
	}

	parsed := &ParsedKubeconfig{
		CurrentContext: doc.CurrentContext,
		ActiveContext:  activeCtxName,
		Contexts:       ctxNames,
		Server:         serverURL,
		Namespace:      strings.TrimSpace(activeCtx.Context.Namespace),
		InsecureTLS:    cluster.Cluster.InsecureSkipTLSVerify,
		AuthType:       "anonymous",
	}

	if caData := strings.TrimSpace(cluster.Cluster.CertificateAuthorityData); caData != "" {
		decoded, err := base64.StdEncoding.DecodeString(stripWS(caData))
		if err != nil {
			return nil, NewError(ErrInvalidParams, "cluster.certificate-authority-data 不是有效的 base64")
		}
		parsed.CACertPEM = decoded
	} else if caFile := strings.TrimSpace(cluster.Cluster.CertificateAuthority); caFile != "" && baseDir != "" {
		if data, err := readReferencedFile(baseDir, caFile); err == nil {
			parsed.CACertPEM = data
		}
	}

	var user *kubeconfigUser
	for i := range doc.Users {
		if doc.Users[i].Name == activeCtx.Context.User {
			user = &doc.Users[i]
			break
		}
	}
	if user != nil {
		if len(user.User.Exec) > 0 || len(user.User.AuthProvider) > 0 {
			return nil, NewError(
				ErrInvalidParams,
				"暂不支持执行 kubeconfig 中的 exec / auth-provider 外部命令插件，请改用 Bearer Token 或静态客户端证书（client-certificate-data / client-key-data）",
			)
		}
		if user.User.ClientCertificateData != "" || user.User.ClientKeyData != "" {
			cert, err := base64.StdEncoding.DecodeString(stripWS(user.User.ClientCertificateData))
			if err != nil || len(cert) == 0 {
				return nil, NewError(ErrInvalidParams, "user.client-certificate-data 无效")
			}
			key, err := base64.StdEncoding.DecodeString(stripWS(user.User.ClientKeyData))
			if err != nil || len(key) == 0 {
				return nil, NewError(ErrInvalidParams, "user.client-key-data 无效")
			}
			parsed.ClientCertPEM = cert
			parsed.ClientKeyPEM = key
			parsed.AuthType = "client_cert"
		} else if user.User.ClientCertificate != "" && user.User.ClientKey != "" && baseDir != "" {
			cert, cErr := readReferencedFile(baseDir, user.User.ClientCertificate)
			key, kErr := readReferencedFile(baseDir, user.User.ClientKey)
			if cErr != nil || kErr != nil {
				return nil, NewError(ErrInvalidParams, "读取 kubeconfig 引用的客户端证书或私钥文件失败")
			}
			parsed.ClientCertPEM = cert
			parsed.ClientKeyPEM = key
			parsed.AuthType = "client_cert"
		} else if tok := strings.TrimSpace(user.User.Token); tok != "" {
			parsed.BearerToken = tok
			parsed.AuthType = "token"
		} else if user.User.Username != "" && user.User.Password != "" {
			parsed.Username = user.User.Username
			parsed.Password = user.User.Password
			parsed.AuthType = "basic"
		}
	}

	return parsed, nil
}

func readReferencedFile(baseDir, ref string) ([]byte, error) {
	p := strings.TrimSpace(ref)
	if !filepath.IsAbs(p) {
		p = filepath.Join(baseDir, p)
	}
	cleaned := filepath.Clean(p)
	info, err := os.Stat(cleaned)
	if err != nil || info.IsDir() || info.Size() > maxKubeconfigBytes {
		return nil, os.ErrNotExist
	}
	return os.ReadFile(cleaned)
}

func stripWS(s string) string {
	return strings.Map(func(r rune) rune {
		if r == ' ' || r == '\t' || r == '\r' || r == '\n' {
			return -1
		}
		return r
	}, s)
}

// parseKubeconfigYAML implements a targeted, indentation-aware YAML subset parser for standard kubeconfig files.
func parseKubeconfigYAML(raw string) kubeconfigDoc {
	var doc kubeconfigDoc
	lines := strings.Split(strings.ReplaceAll(raw, "\r\n", "\n"), "\n")

	section := ""
	subSection := ""
	var curCluster *kubeconfigCluster
	var curContext *kubeconfigContext
	var curUser *kubeconfigUser

	flush := func() {
		if curCluster != nil {
			doc.Clusters = append(doc.Clusters, *curCluster)
			curCluster = nil
		}
		if curContext != nil {
			doc.Contexts = append(doc.Contexts, *curContext)
			curContext = nil
		}
		if curUser != nil {
			doc.Users = append(doc.Users, *curUser)
			curUser = nil
		}
	}

	for _, rawLine := range lines {
		line := stripYAMLComment(rawLine)
		trimmed := strings.TrimSpace(line)
		if trimmed == "" || trimmed == "---" || trimmed == "..." {
			continue
		}
		indent := countLeadingSpaces(line)

		// List item start: "- key: val" or "- name: ..." (may appear at indent 0 or indented under section).
		if strings.HasPrefix(trimmed, "- ") {
			itemRest := strings.TrimSpace(trimmed[2:])
			if indent <= 2 {
				flush()
				subSection = ""
				switch section {
				case "clusters":
					curCluster = &kubeconfigCluster{}
				case "contexts":
					curContext = &kubeconfigContext{}
				case "users":
					curUser = &kubeconfigUser{}
				}
				if k, v, ok := splitYAMLPair(itemRest); ok {
					applyKubeconfigItemField(section, &subSection, curCluster, curContext, curUser, k, v)
				}
				continue
			}
			// Nested list item inside exec/auth-provider - ignored safely (marker already captured).
			continue
		}

		if indent == 0 {
			k, v, ok := splitYAMLPair(trimmed)
			if !ok {
				continue
			}
			flush()
			subSection = ""
			switch k {
			case "current-context":
				doc.CurrentContext = unquoteYAML(v)
				section = ""
			case "clusters", "contexts", "users":
				section = k
			default:
				section = ""
			}
			continue
		}

		k, v, ok := splitYAMLPair(trimmed)
		if !ok {
			continue
		}
		// Reset sub-section only when opening a new sub-object (empty value) or item-level name.
		if indent <= 2 && (k == "name" || (v == "" && (k == "cluster" || k == "context" || k == "user"))) {
			subSection = ""
		} else if indent <= 4 && v == "" && (k == "cluster" || k == "context" || k == "user") {
			subSection = ""
		}
		applyKubeconfigItemField(section, &subSection, curCluster, curContext, curUser, k, v)
	}
	flush()
	return doc
}

func applyKubeconfigItemField(
	section string,
	subSection *string,
	cl *kubeconfigCluster,
	cx *kubeconfigContext,
	us *kubeconfigUser,
	k, v string,
) {
	val := unquoteYAML(v)
	switch section {
	case "clusters":
		if cl == nil {
			return
		}
		if k == "name" && *subSection == "" {
			cl.Name = val
			return
		}
		if k == "cluster" && val == "" {
			*subSection = "cluster"
			return
		}
		if *subSection == "cluster" {
			switch k {
			case "server":
				cl.Cluster.Server = val
			case "certificate-authority-data":
				cl.Cluster.CertificateAuthorityData = val
			case "certificate-authority":
				cl.Cluster.CertificateAuthority = val
			case "insecure-skip-tls-verify":
				b, _ := strconv.ParseBool(strings.ToLower(val))
				cl.Cluster.InsecureSkipTLSVerify = b
			}
		}
	case "contexts":
		if cx == nil {
			return
		}
		if k == "name" && *subSection == "" {
			cx.Name = val
			return
		}
		if k == "context" && val == "" {
			*subSection = "context"
			return
		}
		if *subSection == "context" {
			switch k {
			case "cluster":
				cx.Context.Cluster = val
			case "user":
				cx.Context.User = val
			case "namespace":
				cx.Context.Namespace = val
			}
		}
	case "users":
		if us == nil {
			return
		}
		if k == "name" && *subSection == "" {
			us.Name = val
			return
		}
		if k == "user" && val == "" {
			*subSection = "user"
			return
		}
		if *subSection == "user" || *subSection == "exec" || *subSection == "auth-provider" {
			switch k {
			case "exec":
				us.User.Exec = map[string]any{"detected": true}
				*subSection = "exec"
			case "auth-provider":
				us.User.AuthProvider = map[string]any{"detected": true}
				*subSection = "auth-provider"
			case "token":
				if *subSection == "user" {
					us.User.Token = val
				}
			case "username":
				if *subSection == "user" {
					us.User.Username = val
				}
			case "password":
				if *subSection == "user" {
					us.User.Password = val
				}
			case "client-certificate-data":
				if *subSection == "user" {
					us.User.ClientCertificateData = val
				}
			case "client-key-data":
				if *subSection == "user" {
					us.User.ClientKeyData = val
				}
			case "client-certificate":
				if *subSection == "user" {
					us.User.ClientCertificate = val
				}
			case "client-key":
				if *subSection == "user" {
					us.User.ClientKey = val
				}
			}
		}
	}
}

func countLeadingSpaces(s string) int {
	n := 0
	for _, r := range s {
		if r == ' ' {
			n++
		} else if r == '\t' {
			n += 2
		} else {
			break
		}
	}
	return n
}

func stripYAMLComment(s string) string {
	inSingle := false
	inDouble := false
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c == '\'' && !inDouble {
			inSingle = !inSingle
		} else if c == '"' && !inSingle && (i == 0 || s[i-1] != '\\') {
			inDouble = !inDouble
		} else if c == '#' && !inSingle && !inDouble {
			if i == 0 || s[i-1] == ' ' || s[i-1] == '\t' {
				return s[:i]
			}
		}
	}
	return s
}

func splitYAMLPair(s string) (string, string, bool) {
	idx := strings.IndexByte(s, ':')
	if idx <= 0 {
		return "", "", false
	}
	key := strings.TrimSpace(s[:idx])
	val := strings.TrimSpace(s[idx+1:])
	return key, val, true
}

func unquoteYAML(s string) string {
	trimmed := strings.TrimSpace(s)
	if len(trimmed) >= 2 {
		if trimmed[0] == '"' && trimmed[len(trimmed)-1] == '"' {
			if unq, err := strconv.Unquote(trimmed); err == nil {
				return unq
			}
			return trimmed[1 : len(trimmed)-1]
		}
		if trimmed[0] == '\'' && trimmed[len(trimmed)-1] == '\'' {
			return strings.ReplaceAll(trimmed[1:len(trimmed)-1], "''", "'")
		}
	}
	return trimmed
}
