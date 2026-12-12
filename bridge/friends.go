package webapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
)

type Friend struct {
	UID      json.Number `json:"uid"`
	Nickname string      `json:"nickname"`
	Remark   string      `json:"remark_name"`
}

func ListFriends(cookie, deviceID string) ([]Friend, error) {
	query := url.Values{
		"aid": {"339757"}, "device_platform": {"webapp"}, "version_code": {"21.6.0"},
		"version_name": {"1.1.31"}, "device_id": {deviceID}, "channel": {"channel_pc_web"},
		"vcd_count": {"0"}, "hotsoon_has_more": {"0"}, "only_total": {"0"}, "count": {"100"},
		"order_by": {"1"}, "need_all_friend": {"1"}, "recommend_type": {"22"},
	}
	var friends []Friend
	cursor := 0
	for page := 0; page < 50; page++ {
		query.Set("cursor", strconv.Itoa(cursor))
		req, err := http.NewRequest("GET", "https://imdesktop.douyin.com/aweme/v1/web/familiar/list/?"+query.Encode(), nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("User-Agent", ua)
		req.Header.Set("Cookie", cookie)
		req.Header.Set("Referer", "https://imdesktop.douyin.com/")
		resp, err := webHTTP.Do(req)
		if err != nil {
			return nil, err
		}
		var data struct {
			Status *int     `json:"status_code"`
			Users  []Friend `json:"user_list"`
			More   bool     `json:"has_more"`
			Cursor int      `json:"cursor"`
		}
		err = json.NewDecoder(resp.Body).Decode(&data)
		resp.Body.Close()
		if resp.StatusCode != 200 || err != nil || data.Status == nil {
			return nil, fmt.Errorf("好友列表响应异常（HTTP %d）", resp.StatusCode)
		}
		if *data.Status != 0 {
			return nil, fmt.Errorf("好友列表状态码 %d", *data.Status)
		}
		friends = append(friends, data.Users...)
		if !data.More {
			return friends, nil
		}
		if data.Cursor <= cursor {
			return nil, fmt.Errorf("好友列表分页未推进")
		}
		cursor = data.Cursor
	}
	return nil, fmt.Errorf("好友列表超过分页上限")
}
