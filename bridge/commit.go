package engine

import (
	"bytes"
	"encoding/json"
	"fmt"
	"regexp"
)

func commitBody(sessionKey string, images [][]byte) ([]byte, error) {
	request := map[string]any{"SessionKey": sessionKey}
	if len(images) != 0 {
		policy := map[string]string{"policy-set": "check,thumb,medium,large"}
		if bytes.HasPrefix(images[0], []byte("GIF8")) {
			policy = map[string]string{"policy-set": "still", "still-width": "480", "still-height": "480"}
		}
		request["Functions"] = []any{map[string]any{
			"name": "Encryption",
			"input": map[string]any{
				"Config":       map[string]string{"copies": "cipher_v2"},
				"PolicyParams": policy,
			},
		}}
	}
	return json.Marshal(request)
}

var commitCode = regexp.MustCompile(`^[a-zA-Z0-9_.-]{1,64}$`)

func checkCommit(status int, body []byte) error {
	var reply struct {
		ResponseMetadata struct {
			Error *struct{ Code any }
		}
	}
	if json.Unmarshal(body, &reply) != nil {
		return fmt.Errorf("HTTP %d，无法解析上传回执", status)
	}
	if rejection := reply.ResponseMetadata.Error; rejection != nil {
		code := fmt.Sprint(rejection.Code)
		if !commitCode.MatchString(code) {
			code = "未知"
		}
		return fmt.Errorf("HTTP %d，服务端错误码 %s", status, code)
	}
	if status < 200 || status >= 300 {
		return fmt.Errorf("HTTP %d", status)
	}
	return nil
}
