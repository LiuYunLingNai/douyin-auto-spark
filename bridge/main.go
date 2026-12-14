// SPDX-License-Identifier: GPL-3.0-only
package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"gobot/internal/engine"
	"gobot/internal/login"
	"gobot/internal/qr"
	"gobot/internal/webapi"
	"image"
	"io"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"
)

type object = map[string]any
type request struct{ Action, UID, Cookie, DeviceID, Code, ConvID, ShortID, Text, ImageID, Data, URL string }
type chat struct {
	ID     string `json:"convId"`
	Short  string `json:"shortId"`
	Kind   string `json:"kind"`
	Name   string `json:"name"`
	Avatar string `json:"avatar"`
	Last   int64  `json:"lastMessage"`
}

var input = json.NewDecoder(os.Stdin)
var output = json.NewEncoder(os.Stdout)

func scan() object {
	r, err := login.QRLogin(login.Hooks{
		OnQrcode: func(content, png, _ string) {
			if content != "" {
				if data, err := qr.RenderPNG(content); err == nil {
					png = base64.StdEncoding.EncodeToString(data)
				}
			}
			output.Encode(object{"event": "qr", "qr": "data:image/png;base64," + png})
		},
		OnScanned: func(string) { output.Encode(object{"event": "scanned"}) },
		PromptSmsCode: func(string) string {
			output.Encode(object{"event": "verify"})
			var v request
			if input.Decode(&v) != nil || v.Action != "verify" {
				return ""
			}
			return v.Code
		},
	}, "")
	if err != nil {
		return object{"error": "login_failed"}
	}
	p := login.ProbeCookie(r.Cookie, r.DeviceID)
	if !p.Alive || engine.ParseUint(p.UID) == 0 || (r.UID != "" && r.UID != p.UID) {
		return object{"error": "unverified"}
	}
	return object{"uid": p.UID, "nickname": p.Name, "cookie": r.Cookie, "deviceId": r.DeviceID}
}
func contacts(c *engine.Client, rows map[string]chat) bool {
	client := &http.Client{Timeout: 15 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	query := url.Values{"aid": {"339757"}, "device_platform": {"webapp"}, "version_code": {"21.6.0"}, "version_name": {"1.1.31"}, "device_id": {c.DeviceID}, "channel": {"channel_pc_web"}, "count": {"100"}, "order_by": {"1"}, "need_all_friend": {"1"}, "recommend_type": {"22"}, "only_total": {"0"}, "vcd_count": {"0"}, "hotsoon_has_more": {"0"}}
	cursor := 0
	for page := 0; page < 50; page++ {
		query.Set("cursor", strconv.Itoa(cursor))
		req, _ := http.NewRequest("GET", "https://imdesktop.douyin.com/aweme/v1/web/familiar/list/?"+query.Encode(), nil)
		req.Header.Set("Cookie", c.Cookie)
		req.Header.Set("Referer", "https://imdesktop.douyin.com/")
		resp, err := client.Do(req)
		if err != nil {
			return false
		}
		var data struct {
			Status *int `json:"status_code"`
			More   bool `json:"has_more"`
			Cursor int  `json:"cursor"`
			Users  []struct {
				UID      json.Number `json:"uid"`
				Nickname string      `json:"nickname"`
				Remark   string      `json:"remark_name"`
				Avatar   struct {
					URLs []string `json:"url_list"`
				} `json:"avatar_thumb"`
			} `json:"user_list"`
		}
		err = json.NewDecoder(io.LimitReader(resp.Body, 8<<20)).Decode(&data)
		resp.Body.Close()
		if err != nil || resp.StatusCode != 200 || data.Status == nil || *data.Status != 0 || data.Users == nil {
			return false
		}
		for _, u := range data.Users {
			id := engine.BuildConvID(c.CkUid, u.UID.String())
			if id == "" {
				continue
			}
			row := rows[id]
			row.ID = id
			row.Kind = "friend"
			row.Name = u.Remark
			if row.Name == "" {
				row.Name = u.Nickname
			}
			if len(u.Avatar.URLs) > 0 {
				row.Avatar = u.Avatar.URLs[0]
			}
			rows[id] = row
		}
		if !data.More {
			return true
		}
		if data.Cursor <= cursor {
			return false
		}
		cursor = data.Cursor
	}
	return false
}
func list(c *engine.Client) object {
	rows := map[string]chat{}
	missing := map[string]string{}
	partial := false
	for cursor := 0; cursor < 500; cursor += 20 {
		page, err := c.ListConversations(20, cursor)
		if err != nil {
			partial = true
			break
		}
		before := len(rows)
		for _, v := range page {
			row := chat{ID: v.ConvID, Short: v.ShortID, Kind: "group", Name: v.Name, Avatar: v.Avatar, Last: v.LastMsgTime}
			if v.IsGroup {
				if engine.ParseUint(row.ID) == 0 {
					continue
				}
			} else {
				parts := strings.Split(v.ConvID, ":")
				if len(parts) != 4 {
					continue
				}
				peer := parts[3]
				if peer == c.CkUid {
					peer = parts[2]
				}
				if engine.BuildConvID(c.CkUid, peer) != row.ID {
					continue
				}
				row.Kind = "friend"
				row.Name = peer
				for _, m := range v.Members {
					if m.UID == peer && m.SecUID != "" {
						missing[m.SecUID] = row.ID
						break
					}
				}
			}
			rows[row.ID] = row
		}
		if len(page) < 20 {
			break
		}
		if len(rows) == before || cursor == 480 {
			partial = true
			break
		}
	}
	if !contacts(c, rows) {
		partial = true
	}
	if partial && len(rows) == 0 {
		return object{"error": "sync_failed"}
	}
	ids := []string{}
	for sec, id := range missing {
		if name := rows[id].Name; name == "" || engine.ParseUint(name) > 0 || rows[id].Avatar == "" {
			ids = append(ids, sec)
		}
	}
	for len(ids) > 0 {
		n := min(50, len(ids))
		for sec, u := range webapi.FetchUserInfo(c.Cookie, ids[:n], c.DeviceID) {
			id, ok := missing[sec]
			if !ok {
				continue
			}
			row := rows[id]
			if row.Name == "" || engine.ParseUint(row.Name) > 0 {
				row.Name = u.Nickname
			}
			if u.Avatar != "" {
				row.Avatar = u.Avatar
			}
			rows[id] = row
		}
		ids = ids[n:]
	}
	result := []chat{}
	for _, row := range rows {
		result = append(result, row)
	}
	return object{"rows": result, "partial": partial}
}

var (
	reSensitiveKV = regexp.MustCompile(`(?i)\b(cookie|token|ticket|sessionid|authorization|passport_csrf_token|secret|password|ttwid|odin_tt)\s*[=:]\s*[^\s,;'"&]+`)
	reLongSecret  = regexp.MustCompile(`[A-Za-z0-9+/=_-]{28,}`)
	reHTTPStatus  = regexp.MustCompile(`^HTTP\s+(\d{3})\b`)
	reSendStatus  = regexp.MustCompile(`^发送失败 status=(\d+)\b`)
)

func sanitizeDiagText(s string) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return ""
	}
	s = strings.NewReplacer("\r", " ", "\n", " ", "\t", " ").Replace(s)
	s = reSensitiveKV.ReplaceAllString(s, "$1=[REDACTED]")
	s = reLongSecret.ReplaceAllString(s, "[REDACTED]")
	if strings.Contains(strings.ToLower(s), "http://") || strings.Contains(strings.ToLower(s), "https://") {
		return ""
	}
	runes := []rune(s)
	if len(runes) > 120 {
		s = string(runes[:120])
	}
	return strings.TrimSpace(s)
}

func jsonCodeString(v json.Number) string {
	s := strings.TrimSpace(v.String())
	if s == "" || s == "0" {
		return ""
	}
	if _, err := strconv.ParseInt(s, 10, 64); err == nil {
		return s
	}
	if _, err := strconv.ParseUint(s, 10, 64); err == nil {
		return s
	}
	return ""
}

func diagObject(errKind string, httpStatus int, bizCode, checkCode, detail string) object {
	out := object{"error": errKind}
	if httpStatus >= 100 && httpStatus <= 599 {
		out["httpStatus"] = httpStatus
	}
	if bizCode != "" {
		out["bizCode"] = bizCode
	}
	if checkCode != "" {
		out["checkCode"] = checkCode
	}
	if detail = sanitizeDiagText(detail); detail != "" {
		out["detail"] = detail
	}
	return out
}

func receipt(r engine.SendResult, err error) object {
	httpStatus := r.HTTPStatus
	bizCode := ""
	if r.EnvelopeStatus != 0 {
		bizCode = strconv.FormatUint(r.EnvelopeStatus, 10)
	}
	checkCode := ""
	if r.Check != 0 {
		checkCode = strconv.FormatUint(r.Check, 10)
	}

	if err != nil {
		msg := err.Error()
		if m := reSendStatus.FindStringSubmatch(msg); len(m) == 2 {
			if bizCode == "" && m[1] != "0" {
				bizCode = m[1]
			}
			return diagObject("rejected", httpStatus, bizCode, checkCode, "envelope_rejected")
		}
		if m := reHTTPStatus.FindStringSubmatch(msg); len(m) == 2 {
			if httpStatus == 0 {
				if n, convErr := strconv.Atoi(m[1]); convErr == nil {
					httpStatus = n
				}
			}
			return diagObject("unknown", httpStatus, bizCode, checkCode, "http_status_"+strconv.Itoa(httpStatus))
		}
		lower := strings.ToLower(msg)
		detail := "transport_error"
		if strings.Contains(lower, "timeout") || strings.Contains(lower, "deadline exceeded") {
			detail = "request_timeout"
		} else if strings.Contains(lower, "eof") || strings.Contains(lower, "reset") || strings.Contains(lower, "refused") {
			detail = "connection_interrupted"
		}
		return diagObject("unknown", httpStatus, bizCode, checkCode, detail)
	}

	var review struct {
		StatusCode   json.Number `json:"status_code"`
		CheckCode    json.Number `json:"check_code"`
		StatusMsg    string      `json:"status_msg"`
		CheckMessage string      `json:"check_message"`
		Message      string      `json:"message"`
	}
	if strings.TrimSpace(r.Review) != "" {
		dec := json.NewDecoder(strings.NewReader(r.Review))
		dec.UseNumber()
		_ = dec.Decode(&review)
	}

	if r.Status != 0 {
		bizCode = strconv.FormatUint(r.Status, 10)
	} else if rc := jsonCodeString(review.StatusCode); rc != "" {
		bizCode = rc
	}
	if checkCode == "" {
		if cc := jsonCodeString(review.CheckCode); cc != "" {
			checkCode = cc
		}
	}

	reviewText := review.StatusMsg
	if reviewText == "" {
		reviewText = review.CheckMessage
	}
	if reviewText == "" {
		reviewText = review.Message
	}

	if r.Status != 0 || jsonCodeString(review.StatusCode) != "" {
		detail := reviewText
		if detail == "" {
			detail = "upstream_rejected"
		}
		return diagObject("rejected", httpStatus, bizCode, checkCode, detail)
	}
	// An ambiguous review flag blocks retry.
	if r.Check != 0 {
		detail := reviewText
		if detail == "" {
			detail = "review_check_unconfirmed"
		}
		return diagObject("unknown", httpStatus, bizCode, checkCode, detail)
	}
	if engine.ParseUint(r.ServerMsgID) == 0 {
		return diagObject("unknown", httpStatus, bizCode, checkCode, "missing_server_msg_id")
	}
	return object{"messageId": r.ServerMsgID}
}

// Image keys stay in the account worker.
func upload(c *engine.Client, assets map[string]engine.ImageAsset, q request) object {
	const maxBytes = 5 << 20
	if q.ImageID == "" || len(q.Data) > base64.StdEncoding.EncodedLen(maxBytes) {
		return object{"error": "invalid_image"}
	}
	data, err := base64.StdEncoding.DecodeString(q.Data)
	if err != nil || len(data) > maxBytes {
		return object{"error": "invalid_image"}
	}
	info, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || info.Width <= 0 || info.Height <= 0 || info.Width > 25000000/info.Height {
		return object{"error": "invalid_image"}
	}
	if _, _, err = image.Decode(bytes.NewReader(data)); err != nil {
		return object{"error": "invalid_image"}
	}
	asset, err := c.UploadImage(data)
	if err != nil {
		var d *engine.UploadError
		if errors.As(err, &d) {
			return diagObject("upload_failed", d.HTTPStatus, d.BizCode, d.CheckCode, d.Stage+":"+d.Kind)
		}
		return object{"error": "upload_failed"}
	}
	if asset.Oid == "" || asset.Skey == "" {
		return diagObject("upload_failed", 0, "", "", "commit:missing")
	}
	assets[q.ImageID] = asset
	return object{"uploaded": true}
}

var sparkEmojiCDN = regexp.MustCompile(`(?i)\.(douyinpic|douyinstatic|byteimg|douyincdn|pstatp|douyin|douyinvod)\.com$`)

func sendSparkEmoji(c *engine.Client, q request) object {
	u, err := url.Parse(q.URL)
	if err != nil || len(q.URL) > 2048 || u.Scheme != "https" || u.User != nil ||
		u.Port() != "" || u.Fragment != "" || u.Path == "" || u.Path == "/" || !sparkEmojiCDN.MatchString(u.Hostname()) {
		return object{"error": "invalid"}
	}
	return receipt(c.SendEmojiResult(q.ConvID, engine.ParseUint(q.ShortID), engine.EmojiSpec{
		DisplayName: "续火花", URL: u.String(), ImageType: "png", Width: 100, Height: 100,
	}))
}

func main() {
	var c *engine.Client
	assets := make(map[string]engine.ImageAsset)
	for {
		var q request
		if input.Decode(&q) != nil {
			return
		}
		var result object
		switch {
		case q.Action == "version":
			result = object{"version": "2.0.0", "revision": "b252442", "images": true, "uploadDiagnostics": true, "encryptedImageUpload": true, "sparkEmoji": true}
		case q.Action == "login":
			result = scan()
		case q.Action == "open":
			c = nil
			clear(assets)
			p := login.ProbeCookie(q.Cookie, q.DeviceID)
			if p.Expired {
				result = object{"error": "expired"}
			} else if !p.Alive || p.UID != q.UID || engine.ParseUint(p.UID) == 0 {
				result = object{"error": "unverified"}
			} else {
				c = engine.New(q.Cookie, p.UID, q.DeviceID)
				result = object{"nickname": p.Name, "images": true, "sparkEmoji": true}
			}
		case c == nil:
			result = object{"error": "closed"}
		case q.Action == "list":
			result = list(c)
		case q.Action == "text" && q.Text != "" && q.ConvID != "":
			result = receipt(c.SendTextEx(q.ConvID, engine.ParseUint(q.ShortID), q.Text))
		case q.Action == "upload":
			result = upload(c, assets, q)
		case q.Action == "sparkEmoji" && q.ConvID != "":
			result = sendSparkEmoji(c, q)
		case q.Action == "image" && q.ConvID != "":
			if asset, ok := assets[q.ImageID]; ok {
				result = receipt(c.SendImageResult(q.ConvID, engine.ParseUint(q.ShortID), asset))
			} else {
				result = object{"error": "invalid_image"}
			}
		default:
			result = object{"error": "invalid"}
		}
		if output.Encode(result) != nil {
			return
		}
	}
}
