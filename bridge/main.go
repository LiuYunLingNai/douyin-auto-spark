package main

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"

	"gobot/internal/engine"
	"gobot/internal/login"
	"gobot/internal/qr"
	"gobot/internal/webapi"
)

type request struct {
	Action, Cookie, DeviceID, UID, Text, ChatID string
	Data                                        []byte
	Image                                       engine.ImageAsset
}

var input = json.NewDecoder(os.Stdin)
var output = json.NewEncoder(os.Stdout)

func scan() (*login.LoginResult, error) {
	return login.QRLogin(login.Hooks{
		OnQrcode: func(content, png, token string) {
			if content != "" {
				if image, err := qr.RenderPNG(content); err == nil {
					png = base64.StdEncoding.EncodeToString(image)
				}
			}
			output.Encode(map[string]string{"event": "qr", "png": png})
		},
		OnScanned: func(string) { output.Encode(map[string]string{"event": "scanned"}) },
		PromptSmsCode: func(string) string {
			output.Encode(map[string]string{"event": "sms"})
			var code string
			input.Decode(&code)
			return code
		},
	}, "")
}

type chat struct {
	ID, Name, Remark, UID string
	Group, History        bool
}

func conversations(client *engine.Client, shorts map[string]uint64) ([]chat, error) {
	const pageSize = 20
	var rows []engine.Conversation
	seen := make(map[string]bool)
	for cursor := 0; cursor < 500; cursor += pageSize {
		page, err := client.ListConversations(pageSize, cursor)
		if err != nil {
			return nil, err
		}
		before := len(rows)
		for _, row := range page {
			if row.ConvID != "" && !seen[row.ConvID] {
				seen[row.ConvID] = true
				rows = append(rows, row)
			}
		}
		if len(page) < pageSize || len(rows) == before {
			break
		}
	}
	friends, friendErr := webapi.ListFriends(client.Cookie, client.DeviceID)
	contacts := make(map[string]webapi.Friend)
	for _, friend := range friends {
		uid := friend.UID.String()
		id := engine.BuildConvID(client.CkUid, uid)
		if id == "" || engine.ParseUint(uid) == 0 {
			continue
		}
		contacts[id] = friend
		if !seen[id] {
			seen[id] = true
			rows = append(rows, engine.Conversation{ConvID: id})
		}
	}
	chats := []chat{}
	ids := []string{}
	positions := map[string]int{}
	for _, row := range rows {
		item := chat{ID: row.ConvID, Group: row.IsGroup, History: row.LastMsgTime > 0}
		if row.IsGroup {
			item.Name = row.Name
		} else if friend, ok := contacts[row.ConvID]; ok {
			item.UID = friend.UID.String()
			item.Name = friend.Nickname
			item.Remark = friend.Remark
		} else {
			parts := strings.Split(row.ConvID, ":")
			if len(parts) != 4 || parts[0] != "0" || parts[1] != "1" {
				continue
			}
			switch client.CkUid {
			case parts[2]:
				item.UID = parts[3]
			case parts[3]:
				item.UID = parts[2]
			default:
				continue
			}
			if item.UID == client.CkUid || engine.ParseUint(item.UID) == 0 {
				continue
			}
			for _, member := range row.Members {
				if member.UID == item.UID && member.SecUID != "" {
					ids = append(ids, member.SecUID)
					positions[member.SecUID] = len(chats)
					break
				}
			}
		}
		shorts[row.ConvID] = engine.ParseUint(row.ShortID)
		chats = append(chats, item)
	}
	for len(ids) > 0 {
		size := min(50, len(ids))
		users := webapi.FetchUserInfo(client.Cookie, ids[:size], client.DeviceID)
		for id, user := range users {
			if pos, ok := positions[id]; ok {
				chats[pos].Name = user.Nickname
				chats[pos].Remark = user.Remark
			}
		}
		ids = ids[size:]
	}
	if friendErr != nil {
		if len(chats) == 0 {
			return nil, friendErr
		}
		output.Encode(map[string]string{"event": "warning", "message": "好友列表读取失败，仅展示已有会话"})
	}
	return chats, nil
}

type session struct {
	client *engine.Client
	shorts map[string]uint64
}

func (current *session) handle(req request) (any, error) {
	switch req.Action {
	case "login":
		return scan()
	case "open":
		if req.Cookie == "" {
			return nil, errors.New("缺少 Cookie")
		}
		if req.DeviceID == "" {
			req.DeviceID = login.GenDeviceID()
		}
		probe := login.ProbeCookie(req.Cookie, req.DeviceID)
		if probe.Expired {
			return nil, errors.New("Cookie 无效，请重新扫码")
		}
		if !probe.Alive || engine.ParseUint(probe.UID) == 0 {
			return nil, errors.New("无法确认登录状态，请检查网络后重试")
		}
		if req.UID != "" && req.UID != probe.UID {
			return nil, errors.New("账号 UID 不符，请重新扫码")
		}
		current.client = engine.New(req.Cookie, probe.UID, req.DeviceID)
		current.shorts = map[string]uint64{}
		return map[string]string{"uid": probe.UID, "deviceId": req.DeviceID}, nil
	}
	if current.client == nil {
		return nil, errors.New("请先登录")
	}
	switch req.Action {
	case "list":
		return conversations(current.client, current.shorts)
	case "upload":
		return current.client.UploadImage(req.Data)
	case "text", "image":
		short, ok := current.shorts[req.ChatID]
		if !ok {
			return nil, errors.New("未找到该会话")
		}
		if req.Action == "text" {
			return receipt(current.client.SendTextEx(req.ChatID, short, req.Text))
		}
		return receipt(current.client.SendImageResult(req.ChatID, short, req.Image))
	}
	return nil, errors.New("未知操作")
}

func receipt(result engine.SendResult, err error) (any, error) {
	if err != nil {
		return nil, err
	}
	var review struct {
		Code uint64 `json:"status_code"`
	}
	if json.Unmarshal([]byte(result.CheckMessage), &review) == nil && review.Code != 0 {
		result.CheckCode = review.Code
	}
	return map[string]any{"status": result.Status, "checkCode": result.CheckCode, "messageId": result.ServerMsgID}, nil
}

func main() {
	current := session{}
	for {
		var req request
		if input.Decode(&req) != nil {
			return
		}
		result, err := current.handle(req)
		if err != nil {
			message, _, _ := strings.Cut(err.Error(), ":")
			if req.Action == "login" && strings.Contains(message, "http") {
				message = "扫码登录网络异常"
			}
			output.Encode(map[string]string{"error": fmt.Sprintf("%s 操作失败，%s", req.Action, message)})
		} else {
			output.Encode(map[string]any{"result": result})
		}
	}
}
