package main

import (
	"bytes"
	"context"
	"crypto/md5"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"gobot/internal/engine"
	"gobot/internal/media"
	"hash/crc32"
	"io"
	"net/http"
	"reflect"
	"strconv"
	"strings"
	"testing"
)

type fakeTransport func(*http.Request) (*http.Response, error)

func (f fakeTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestUploadDiagnostics(t *testing.T) {
	// One-pixel GIF fixture.
	q := request{ImageID: "sample", Data: "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="}
	originalImage, err := base64.StdEncoding.DecodeString(q.Data)
	if err != nil {
		t.Fatal(err)
	}
	good := []string{
		`{"public_image_config":{"access_key_id":"fake","secret_access_key":"fake","space_name":"fake","session_token":"fake"}}`,
		`{"Result":{"UploadAddress":{"StoreInfos":[{"StoreUri":"sample","Auth":"fake"}],"UploadHosts":["local.invalid"],"SessionKey":"fake"}}}`,
		`{"code":2000}`,
		`{"Result":{"Results":[{"Uri":"sample"}]}}`,
	}
	original := http.DefaultTransport
	t.Cleanup(func() { http.DefaultTransport = original })
	for _, tc := range []struct {
		name         string
		step, status int
		body         string
		want         object
	}{
		{"config", 0, 403, `{"status_code":"7821","check_code":27,"message":"cookie=private"}`, object{"error": "upload_failed", "httpStatus": 403, "bizCode": "7821", "checkCode": "27", "detail": "config:http"}},
		{"empty", 0, 200, "", object{"error": "upload_failed", "httpStatus": 200, "detail": "config:empty"}},
		{"invalid", 0, 200, "<html>private</html>", object{"error": "upload_failed", "httpStatus": 200, "detail": "config:invalid"}},
		{"apply", 1, 200, `{"ResponseMetadata":{"Error":{"CodeN":1234,"Code":"private","Message":"private"}}}`, object{"error": "upload_failed", "httpStatus": 200, "bizCode": "1234", "detail": "apply:rejected"}},
		{"incomplete_address", 1, 200, `{"Result":{"UploadAddress":{"StoreInfos":[{}],"UploadHosts":[""]}}}`, object{"error": "upload_failed", "httpStatus": 200, "detail": "apply:missing"}},
		{"named_error", 1, 400, `{"ResponseMetadata":{"Error":{"Code":"private"}}}`, object{"error": "upload_failed", "httpStatus": 400, "detail": "apply:http"}},
		{"empty_error", 1, 200, strings.Replace(good[1], `{"Result"`, `{"ResponseMetadata":{"Error":{}},"Result"`, 1), object{"uploaded": true}},
		{"timeout", 2, 0, "", object{"error": "upload_failed", "detail": "put:timeout"}},
		{"put", 2, 200, `{"code":4100,"message":"https://local.invalid/private"}`, object{"error": "upload_failed", "httpStatus": 200, "bizCode": "4100", "detail": "put:rejected"}},
		{"commit", 3, 200, `{"Result":{"Results":[{"Encryption":{"SecretKey":"private"}}]}}`, object{"error": "upload_failed", "httpStatus": 200, "detail": "commit:no_uri"}},
		{"commit_no_results", 3, 200, `{"Result":{"Results":[]}}`, object{"error": "upload_failed", "httpStatus": 200, "detail": "commit:no_results"}},
		{"commit_bad_result", 3, 200, `{"Result":{"Results":[{"Uri":42}]}}`, object{"error": "upload_failed", "httpStatus": 200, "detail": "commit:invalid"}},
		{"commit_http", 3, 502, good[3], object{"error": "upload_failed", "httpStatus": 502, "detail": "commit:http"}},
		{"string_code", 2, 200, `{"code":"2000"}`, object{"uploaded": true}},
		{"success", 3, 200, good[3], object{"uploaded": true}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			calls := 0
			var sealed []byte
			http.DefaultTransport = fakeTransport(func(r *http.Request) (*http.Response, error) {
				step := calls
				calls++
				if step == 1 && r.URL.Query().Get("FileSize") != strconv.Itoa(len(originalImage)+28) {
					t.Fatal("apply must request the encrypted size")
				}
				if step == 2 {
					var readErr error
					sealed, readErr = io.ReadAll(r.Body)
					if readErr != nil {
						t.Fatal(readErr)
					}
					if len(sealed) != len(originalImage)+28 || r.Header.Get("Content-CRC32") != fmt.Sprintf("%08x", crc32.ChecksumIEEE(sealed)) {
						t.Fatal("storage size and checksum must match encrypted bytes")
					}
				}
				status, body := 200, good[step]
				if step == tc.step {
					if tc.status == 0 {
						return nil, context.DeadlineExceeded
					}
					status, body = tc.status, tc.body
				}
				return &http.Response{StatusCode: status, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(body))}, nil
			})
			assets := map[string]engine.ImageAsset{}
			got := upload(engine.New("", "1", "1"), assets, q)
			if !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("diagnostic mismatch: %#v", got)
			}
			encoded, _ := json.Marshal(got)
			if strings.Contains(string(encoded), "private") || strings.Contains(string(encoded), "fake") {
				t.Fatal("leaked upstream content")
			}
			if tc.want["uploaded"] == true {
				asset := assets[q.ImageID]
				if calls != len(good) || asset.Oid != "sample" || asset.CoverWidth != 1 || asset.CoverHeight != 1 {
					t.Fatal("missing upload receipt")
				}
				digest := md5.Sum(originalImage)
				if asset.DataSize != len(originalImage) || asset.Md5 != hex.EncodeToString(digest[:]) {
					t.Fatal("message metadata must describe the original image")
				}
				decoded, err := media.DecryptImage(sealed, asset.Skey)
				if err != nil || !bytes.Equal(decoded, originalImage) {
					t.Fatal("JumpByte must be able to decrypt the exact original GIF")
				}
				if strings.Contains(string(encoded), asset.Skey) {
					t.Fatal("upload response leaked the image key")
				}
			} else if calls != tc.step+1 || len(assets) != 0 {
				t.Fatal("continued past a failed upload")
			}
		})
	}
}

func TestRejectInvalidImagesBeforeNetwork(t *testing.T) {
	for _, data := range []string{"", "?", base64.StdEncoding.EncodeToString([]byte("not an image"))} {
		if upload(nil, nil, request{ImageID: "sample", Data: data})["error"] != "invalid_image" {
			t.Fatal("invalid image accepted")
		}
	}
}

func TestSendSparkEmoji(t *testing.T) {
	original := http.DefaultTransport
	t.Cleanup(func() { http.DefaultTransport = original })
	calls := 0
	http.DefaultTransport = fakeTransport(func(r *http.Request) (*http.Response, error) {
		calls++
		body, err := io.ReadAll(r.Body)
		if err != nil {
			t.Fatal(err)
		}
		for _, field := range []string{
			`"display_name":"续火花"`, `"aweType":507`, `"emoji_source":"system_provided"`,
			`"emoji_type":"lite_emoji"`, `"sticker_type":12`, `"version":2`,
			`"url_list":["https://cdn.douyinpic.com/spark.png"]`,
		} {
			if !bytes.Contains(body, []byte(field)) {
				t.Fatalf("missing emoji message field %s", field)
			}
		}
		// Protobuf f6 -> f100 -> f1, server message ID 123.
		ack := []byte{0x32, 0x05, 0xa2, 0x06, 0x02, 0x08, 0x7b}
		return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(bytes.NewReader(ack))}, nil
	})
	c := engine.New("", "1", "1")
	q := request{ConvID: "0:1:1:2", ShortID: "456", URL: "https://cdn.douyinpic.com/spark.png"}
	if got := sendSparkEmoji(c, q); got["messageId"] != "123" {
		t.Fatalf("wrong receipt: %#v", got)
	}
	q.URL = "https://douyinpic.com.example/spark.png"
	if got := sendSparkEmoji(c, q); got["error"] != "invalid" || calls != 1 {
		t.Fatal("unexpected request for invalid CDN URL")
	}
}

func TestReceipts(t *testing.T) {
	r := engine.SendResult{ServerMsgID: "9876543210123456789", HTTPStatus: 200}
	if receipt(r, nil)["messageId"] != r.ServerMsgID {
		t.Fatal("id precision")
	}

	// Transport timeouts have no response codes.
	timeoutRes := receipt(engine.SendResult{}, errors.New("context deadline exceeded (Client.Timeout)"))
	if timeoutRes["error"] != "unknown" || timeoutRes["detail"] != "request_timeout" {
		t.Fatalf("unexpected timeout diag: %#v", timeoutRes)
	}
	if _, hasHTTP := timeoutRes["httpStatus"]; hasHTTP {
		t.Fatalf("must not fabricate httpStatus on timeout: %#v", timeoutRes)
	}
	if _, hasBiz := timeoutRes["bizCode"]; hasBiz {
		t.Fatalf("must not fabricate bizCode on timeout: %#v", timeoutRes)
	}

	// Missing server message id with HTTP 200
	missingID := receipt(engine.SendResult{HTTPStatus: 200}, nil)
	if missingID["error"] != "unknown" || missingID["httpStatus"] != 200 || missingID["detail"] != "missing_server_msg_id" {
		t.Fatalf("unexpected missing id diag: %#v", missingID)
	}

	// Upstream HTTP 403 error
	httpErr := receipt(engine.SendResult{HTTPStatus: 403}, errors.New("HTTP 403: forbidden"))
	if httpErr["error"] != "unknown" || httpErr["httpStatus"] != 403 || httpErr["detail"] != "http_status_403" {
		t.Fatalf("unexpected http error diag: %#v", httpErr)
	}

	// Outer envelope rejection status
	envErr := receipt(engine.SendResult{HTTPStatus: 200, EnvelopeStatus: 100}, errors.New("发送失败 status=100"))
	if envErr["error"] != "rejected" || envErr["httpStatus"] != 200 || envErr["bizCode"] != "100" {
		t.Fatalf("unexpected envelope rejection diag: %#v", envErr)
	}

	// Inner send status + review JSON check code & message
	r2 := engine.SendResult{
		HTTPStatus: 200,
		Status:     7188,
		Check:      102,
		Review:     `{"status_code":7188,"status_msg":"对方设置了隐私权限 cookie=secret123"}`,
	}
	rej := receipt(r2, nil)
	if rej["error"] != "rejected" || rej["bizCode"] != "7188" || rej["checkCode"] != "102" {
		t.Fatalf("unexpected review rejection diag: %#v", rej)
	}
	if detail, _ := rej["detail"].(string); strings.Contains(detail, "secret123") {
		t.Fatalf("detail must redact sensitive tokens/cookies: %q", detail)
	}

	// An ambiguous review stays unknown.
	r3 := engine.SendResult{HTTPStatus: 200, Status: 0, Check: 55}
	amb := receipt(r3, nil)
	if amb["error"] != "unknown" || amb["checkCode"] != "55" || amb["detail"] != "review_check_unconfirmed" {
		t.Fatalf("unexpected ambiguous check diag: %#v", amb)
	}
}
