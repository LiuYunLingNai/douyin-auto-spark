// SPDX-License-Identifier: GPL-3.0-only
package engine

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/md5"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"strings"
)

// Match the IM image container used by fox-glaze/jumpbyte-plugin: nonce,
// ciphertext, then GCM tag. The original image digest is wire metadata.
func sealChatImage(plain []byte) (blob []byte, keyHex, digest string, err error) {
	key := make([]byte, 32)
	rand.Read(key)
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, "", "", err
	}
	gcm, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return nil, "", "", err
	}
	sum := md5.Sum(plain)
	return gcm.Seal(nil, nil, plain, nil), hex.EncodeToString(key), hex.EncodeToString(sum[:]), nil
}

func imageCommitURI(body []byte, diag *UploadError) (string, error) {
	var response struct {
		Result struct {
			Results []struct{ Uri string }
		}
	}
	if err := json.Unmarshal(body, &response); err != nil {
		diag.Kind = "invalid"
		return "", diag
	}
	if len(response.Result.Results) == 0 {
		diag.Kind = "no_results"
		return "", diag
	}
	uri := strings.TrimSpace(response.Result.Results[0].Uri)
	if uri == "" {
		diag.Kind = "no_uri"
		return "", diag
	}
	return uri, nil
}
