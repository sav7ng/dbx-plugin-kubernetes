package service

import (
	"bufio"
	"context"
	"crypto/sha1"
	"encoding/base64"
	"encoding/binary"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/k8s"
)

func TestCleanContainerPath(t *testing.T) {
	bad := []string{"etc/hosts", "/tmp/a\x00b", "/tmp/a\nb", "/tmp/a\rb"}
	for _, p := range bad {
		if _, err := cleanContainerPath(p); err == nil {
			t.Errorf("expected cleanContainerPath(%q) to fail", p)
		}
	}
	got, err := cleanContainerPath("/var/log/../log/app.log")
	if err != nil || got != "/var/log/app.log" {
		t.Fatalf("expected /var/log/app.log, got %q, %v", got, err)
	}
	root, err := cleanContainerPath("")
	if err != nil || root != "/" {
		t.Fatalf("expected /, got %q, %v", root, err)
	}
}

func TestParseLSOutputGNUAndBusyBox(t *testing.T) {
	gnu := `total 24
drwxr-xr-x 2 root root 4096 2026-10-17 17:17:50.000000000 +0000 .
drwxr-xr-x 2 root root 4096 2026-10-17 17:17:50.000000000 +0000 ..
-rw-r--r-- 1 root root 1024 2026-10-17 17:17:50.000000000 +0000 app.jar
-rw-r--r-- 1 root root   12 2026-10-17 17:17:50.000000000 +0000 .hidden
lrwxrwxrwx 1 root root    7 2026-10-17 17:17:50.000000000 +0000 bin -> /usr/bin
drwxr-xr-x 2 app  app  4096 2026-10-17 17:17:50.000000000 +0000 my logs
`
	entries := parseLSOutput(gnu, "/", false)
	if len(entries) != 3 {
		t.Fatalf("expected 3 visible entries, got %d: %+v", len(entries), entries)
	}
	// Directory sorts first
	if entries[0].Name != "my logs" || !entries[0].IsDir {
		t.Fatalf("expected directory 'my logs' first, got %+v", entries[0])
	}
	if entries[2].Name != "bin" || !entries[2].IsSymlink || entries[2].LinkTarget != "/usr/bin" {
		t.Fatalf("expected symlink bin -> /usr/bin, got %+v", entries[2])
	}

	hidden := parseLSOutput(gnu, "/", true)
	if len(hidden) != 4 {
		t.Fatalf("expected 4 entries with showHidden=true, got %d", len(hidden))
	}

	busybox := `total 8
drwxr-xr-x    1 root     root          4096 Dec 31 01:47 etc
-rw-r--r--    1 root     root           123 Oct  9 2025 note.txt
`
	bb := parseLSOutput(busybox, "/", false)
	if len(bb) != 2 || bb[0].Name != "etc" || bb[1].Name != "note.txt" || bb[1].Size != 123 {
		t.Fatalf("unexpected busybox parse result: %+v", bb)
	}
}

func writeExecWSFrame(w io.Writer, opcode byte, payload []byte) error {
	hdr := []byte{0x80 | opcode}
	n := len(payload)
	if n < 126 {
		hdr = append(hdr, byte(n))
	} else {
		var ext [2]byte
		binary.BigEndian.PutUint16(ext[:], uint16(n))
		hdr = append(hdr, 126, ext[0], ext[1])
	}
	if _, err := w.Write(hdr); err != nil {
		return err
	}
	_, err := w.Write(payload)
	return err
}

func acceptExecWS(w http.ResponseWriter, r *http.Request, onExec func(cmd []string, conn io.Writer)) {
	hj, ok := w.(http.Hijacker)
	if !ok {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	conn, rw, err := hj.Hijack()
	if err != nil {
		return
	}
	defer conn.Close()

	h := sha1.New()
	_, _ = h.Write([]byte(r.Header.Get("Sec-WebSocket-Key") + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))
	accept := base64.StdEncoding.EncodeToString(h.Sum(nil))
	resp := "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\nSec-WebSocket-Protocol: v4.channel.k8s.io\r\n\r\n"
	_, _ = rw.WriteString(resp)
	_ = rw.Flush()
	_ = bufio.NewReader(conn)

	onExec(r.URL.Query()["command"], conn)
	_ = writeExecWSFrame(conn, k8s.WSOpBinary, append([]byte{execChanError}, []byte(`{"status":"Success"}`)...))
	_ = writeExecWSFrame(conn, k8s.WSOpClose, nil)
}

func TestPodFileBrowserListReadMkdirRename(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v1/namespaces/prod/pods/app-0/exec" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		acceptExecWS(w, r, func(cmd []string, conn io.Writer) {
			switch cmd[0] {
			case "ls":
				out := "-rw-r--r-- 1 root root 5 2026-10-17 12:00:00 +0000 a.txt\n"
				_ = writeExecWSFrame(conn, k8s.WSOpBinary, append([]byte{execChanStdout}, []byte(out)...))
			case "id":
				_ = writeExecWSFrame(conn, k8s.WSOpBinary, append([]byte{execChanStdout}, []byte("root\n")...))
			case "cat":
				_ = writeExecWSFrame(conn, k8s.WSOpBinary, append([]byte{execChanStdout}, []byte("hello")...))
			case "mkdir", "mv":
				// Succeed silently
			}
		})
	}))
	defer srv.Close()

	client, err := k8s.NewClient(k8s.EndpointConfig{ServerURL: srv.URL, Timeout: 5 * time.Second})
	if err != nil {
		t.Fatal(err)
	}
	svc := New(client)

	listRes, apiErr := svc.ListPodFiles(context.Background(), "prod", "app-0", "app", "/app", false)
	if apiErr != nil {
		t.Fatalf("ListPodFiles failed: %v", apiErr)
	}
	if listRes.User != "root" || len(listRes.Entries) != 1 || listRes.Entries[0].Name != "a.txt" {
		t.Fatalf("unexpected ListPodFiles result: %+v", listRes)
	}

	readRes, apiErr := svc.ReadPodFile(context.Background(), "prod", "app-0", "app", "/app/a.txt", 1024)
	if apiErr != nil {
		t.Fatalf("ReadPodFile failed: %v", apiErr)
	}
	if readRes.IsBinary || readRes.TextPreview != "hello" || readRes.Size != 5 {
		t.Fatalf("unexpected ReadPodFile result: %+v", readRes)
	}

	if _, apiErr := svc.MkdirPodFile(context.Background(), "prod", "app-0", "app", "/app/newdir"); apiErr != nil {
		t.Fatalf("MkdirPodFile failed: %v", apiErr)
	}
	if _, apiErr := svc.RenamePodFile(context.Background(), "prod", "app-0", "app", "/app/a.txt", "/app/b.txt"); apiErr != nil {
		t.Fatalf("RenamePodFile failed: %v", apiErr)
	}
}
