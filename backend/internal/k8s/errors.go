package k8s

import (
	"fmt"
	"regexp"
	"strings"
)

const (
	ErrInvalidParams  = -32602
	ErrMethodNotFound = -32601
	ErrNoSession      = -32002
	ErrAuth           = -32010
	ErrForbidden      = -32011
	ErrNotFound       = -32012
	ErrConflict       = -32013
	ErrUpstream       = -32020
)

type APIError struct {
	Code       int    `json:"code"`
	HTTPStatus int    `json:"httpStatus,omitempty"`
	Message    string `json:"message"`
	Detail     string `json:"detail,omitempty"`
}

func (e *APIError) Error() string {
	if e == nil {
		return ""
	}
	if e.Detail != "" {
		return fmt.Sprintf("%s (%s)", e.Message, e.Detail)
	}
	return e.Message
}

func NewError(code int, msg string) *APIError {
	return &APIError{Code: code, Message: msg}
}

func NewErrorWithDetail(code int, msg, detail string) *APIError {
	return &APIError{Code: code, Message: msg, Detail: detail}
}

func NewHTTPError(code, status int, msg, detail string) *APIError {
	return &APIError{Code: code, HTTPStatus: status, Message: msg, Detail: detail}
}

var (
	rePEMBlock    = regexp.MustCompile(`(?s)-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----.*?-----END [A-Z0-9 ]*PRIVATE KEY-----`)
	reBearerToken = regexp.MustCompile(`(?i)\b(bearer)\s+[A-Za-z0-9._~+/=-]{8,}`)
	reBasicAuth   = regexp.MustCompile(`(?i)\b(basic)\s+[A-Za-z0-9+/=]{8,}`)
)

// Redact replaces explicit secret values and common credential patterns (Bearer, Basic, PEM keys).
func Redact(text string, secrets ...string) string {
	if text == "" {
		return ""
	}
	out := rePEMBlock.ReplaceAllString(text, "[REDACTED_PRIVATE_KEY]")
	out = reBearerToken.ReplaceAllString(out, "$1 [REDACTED]")
	out = reBasicAuth.ReplaceAllString(out, "$1 [REDACTED]")
	for _, s := range secrets {
		trimmed := strings.TrimSpace(s)
		if len(trimmed) < 4 {
			continue
		}
		out = strings.ReplaceAll(out, trimmed, "[REDACTED]")
		if trimmed != s && len(s) >= 4 {
			out = strings.ReplaceAll(out, s, "[REDACTED]")
		}
	}
	return out
}

// RedactAndTruncate ALWAYS redacts secrets before truncating so partial secret prefixes are never leaked.
func RedactAndTruncate(text string, maxBytes int, secrets ...string) string {
	clean := Redact(text, secrets...)
	if maxBytes <= 0 || len(clean) <= maxBytes {
		return clean
	}
	return clean[:maxBytes] + "\n... [truncated]"
}
