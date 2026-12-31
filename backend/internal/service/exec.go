package service

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/k8s"
)

const (
	execChanStdin  byte = 0
	execChanStdout byte = 1
	execChanStderr byte = 2
	execChanError  byte = 3
	execChanResize byte = 4

	maxExecSessions      = 8
	maxExecRingBytes     = 256 * 1024
	maxExecCommandOutput = 64 * 1024
)

type ExecStartInput struct {
	Namespace string   `json:"namespace"`
	Pod       string   `json:"pod"`
	Container string   `json:"container"`
	Command   []string `json:"command"`
	Cols      int      `json:"cols"`
	Rows      int      `json:"rows"`
}

type ExecSessionInfo struct {
	SessionID string `json:"sessionId"`
	Namespace string `json:"namespace"`
	Pod       string `json:"pod"`
	Container string `json:"container,omitempty"`
}

type ExecChunk struct {
	Seq    int64  `json:"seq"`
	Stream string `json:"stream"` // stdout | stderr | system
	Data   string `json:"data"`
}

type ExecOutputEvent struct {
	SessionID string `json:"sessionId"`
	Seq       int64  `json:"seq"`
	Stream    string `json:"stream"`
	Data      string `json:"data"`
	Closed    bool   `json:"closed,omitempty"`
	Error     string `json:"error,omitempty"`
}

type ExecPollResult struct {
	SessionID string      `json:"sessionId"`
	Chunks    []ExecChunk `json:"chunks"`
	LastSeq   int64       `json:"lastSeq"`
	Closed    bool        `json:"closed"`
	Error     string      `json:"error,omitempty"`
}

type ExecCommandResult struct {
	Namespace  string `json:"namespace"`
	Pod        string `json:"pod"`
	Container  string `json:"container,omitempty"`
	Stdout     string `json:"stdout"`
	Stderr     string `json:"stderr"`
	ExitStatus string `json:"exitStatus"`
	Truncated  bool   `json:"truncated"`
}

type execSession struct {
	id        string
	ws        *k8s.WSConn
	mu        sync.Mutex
	chunks    []ExecChunk
	ringBytes int
	nextSeq   int64
	closed    bool
	errMsg    string
	emit      func(ExecOutputEvent)
}

func (es *execSession) appendChunk(stream, data string) int64 {
	es.mu.Lock()
	es.nextSeq++
	seq := es.nextSeq
	chunk := ExecChunk{Seq: seq, Stream: stream, Data: data}
	es.chunks = append(es.chunks, chunk)
	es.ringBytes += len(data)
	for es.ringBytes > maxExecRingBytes && len(es.chunks) > 1 {
		es.ringBytes -= len(es.chunks[0].Data)
		es.chunks = es.chunks[1:]
	}
	emit := es.emit
	es.mu.Unlock()
	if emit != nil {
		emit(ExecOutputEvent{SessionID: es.id, Seq: seq, Stream: stream, Data: data})
	}
	return seq
}

func (es *execSession) markClosed(errMsg string) {
	es.mu.Lock()
	if es.closed {
		es.mu.Unlock()
		return
	}
	es.closed = true
	es.errMsg = errMsg
	es.nextSeq++
	seq := es.nextSeq
	emit := es.emit
	es.mu.Unlock()
	if emit != nil {
		emit(ExecOutputEvent{SessionID: es.id, Seq: seq, Stream: "system", Closed: true, Error: errMsg})
	}
}

func randomID(prefix string) string {
	var b [6]byte
	_, _ = rand.Read(b[:])
	return prefix + "-" + hex.EncodeToString(b[:])
}

func (s *Service) StartExecSession(ctx context.Context, in ExecStartInput, emit func(ExecOutputEvent)) (*ExecSessionInfo, *k8s.APIError) {
	encNS, err := k8s.EncodeSegment(in.Namespace)
	if err != nil {
		return nil, err
	}
	encPod, err := k8s.EncodeSegment(in.Pod)
	if err != nil {
		return nil, err
	}
	s.execMu.Lock()
	if len(s.execSessions) >= maxExecSessions {
		s.execMu.Unlock()
		return nil, k8s.NewError(k8s.ErrInvalidParams, fmt.Sprintf("并发终端会话已达上限（%d）", maxExecSessions))
	}
	s.execMu.Unlock()

	cmd := in.Command
	if len(cmd) == 0 {
		cmd = []string{"/bin/sh"}
	}
	q := url.Values{}
	q.Set("stdin", "true")
	q.Set("stdout", "true")
	q.Set("stderr", "true")
	q.Set("tty", "true")
	if c := strings.TrimSpace(in.Container); c != "" {
		if _, err := k8s.EncodeSegment(c); err != nil {
			return nil, err
		}
		q.Set("container", c)
	}
	for _, arg := range cmd {
		q.Add("command", arg)
	}

	apiPath := fmt.Sprintf("/api/v1/namespaces/%s/pods/%s/exec", encNS, encPod)
	ws, apiErr := s.client.DialWebSocket(ctx, apiPath, q, []string{"v4.channel.k8s.io"})
	if apiErr != nil {
		return nil, apiErr
	}

	id := randomID("exec")
	es := &execSession{
		id:   id,
		ws:   ws,
		emit: emit,
	}
	s.execMu.Lock()
	s.execSessions[id] = es
	s.execMu.Unlock()

	if in.Cols > 0 && in.Rows > 0 {
		_ = s.ResizeExecSession(id, in.Cols, in.Rows)
	}

	go func() {
		defer func() {
			_ = ws.Close()
		}()
		for {
			_, payload, rErr := ws.ReadMessage()
			if rErr != nil {
				es.markClosed("")
				return
			}
			if len(payload) < 1 {
				continue
			}
			ch := payload[0]
			body := payload[1:]
			switch ch {
			case execChanStdout:
				if len(body) > 0 {
					es.appendChunk("stdout", string(body))
				}
			case execChanStderr:
				if len(body) > 0 {
					es.appendChunk("stderr", string(body))
				}
			case execChanError:
				msg := k8s.RedactAndTruncate(parseExecStatusMsg(body), 400, s.client.AllSecrets()...)
				es.markClosed(msg)
				return
			}
		}
	}()

	return &ExecSessionInfo{
		SessionID: id,
		Namespace: in.Namespace,
		Pod:       in.Pod,
		Container: strings.TrimSpace(in.Container),
	}, nil
}

func (s *Service) WriteExecInput(sessionID, data string) *k8s.APIError {
	s.execMu.Lock()
	es, ok := s.execSessions[sessionID]
	s.execMu.Unlock()
	if !ok {
		return k8s.NewError(k8s.ErrNotFound, "终端会话不存在或已关闭")
	}
	frame := make([]byte, 1+len(data))
	frame[0] = execChanStdin
	copy(frame[1:], data)
	if err := es.ws.WriteBinary(frame); err != nil {
		return k8s.NewError(k8s.ErrUpstream, "写入终端输入失败")
	}
	return nil
}

func (s *Service) ResizeExecSession(sessionID string, cols, rows int) *k8s.APIError {
	if cols <= 0 || rows <= 0 {
		return nil
	}
	s.execMu.Lock()
	es, ok := s.execSessions[sessionID]
	s.execMu.Unlock()
	if !ok {
		return k8s.NewError(k8s.ErrNotFound, "终端会话不存在或已关闭")
	}
	payload, _ := json.Marshal(map[string]int{"Width": cols, "Height": rows})
	frame := make([]byte, 1+len(payload))
	frame[0] = execChanResize
	copy(frame[1:], payload)
	if err := es.ws.WriteBinary(frame); err != nil {
		return k8s.NewError(k8s.ErrUpstream, "调整终端尺寸失败")
	}
	return nil
}

func (s *Service) PollExecOutput(sessionID string, afterSeq int64) (*ExecPollResult, *k8s.APIError) {
	s.execMu.Lock()
	es, ok := s.execSessions[sessionID]
	s.execMu.Unlock()
	if !ok {
		return &ExecPollResult{SessionID: sessionID, Closed: true, LastSeq: afterSeq}, nil
	}
	es.mu.Lock()
	out := make([]ExecChunk, 0)
	lastSeq := afterSeq
	for _, ch := range es.chunks {
		if ch.Seq > afterSeq {
			out = append(out, ch)
			lastSeq = ch.Seq
		}
	}
	res := &ExecPollResult{
		SessionID: sessionID,
		Chunks:    out,
		LastSeq:   lastSeq,
		Closed:    es.closed,
		Error:     es.errMsg,
	}
	es.mu.Unlock()
	return res, nil
}

func (s *Service) CloseExecSession(sessionID string) {
	s.execMu.Lock()
	es, ok := s.execSessions[sessionID]
	delete(s.execSessions, sessionID)
	s.execMu.Unlock()
	if ok {
		es.markClosed("")
		_ = es.ws.Close()
	}
}

func (s *Service) CloseAllExecSessions() {
	s.execMu.Lock()
	all := make([]*execSession, 0, len(s.execSessions))
	for id, es := range s.execSessions {
		all = append(all, es)
		delete(s.execSessions, id)
	}
	s.execMu.Unlock()
	for _, es := range all {
		es.markClosed("")
		_ = es.ws.Close()
	}
}

// ExecPodCommand runs a bounded non-interactive command inside a Pod (used by MCP full-tier exec_pod_command).
func (s *Service) ExecPodCommand(ctx context.Context, namespace, pod, container string, command []string, timeoutSeconds int) (*ExecCommandResult, *k8s.APIError) {
	encNS, err := k8s.EncodeSegment(namespace)
	if err != nil {
		return nil, err
	}
	encPod, err := k8s.EncodeSegment(pod)
	if err != nil {
		return nil, err
	}
	if len(command) == 0 {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "command 不能为空")
	}
	if timeoutSeconds <= 0 {
		timeoutSeconds = 15
	}
	if timeoutSeconds > 30 {
		timeoutSeconds = 30
	}

	execCtx, cancel := context.WithTimeout(ctx, time.Duration(timeoutSeconds)*time.Second)
	defer cancel()

	q := url.Values{}
	q.Set("stdin", "false")
	q.Set("stdout", "true")
	q.Set("stderr", "true")
	q.Set("tty", "false")
	if c := strings.TrimSpace(container); c != "" {
		if _, err := k8s.EncodeSegment(c); err != nil {
			return nil, err
		}
		q.Set("container", c)
	}
	for _, arg := range command {
		q.Add("command", arg)
	}

	apiPath := fmt.Sprintf("/api/v1/namespaces/%s/pods/%s/exec", encNS, encPod)
	ws, apiErr := s.client.DialWebSocket(execCtx, apiPath, q, []string{"v4.channel.k8s.io"})
	if apiErr != nil {
		return nil, apiErr
	}
	defer ws.Close()

	// Ensure deadline interrupts blocking ReadMessage.
	done := make(chan struct{})
	go func() {
		select {
		case <-execCtx.Done():
			_ = ws.Close()
		case <-done:
		}
	}()
	defer close(done)

	var stdoutBuf, stderrBuf strings.Builder
	truncated := false
	exitStatus := "Success"
	total := 0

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
			if total+len(body) > maxExecCommandOutput {
				rem := maxExecCommandOutput - total
				if rem > 0 {
					stdoutBuf.Write(body[:rem])
					total += rem
				}
				truncated = true
			} else {
				stdoutBuf.Write(body)
				total += len(body)
			}
		case execChanStderr:
			if total+len(body) > maxExecCommandOutput {
				rem := maxExecCommandOutput - total
				if rem > 0 {
					stderrBuf.Write(body[:rem])
					total += rem
				}
				truncated = true
			} else {
				stderrBuf.Write(body)
				total += len(body)
			}
		case execChanError:
			msg := parseExecStatusMsg(body)
			if msg != "" {
				exitStatus = msg
			}
			goto finish
		}
	}

finish:
	secrets := s.client.AllSecrets()
	if execCtx.Err() == context.DeadlineExceeded {
		exitStatus = fmt.Sprintf("Timeout after %ds", timeoutSeconds)
	}
	return &ExecCommandResult{
		Namespace:  namespace,
		Pod:        pod,
		Container:  strings.TrimSpace(container),
		Stdout:     k8s.RedactAndTruncate(stdoutBuf.String(), maxExecCommandOutput, secrets...),
		Stderr:     k8s.RedactAndTruncate(stderrBuf.String(), maxExecCommandOutput, secrets...),
		ExitStatus: k8s.Redact(exitStatus, secrets...),
		Truncated:  truncated,
	}, nil
}

func parseExecStatusMsg(body []byte) string {
	trimmed := strings.TrimSpace(string(body))
	if trimmed == "" {
		return ""
	}
	var st k8s.K8sStatus
	if err := json.Unmarshal(body, &st); err == nil {
		if st.Status == "Success" {
			return "Success"
		}
		if st.Message != "" {
			return st.Message
		}
		if st.Reason != "" {
			return st.Reason
		}
	}
	return trimmed
}
