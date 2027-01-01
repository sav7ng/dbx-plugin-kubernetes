package service

import (
	"bytes"
	"context"
	"encoding/base64"
	"fmt"
	"net/url"
	"path"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/k8s"
)

const (
	maxPodFileBytes     = 2 * 1024 * 1024 // 2 MiB hard cap
	maxTextPreviewBytes = 256 * 1024      // 256 KiB preview cap
	writeChunkRawBytes  = 24 * 1024       // 32 KiB base64 per exec call
	fileExecTimeout     = 20 * time.Second
)

var (
	reLSFullTime = regexp.MustCompile(`^([dlcbps\-][rwxstST\-]{9}[+@.]?)\s+\d+\s+(\S+)\s+(\S+)\s+(\d+)\s+(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:\s*[+-]\d{4})?)\s+(.+)$`)
	reLSPosix    = regexp.MustCompile(`^([dlcbps\-][rwxstST\-]{9}[+@.]?)\s+\d+\s+(\S+)\s+(\S+)\s+(\d+)\s+([A-Z][a-z]{2}\s+\d{1,2}\s+(?:\d{4}|\d{2}:\d{2}))\s+(.+)$`)
)

func cleanContainerPath(raw string) (string, *k8s.APIError) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "/", nil
	}
	for i := 0; i < len(trimmed); i++ {
		if trimmed[i] < 0x20 || trimmed[i] == 0x7f {
			return "", k8s.NewError(k8s.ErrInvalidParams, "容器路径包含非法控制字符")
		}
	}
	if !strings.HasPrefix(trimmed, "/") {
		return "", k8s.NewError(k8s.ErrInvalidParams, "容器路径必须以 / 开头")
	}
	cleaned := path.Clean(trimmed)
	if !strings.HasPrefix(cleaned, "/") {
		return "/", nil
	}
	return cleaned, nil
}

func (s *Service) execCaptureRaw(
	ctx context.Context,
	namespace, pod, container string,
	command []string,
	maxBytes int,
	timeout time.Duration,
) ([]byte, string, bool, *k8s.APIError) {
	encNS, err := k8s.EncodeSegment(namespace)
	if err != nil {
		return nil, "", false, err
	}
	encPod, err := k8s.EncodeSegment(pod)
	if err != nil {
		return nil, "", false, err
	}
	if len(command) == 0 {
		return nil, "", false, k8s.NewError(k8s.ErrInvalidParams, "command 不能为空")
	}
	if timeout <= 0 {
		timeout = fileExecTimeout
	}
	if maxBytes <= 0 {
		maxBytes = maxPodFileBytes
	}

	execCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	q := url.Values{}
	q.Set("stdin", "false")
	q.Set("stdout", "true")
	q.Set("stderr", "true")
	q.Set("tty", "false")
	if c := strings.TrimSpace(container); c != "" {
		if _, err := k8s.EncodeSegment(c); err != nil {
			return nil, "", false, err
		}
		q.Set("container", c)
	}
	for _, arg := range command {
		q.Add("command", arg)
	}

	apiPath := fmt.Sprintf("/api/v1/namespaces/%s/pods/%s/exec", encNS, encPod)
	ws, apiErr := s.client.DialWebSocket(execCtx, apiPath, q, []string{"v4.channel.k8s.io"})
	if apiErr != nil {
		return nil, "", false, apiErr
	}
	defer ws.Close()

	done := make(chan struct{})
	go func() {
		select {
		case <-execCtx.Done():
			_ = ws.Close()
		case <-done:
		}
	}()
	defer close(done)

	var stdout bytes.Buffer
	var stderr bytes.Buffer
	truncated := false
	statusErr := ""

	for {
		_, payload, rErr := ws.ReadMessage()
		if rErr != nil {
			break
		}
		if len(payload) < 1 {
			continue
		}
		ch := payload[0]
		body := payload[1:]
		switch ch {
		case execChanStdout:
			if stdout.Len()+len(body) > maxBytes {
				rem := maxBytes - stdout.Len()
				if rem > 0 {
					stdout.Write(body[:rem])
				}
				truncated = true
			} else {
				stdout.Write(body)
			}
		case execChanStderr:
			if stderr.Len() < 8192 {
				stderr.Write(body)
			}
		case execChanError:
			msg := parseExecStatusMsg(body)
			if msg != "" && msg != "Success" {
				statusErr = msg
			}
			goto doneRead
		}
	}

doneRead:
	secrets := s.client.AllSecrets()
	cleanStderr := k8s.RedactAndTruncate(strings.TrimSpace(stderr.String()), 500, secrets...)
	if execCtx.Err() == context.DeadlineExceeded {
		return stdout.Bytes(), cleanStderr, truncated, k8s.NewError(k8s.ErrUpstream, "容器文件操作超时")
	}
	if statusErr != "" {
		msg := k8s.RedactAndTruncate(statusErr, 400, secrets...)
		if cleanStderr != "" {
			msg = msg + ": " + cleanStderr
		}
		return stdout.Bytes(), cleanStderr, truncated, k8s.NewError(k8s.ErrUpstream, msg)
	}
	return stdout.Bytes(), cleanStderr, truncated, nil
}

func parseLSOutput(raw, dirPath string, showHidden bool) []k8s.PodFileEntry {
	entries := make([]k8s.PodFileEntry, 0)
	for _, line := range strings.Split(strings.ReplaceAll(raw, "\r\n", "\n"), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "total ") {
			continue
		}
		var m []string
		if sm := reLSFullTime.FindStringSubmatch(line); sm != nil {
			m = sm
		} else if sm := reLSPosix.FindStringSubmatch(line); sm != nil {
			m = sm
		} else {
			continue
		}
		mode, owner, group, sizeStr, modTime, nameField := m[1], m[2], m[3], m[4], m[5], m[6]
		name := nameField
		linkTarget := ""
		isSymlink := strings.HasPrefix(mode, "l")
		if isSymlink {
			if idx := strings.Index(nameField, " -> "); idx >= 0 {
				name = nameField[:idx]
				linkTarget = nameField[idx+4:]
			}
		}
		if name == "" || name == "." || name == ".." {
			continue
		}
		if !showHidden && strings.HasPrefix(name, ".") {
			continue
		}
		size, _ := strconv.ParseInt(sizeStr, 10, 64)
		fullPath := path.Join(dirPath, name)
		entries = append(entries, k8s.PodFileEntry{
			Name:       name,
			Path:       fullPath,
			IsDir:      strings.HasPrefix(mode, "d"),
			IsSymlink:  isSymlink,
			LinkTarget: linkTarget,
			Mode:       mode,
			Owner:      owner,
			Group:      group,
			Size:       size,
			ModTime:    strings.TrimSpace(modTime),
		})
	}
	sort.Slice(entries, func(i, j int) bool {
		if entries[i].IsDir != entries[j].IsDir {
			return entries[i].IsDir
		}
		return strings.ToLower(entries[i].Name) < strings.ToLower(entries[j].Name)
	})
	return entries
}

func (s *Service) ListPodFiles(ctx context.Context, namespace, pod, container, dirPath string, showHidden bool) (*k8s.PodFileListResult, *k8s.APIError) {
	cleanDir, err := cleanContainerPath(dirPath)
	if err != nil {
		return nil, err
	}

	stdout, _, _, execErr := s.execCaptureRaw(ctx, namespace, pod, container, []string{"ls", "-la", "--full-time", "--", cleanDir}, 1024*1024, fileExecTimeout)
	if execErr != nil {
		// BusyBox/Alpine ls may not support --full-time; retry with portable POSIX flags.
		var retryErr *k8s.APIError
		stdout, _, _, retryErr = s.execCaptureRaw(ctx, namespace, pod, container, []string{"ls", "-la", "--", cleanDir}, 1024*1024, fileExecTimeout)
		if retryErr != nil {
			lower := strings.ToLower(retryErr.Message)
			if strings.Contains(lower, "executable file not found") || strings.Contains(lower, "no such file") && strings.Contains(lower, "ls") {
				return nil, k8s.NewError(k8s.ErrUpstream, "当前容器未提供 ls 命令（可能为 distroless / scratch 精简镜像），无法浏览文件")
			}
			return nil, retryErr
		}
	}

	user := ""
	if userOut, _, _, uErr := s.execCaptureRaw(ctx, namespace, pod, container, []string{"id", "-un"}, 256, 5*time.Second); uErr == nil {
		user = strings.TrimSpace(string(userOut))
	}

	return &k8s.PodFileListResult{
		Path:       cleanDir,
		User:       user,
		Entries:    parseLSOutput(string(stdout), cleanDir, showHidden),
		ShowHidden: showHidden,
	}, nil
}

func isLikelyBinary(data []byte) bool {
	if len(data) == 0 {
		return false
	}
	sample := data
	if len(sample) > 8192 {
		sample = sample[:8192]
	}
	if bytes.IndexByte(sample, 0) >= 0 {
		return true
	}
	return !utf8.Valid(sample)
}

func (s *Service) ReadPodFile(ctx context.Context, namespace, pod, container, filePath string, maxBytes int) (*k8s.PodFileReadResult, *k8s.APIError) {
	cleanPath, err := cleanContainerPath(filePath)
	if err != nil {
		return nil, err
	}
	if cleanPath == "/" {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "不能读取根目录")
	}
	if maxBytes <= 0 || maxBytes > maxPodFileBytes {
		maxBytes = maxPodFileBytes
	}

	stdout, _, truncated, execErr := s.execCaptureRaw(ctx, namespace, pod, container, []string{"cat", "--", cleanPath}, maxBytes, fileExecTimeout)
	if execErr != nil {
		return nil, execErr
	}

	binary := isLikelyBinary(stdout)
	preview := ""
	if !binary {
		if len(stdout) > maxTextPreviewBytes {
			preview = string(stdout[:maxTextPreviewBytes])
		} else {
			preview = string(stdout)
		}
	}

	return &k8s.PodFileReadResult{
		Path:          cleanPath,
		Size:          int64(len(stdout)),
		ContentBase64: base64.StdEncoding.EncodeToString(stdout),
		IsBinary:      binary,
		Truncated:     truncated,
		TextPreview:   preview,
	}, nil
}

// WritePodFile writes up to 2 MiB via chunked positional-arg base64 decoding (zero shell interpolation, no stdin EOF hang).
func (s *Service) WritePodFile(ctx context.Context, namespace, pod, container, filePath, contentBase64 string) (map[string]any, *k8s.APIError) {
	cleanPath, err := cleanContainerPath(filePath)
	if err != nil {
		return nil, err
	}
	if cleanPath == "/" {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "目标文件路径不能为根目录")
	}
	decoded, dErr := base64.StdEncoding.DecodeString(contentBase64)
	if dErr != nil {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "文件内容 Base64 格式无效")
	}
	if len(decoded) > maxPodFileBytes {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "文件大小超过 2 MiB 上限")
	}

	if len(decoded) == 0 {
		if _, _, _, execErr := s.execCaptureRaw(ctx, namespace, pod, container, []string{"/bin/sh", "-c", `printf '' > "$1"`, "_", cleanPath}, 4096, fileExecTimeout); execErr != nil {
			return nil, execErr
		}
	} else {
		for offset := 0; offset < len(decoded); offset += writeChunkRawBytes {
			end := offset + writeChunkRawBytes
			if end > len(decoded) {
				end = len(decoded)
			}
			chunkB64 := base64.StdEncoding.EncodeToString(decoded[offset:end])
			redir := ">"
			if offset > 0 {
				redir = ">>"
			}
			script := fmt.Sprintf(`printf '%%s' "$2" | base64 -d %s "$1"`, redir)
			if _, _, _, execErr := s.execCaptureRaw(ctx, namespace, pod, container, []string{"/bin/sh", "-c", script, "_", cleanPath, chunkB64}, 4096, fileExecTimeout); execErr != nil {
				return nil, execErr
			}
		}
	}

	return map[string]any{
		"success": true,
		"path":    cleanPath,
		"size":    len(decoded),
	}, nil
}

func (s *Service) MkdirPodFile(ctx context.Context, namespace, pod, container, dirPath string) (map[string]any, *k8s.APIError) {
	cleanPath, err := cleanContainerPath(dirPath)
	if err != nil {
		return nil, err
	}
	if cleanPath == "/" {
		return map[string]any{"success": true, "path": "/"}, nil
	}
	if _, _, _, execErr := s.execCaptureRaw(ctx, namespace, pod, container, []string{"mkdir", "-p", "--", cleanPath}, 4096, fileExecTimeout); execErr != nil {
		return nil, execErr
	}
	return map[string]any{"success": true, "path": cleanPath}, nil
}

func (s *Service) RenamePodFile(ctx context.Context, namespace, pod, container, oldPath, newPath string) (map[string]any, *k8s.APIError) {
	cleanOld, err := cleanContainerPath(oldPath)
	if err != nil {
		return nil, err
	}
	cleanNew, err := cleanContainerPath(newPath)
	if err != nil {
		return nil, err
	}
	if cleanOld == "/" || cleanNew == "/" {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "不能重命名根目录")
	}
	if _, _, _, execErr := s.execCaptureRaw(ctx, namespace, pod, container, []string{"mv", "--", cleanOld, cleanNew}, 4096, fileExecTimeout); execErr != nil {
		return nil, execErr
	}
	return map[string]any{"success": true, "oldPath": cleanOld, "newPath": cleanNew}, nil
}
