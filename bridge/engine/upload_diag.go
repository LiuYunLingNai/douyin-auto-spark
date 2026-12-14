// SPDX-License-Identifier: GPL-3.0-only
package engine

import (
	"crypto/tls"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"regexp"
)

// UploadError deliberately excludes request URLs, headers, transport messages and
// response bodies. The worker may return only these fields to the plugin.
type UploadError struct {
	Stage, Kind, BizCode, CheckCode string
	HTTPStatus                      int
}

func (e *UploadError) Error() string { return "upload " + e.Stage + ": " + e.Kind }

var uploadNumber = regexp.MustCompile(`^-?[0-9]{1,20}$`)

func uploadCode(fields ...json.RawMessage) string {
	for _, raw := range fields {
		var n json.Number
		if len(raw) != 0 && json.Unmarshal(raw, &n) == nil && uploadNumber.MatchString(n.String()) && n.String() != "0" {
			return n.String()
		}
	}
	return ""
}

func uploadTransportKind(err error) string {
	var network net.Error
	var dns *net.DNSError
	var cert *tls.CertificateVerificationError
	switch {
	case errors.As(err, &network) && network.Timeout():
		return "timeout"
	case errors.As(err, &dns):
		return "dns"
	case errors.As(err, &cert):
		return "tls"
	default:
		return "network"
	}
}

// A nil body stops the stage immediately. On success, the upstream parser can
// still return the diagnostic if its required fields are missing or malformed.
func uploadResponse(client *http.Client, req *http.Request, stage string) ([]byte, *UploadError) {
	d := &UploadError{Stage: stage}
	resp, err := client.Do(req)
	if err != nil {
		d.Kind = uploadTransportKind(err)
		return nil, d
	}
	defer resp.Body.Close()
	d.HTTPStatus = resp.StatusCode
	const limit = 2 << 20
	body, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err != nil {
		d.Kind = uploadTransportKind(err)
		return nil, d
	}
	if len(body) > limit {
		d.Kind = "oversize"
		return nil, d
	}
	var meta struct {
		Status           json.RawMessage `json:"status_code"`
		Check            json.RawMessage `json:"check_code"`
		Code             json.RawMessage `json:"code"`
		ResponseMetadata struct {
			Error *struct {
				CodeN json.RawMessage
				Code  json.RawMessage
			}
		}
	}
	decodeErr := json.Unmarshal(body, &meta)
	serviceErr := meta.ResponseMetadata.Error
	var rejected bool
	if decodeErr == nil {
		d.CheckCode = uploadCode(meta.Check)
		d.BizCode = uploadCode(meta.Status)
		if serviceErr != nil {
			if d.BizCode == "" {
				d.BizCode = uploadCode(serviceErr.CodeN, serviceErr.Code)
			}
			// A named VOD error is useful for classification, but don't echo it.
			var name string
			_ = json.Unmarshal(serviceErr.Code, &name)
			rejected = name != "" && name != "0"
		}
		rejected = rejected || d.BizCode != ""
		// Generic top-level codes differ across services. Outside TOS, keep
		// them as context only if the normal upload parser also finds an error.
		code := uploadCode(meta.Code)
		if d.BizCode == "" && ((stage == "put" && code != "2000") || (stage != "put" && code != "200")) {
			d.BizCode = code
		}
	}
	switch {
	case resp.StatusCode < 200 || resp.StatusCode >= 300:
		d.Kind = "http"
	case len(body) == 0:
		d.Kind = "empty"
	case decodeErr != nil:
		d.Kind = "invalid"
	case rejected || (stage == "put" && d.BizCode != ""):
		d.Kind = "rejected"
	default:
		d.Kind = "missing"
		return body, d
	}
	return nil, d
}
