package service

import (
	"context"
	"fmt"
	"net"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/k8s"
)

const maxPortForwards = 10

type PortForwardInput struct {
	Namespace   string `json:"namespace"`
	Pod         string `json:"pod"`
	ServiceName string `json:"serviceName"`
	RemotePort  int    `json:"remotePort"`
	LocalPort   int    `json:"localPort"` // 0 for ephemeral, or 1024..65535
}

type PortForwardInfo struct {
	ID                string `json:"id"`
	Namespace         string `json:"namespace"`
	Pod               string `json:"pod"`
	ServiceName       string `json:"serviceName,omitempty"`
	LocalAddress      string `json:"localAddress"`
	LocalPort         int    `json:"localPort"`
	RemotePort        int    `json:"remotePort"`
	ActiveConnections int64  `json:"activeConnections"`
	BytesIn           int64  `json:"bytesIn"`
	BytesOut          int64  `json:"bytesOut"`
	StartedAt         string `json:"startedAt"`
}

type portForwardEntry struct {
	info        PortForwardInfo
	listener    net.Listener
	ctx         context.Context
	cancel      context.CancelFunc
	connsMu     sync.Mutex
	closed      bool
	activeTCP   map[net.Conn]struct{}
	activeWS    map[*k8s.WSConn]struct{}
	activeConns int64
	bytesIn     int64
	bytesOut    int64
}

func (e *portForwardEntry) trackTCP(c net.Conn) bool {
	e.connsMu.Lock()
	defer e.connsMu.Unlock()
	if e.closed {
		return false
	}
	if e.activeTCP == nil {
		e.activeTCP = map[net.Conn]struct{}{}
	}
	e.activeTCP[c] = struct{}{}
	return true
}

func (e *portForwardEntry) untrackTCP(c net.Conn) {
	e.connsMu.Lock()
	delete(e.activeTCP, c)
	e.connsMu.Unlock()
}

func (e *portForwardEntry) trackWS(ws *k8s.WSConn) bool {
	e.connsMu.Lock()
	defer e.connsMu.Unlock()
	if e.closed {
		return false
	}
	if e.activeWS == nil {
		e.activeWS = map[*k8s.WSConn]struct{}{}
	}
	e.activeWS[ws] = struct{}{}
	return true
}

func (e *portForwardEntry) untrackWS(ws *k8s.WSConn) {
	e.connsMu.Lock()
	delete(e.activeWS, ws)
	e.connsMu.Unlock()
}

func (e *portForwardEntry) closeAll() {
	e.cancel()
	_ = e.listener.Close()

	e.connsMu.Lock()
	e.closed = true
	tcpList := make([]net.Conn, 0, len(e.activeTCP))
	for c := range e.activeTCP {
		tcpList = append(tcpList, c)
		delete(e.activeTCP, c)
	}
	wsList := make([]*k8s.WSConn, 0, len(e.activeWS))
	for ws := range e.activeWS {
		wsList = append(wsList, ws)
		delete(e.activeWS, ws)
	}
	e.connsMu.Unlock()

	for _, c := range tcpList {
		_ = c.Close()
	}
	for _, ws := range wsList {
		_ = ws.Close()
	}
}

func (s *Service) StartPortForward(ctx context.Context, in PortForwardInput) (*PortForwardInfo, *k8s.APIError) {
	if in.RemotePort < 1 || in.RemotePort > 65535 {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "远端端口必须在 1-65535 之间")
	}
	if in.LocalPort != 0 && (in.LocalPort < 1024 || in.LocalPort > 65535) {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "本地端口请填写 0（自动分配）或 1024-65535")
	}
	if _, err := k8s.EncodeSegment(in.Namespace); err != nil {
		return nil, err
	}

	s.pfMu.Lock()
	if len(s.portForwards) >= maxPortForwards {
		s.pfMu.Unlock()
		return nil, k8s.NewError(k8s.ErrInvalidParams, fmt.Sprintf("活跃端口转发数已达上限（%d）", maxPortForwards))
	}
	s.pfMu.Unlock()

	podName := strings.TrimSpace(in.Pod)
	if podName == "" && strings.TrimSpace(in.ServiceName) != "" {
		ep, err := s.GetServiceEndpoints(ctx, in.Namespace, strings.TrimSpace(in.ServiceName))
		if err != nil {
			return nil, err
		}
		for _, a := range ep.Addresses {
			if a.Ready && strings.HasPrefix(a.Target, "Pod/") {
				podName = strings.TrimPrefix(a.Target, "Pod/")
				break
			}
		}
		if podName == "" {
			return nil, k8s.NewError(k8s.ErrNotFound, fmt.Sprintf("Service %s 暂无就绪的 Pod 端点", in.ServiceName))
		}
	}
	if podName == "" {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "必须指定 Pod 或 Service 名称")
	}
	encNS, _ := k8s.EncodeSegment(in.Namespace)
	encPod, err := k8s.EncodeSegment(podName)
	if err != nil {
		return nil, err
	}

	pfPath := fmt.Sprintf("/api/v1/namespaces/%s/pods/%s/portforward", encNS, encPod)
	pfQuery := url.Values{"ports": {strconv.Itoa(in.RemotePort)}}

	// Preflight WebSocket portforward capability (K8s 1.30+ supports WebSocket tunneling natively).
	probeCtx, probeCancel := context.WithTimeout(ctx, 8*time.Second)
	probeWS, probeErr := s.client.DialWebSocket(probeCtx, pfPath, pfQuery, []string{"v4.channel.k8s.io"})
	probeCancel()
	if probeErr != nil {
		kubectlCmd := fmt.Sprintf("kubectl port-forward -n %s pod/%s %d:%d", in.Namespace, podName, in.LocalPort, in.RemotePort)
		if in.LocalPort == 0 {
			kubectlCmd = fmt.Sprintf("kubectl port-forward -n %s pod/%s %d:%d", in.Namespace, podName, in.RemotePort, in.RemotePort)
		}
		return nil, k8s.NewErrorWithDetail(
			probeErr.Code,
			"当前集群 API Server 未支持 WebSocket Port-Forward（需要 Kubernetes 1.30+）。可改用以下命令在本地转发",
			kubectlCmd,
		)
	}
	_ = probeWS.Close()

	// Security rule: strictly bind loopback 127.0.0.1 only (NEVER 0.0.0.0).
	bindAddr := fmt.Sprintf("127.0.0.1:%d", in.LocalPort)
	ln, lnErr := net.Listen("tcp", bindAddr)
	if lnErr != nil {
		return nil, k8s.NewError(k8s.ErrUpstream, "无法监听本地回环端口 "+bindAddr+"："+lnErr.Error())
	}
	actualPort := ln.Addr().(*net.TCPAddr).Port
	id := randomID("pf")
	pfCtx, pfCancel := context.WithCancel(context.Background())

	entry := &portForwardEntry{
		info: PortForwardInfo{
			ID:           id,
			Namespace:    in.Namespace,
			Pod:          podName,
			ServiceName:  strings.TrimSpace(in.ServiceName),
			LocalAddress: fmt.Sprintf("127.0.0.1:%d", actualPort),
			LocalPort:    actualPort,
			RemotePort:   in.RemotePort,
			StartedAt:    time.Now().UTC().Format(time.RFC3339),
		},
		listener: ln,
		ctx:      pfCtx,
		cancel:   pfCancel,
	}

	s.pfMu.Lock()
	s.portForwards[id] = entry
	s.pfMu.Unlock()

	go s.acceptPortForwardLoop(entry, pfPath, pfQuery)
	out := entry.info
	return &out, nil
}

func (s *Service) acceptPortForwardLoop(entry *portForwardEntry, pfPath string, pfQuery url.Values) {
	for {
		tcpConn, err := entry.listener.Accept()
		if err != nil {
			return
		}
		go s.handlePortForwardConn(entry, tcpConn, pfPath, pfQuery)
	}
}

func (s *Service) handlePortForwardConn(entry *portForwardEntry, tcpConn net.Conn, pfPath string, pfQuery url.Values) {
	defer tcpConn.Close()
	if !entry.trackTCP(tcpConn) {
		return
	}
	defer entry.untrackTCP(tcpConn)
	atomic.AddInt64(&entry.activeConns, 1)
	defer atomic.AddInt64(&entry.activeConns, -1)

	dialCtx, cancel := context.WithTimeout(entry.ctx, 10*time.Second)
	ws, apiErr := s.client.DialWebSocket(dialCtx, pfPath, pfQuery, []string{"v4.channel.k8s.io"})
	cancel()
	if apiErr != nil {
		return
	}
	defer ws.Close()
	if !entry.trackWS(ws) {
		return
	}
	defer entry.untrackWS(ws)

	// Kubernetes portforward streams send a 2-byte little-endian port header first on channels 0 (data) and 1 (error).
	dataHeaderSeen := false
	errHeaderSeen := false

	done := make(chan struct{})
	// WS -> TCP
	go func() {
		defer close(done)
		defer tcpConn.Close()
		for {
			_, payload, err := ws.ReadMessage()
			if err != nil || len(payload) == 0 {
				return
			}
			ch := payload[0]
			body := payload[1:]
			if ch == 0 {
				if !dataHeaderSeen {
					dataHeaderSeen = true
					if len(body) >= 2 {
						body = body[2:]
					} else {
						continue
					}
				}
				if len(body) > 0 {
					n, wErr := tcpConn.Write(body)
					atomic.AddInt64(&entry.bytesOut, int64(n))
					if wErr != nil {
						return
					}
				}
			} else if ch == 1 {
				if !errHeaderSeen {
					errHeaderSeen = true
					if len(body) >= 2 {
						body = body[2:]
					} else {
						continue
					}
				}
				if len(body) > 0 {
					return
				}
			}
		}
	}()

	// TCP -> WS
	buf := make([]byte, 32*1024)
	for {
		n, err := tcpConn.Read(buf)
		if n > 0 {
			frame := make([]byte, 1+n)
			frame[0] = 0 // data channel for first forwarded port
			copy(frame[1:], buf[:n])
			if wErr := ws.WriteBinary(frame); wErr != nil {
				break
			}
			atomic.AddInt64(&entry.bytesIn, int64(n))
		}
		if err != nil {
			break
		}
	}
	_ = ws.Close()
	<-done
}

func (s *Service) ListPortForwards() []PortForwardInfo {
	s.pfMu.Lock()
	defer s.pfMu.Unlock()
	out := make([]PortForwardInfo, 0, len(s.portForwards))
	for _, entry := range s.portForwards {
		info := entry.info
		info.ActiveConnections = atomic.LoadInt64(&entry.activeConns)
		info.BytesIn = atomic.LoadInt64(&entry.bytesIn)
		info.BytesOut = atomic.LoadInt64(&entry.bytesOut)
		out = append(out, info)
	}
	return out
}

func (s *Service) StopPortForward(id string) *k8s.APIError {
	s.pfMu.Lock()
	entry, ok := s.portForwards[id]
	delete(s.portForwards, id)
	s.pfMu.Unlock()
	if !ok {
		return k8s.NewError(k8s.ErrNotFound, "端口转发任务不存在")
	}
	entry.closeAll()
	return nil
}

func (s *Service) StopAllPortForwards() {
	s.pfMu.Lock()
	all := make([]*portForwardEntry, 0, len(s.portForwards))
	for id, entry := range s.portForwards {
		all = append(all, entry)
		delete(s.portForwards, id)
	}
	s.pfMu.Unlock()
	for _, entry := range all {
		entry.closeAll()
	}
}
