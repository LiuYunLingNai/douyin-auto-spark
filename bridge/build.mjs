import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { createHash } from "node:crypto"
const root = fileURLToPath(new URL("../", import.meta.url))
const revision = "b2524422524343b18e8af047ac36887b448c3daf"
const src = path.resolve(process.env.JUMPBYTE_SOURCE || path.join(root, "../../jumpbyte-bot"))
const localGo = path.join(src, "go/bin/go.exe")
const go =
  process.env.GO_BINARY || (process.platform === "win32" && fs.existsSync(localGo) ? localGo : "go")
const git = (...args) =>
  execFileSync("git", ["-c", `safe.directory=${src.replaceAll("\\", "/")}`, "-C", src, ...args])
const work = path.join(root, ".build", revision)
const out = path.join(root, "artifacts")
fs.mkdirSync(out, { recursive: true })
// Copy the pinned sources into the build directory.
for (const file of git("ls-tree", "--name-only", "-r", revision, "internal", "go.mod", "go.sum")
  .toString()
  .trim()
  .split("\n")) {
  if (!/^(go\.(mod|sum)|internal\/.+\.go)$/.test(file) || file.endsWith("_test.go")) continue
  const dest = path.join(work, file)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.writeFileSync(dest, git("show", `${revision}:${file}`))
}
function adapt(file, changes) {
  const dest = path.join(work, "internal", file)
  let text = fs.readFileSync(dest, "utf8")
  for (const [before, after] of changes) {
    if (!text.includes(before)) throw Error(`JumpByte 源码不匹配 ${file}`)
    text = text.replace(before, after)
  }
  fs.writeFileSync(dest, text)
}
// Preserve ID precision and receipt fields.
adapt("login/client.go", [
  [
    "if err := json.Unmarshal(data, &out);",
    "d:=json.NewDecoder(bytes.NewReader(data)); d.UseNumber(); if err := d.Decode(&out);",
  ],
])
adapt("login/helpers.go", [
  ['import "strconv"', 'import ("strconv";"encoding/json")'],
  ["switch x := v.(type) {", "switch x := v.(type) { case json.Number: return x.String()"],
  ["func jint(v any) int {", "func jint(v any) int { if n,ok:=v.(json.Number);ok {v=n.String()}"],
])
adapt("engine/proto.go", [
  ['Type: "message", VMsg: nested', 'Type: "message", VMsg: nested, VBytes: raw'],
])
adapt("engine/convlist.go", [
  ["type Conversation struct {", "type Conversation struct {\n Name string"],
  ["conv.Avatar =", "conv.Name = firstStr(core,5)\n conv.Avatar ="],
  ["ListConversations(count int)", "ListConversations(count,cursor int)"],
  ["encodeFieldVarint(2, 0),", "encodeFieldVarint(2, uint64(cursor)),"],
  [
    'if f.Field == num && f.Type == "string" {',
    'if f.Field == num && f.Type == "message" {return string(f.VBytes)}\n if f.Field == num && f.Type == "string" {',
  ],
])
adapt("engine/client.go", [
  [
    "type SendResult struct {",
    "type SendResult struct {\n HTTPStatus int\n EnvelopeStatus, Status, Check uint64\n Review string",
  ],
])
adapt("engine/imactions.go", [
  [
    "type imapiEmojiContent struct {",
    `type imapiEmojiContent struct {
  EmojiSource string \`json:"emoji_source,omitempty"\`
  EmojiType string \`json:"emoji_type,omitempty"\`
  StickerType int \`json:"sticker_type,omitempty"\`
  Version int \`json:"version,omitempty"\``,
  ],
  [
    "return c.dispatchSend(convID, shortID, jsonNoEscape(content), msgTypeEmoji)",
    `if e.DisplayName == "续火花" {
  content.EmojiSource, content.EmojiType, content.StickerType, content.Version = "system_provided", "lite_emoji", 12, 2
 }
 return c.dispatchSend(convID, shortID, jsonNoEscape(content), msgTypeEmoji)`,
  ],
])
// Keep status codes and omit raw response bodies.
for (const file of ["upload_diag.go", "image_seal.go"]) {
  fs.copyFileSync(path.join(root, "bridge/engine", file), path.join(work, "internal/engine", file))
}
function uploadStep(stage, prefix, client = "imHTTP", err = "e") {
  return [
    `resp, ${err} := ${client}.Do(req)
\tif ${err} != nil {
\t\treturn ${prefix}${err}
\t}
\tdefer resp.Body.Close()
\trb, _ := io.ReadAll(resp.Body)`,
    `rb, diag := uploadResponse(${client}, req, "${stage}")
\tif rb == nil {
\t\treturn ${prefix}diag
\t}`,
  ]
}
const [commitBefore, commitAfter] = uploadStep("commit", '"", "", "", ')
adapt("engine/upload.go", [
  uploadStep("config", "cr, ", "imHTTP", "err"),
  uploadStep("apply", '"", "", "", "", '),
  uploadStep("put", "", "uploadHTTP", "err"),
  [
    commitBefore,
    `${commitAfter}
\tif imageUpload {
\t\turi, err := imageCommitURI(rb, diag)
\t\treturn uri, "", "", err
\t}`,
  ],
  [
    'crc := fmt.Sprintf("%08x", crc32.ChecksumIEEE(imageBytes))',
    `blob, key, md5s, err := sealChatImage(imageBytes)
\tif err != nil {
\t\treturn out, &UploadError{Stage: "prepare", Kind: "encryption"}
\t}
\tcrc := fmt.Sprintf("%08x", crc32.ChecksumIEEE(blob))`,
  ],
  ['creds.SpaceName, "image", size)', 'creds.SpaceName, "image", len(blob))'],
  ["c.tosPut(host, storeURI, auth, crc, imageBytes)", "c.tosPut(host, storeURI, auth, crc, blob)"],
  [
    "oid, skey, md5s, err := c.commitUpload(creds, sessionKey)",
    "oid, _, _, err := c.commitUpload(creds, sessionKey, true)",
  ],
  ["Skey: skey, Md5: md5s", "Skey: key, Md5: md5s"],
  ["commitUpload(cr stsCreds, sessionKey string)", "commitUpload(cr stsCreds, sessionKey string, imageUpload bool)"],
  // Reject incomplete upload addresses.
  [
    "return ua.StoreInfos[0].StoreUri, ua.StoreInfos[0].Auth, ua.UploadHosts[0], ua.SessionKey, nil",
    `if ua.StoreInfos[0].StoreUri != "" && ua.StoreInfos[0].Auth != "" && ua.UploadHosts[0] != "" && ua.SessionKey != "" {
\t\t\treturn ua.StoreInfos[0].StoreUri, ua.StoreInfos[0].Auth, ua.UploadHosts[0], ua.SessionKey, nil
\t\t}`,
  ],
  [
    "return n.StoreInfos[0].StoreUri, n.StoreInfos[0].Auth, n.UploadHost, n.SessionKey, nil",
    `if n.StoreInfos[0].StoreUri != "" && n.StoreInfos[0].Auth != "" && n.UploadHost != "" && n.SessionKey != "" {
\t\t\treturn n.StoreInfos[0].StoreUri, n.StoreInfos[0].Auth, n.UploadHost, n.SessionKey, nil
\t\t}`,
  ],
  [
    'req, _ := http.NewRequest("POST", url, bytes.NewReader(data))',
    `req, err := http.NewRequest("POST", url, bytes.NewReader(data))
\tif err != nil {
\t\treturn &UploadError{Stage: "apply", Kind: "invalid"}
\t}`,
  ],
  // TOS may return a numeric string.
  ['Code    int    `json:"code"`', 'Code    json.Number `json:"code"`'],
  ["j.Code != 2000", 'j.Code.String() != "2000"'],
  ...[
    "解析失败",
    "无 STS 凭证（cookie 失效?）",
    "响应异常",
    "无上传地址",
    "响应异常",
    "无加密信息",
  ].map(label => [`fmt.Errorf("${label}: %s", snippet(rb))`, "diag"]),
  ['fmt.Errorf("TOS 返回 %s", snippet(rb))', "diag"],
])
adapt("engine/video.go", [
  ["c.commitUpload(cr, sessionKey)", "c.commitUpload(cr, sessionKey, false)"],
])
adapt("engine/httpsend.go", [
  [
    'if resp.StatusCode != 200 {\n\t\treturn rb, fmt.Errorf("HTTP %d: %s", resp.StatusCode, snippet(rb))\n\t}\n\treturn rb, nil',
    'if resp.StatusCode != 200 {\n\t\treturn rb, fmt.Errorf("HTTP %d: %s", resp.StatusCode, snippet(rb))\n\t}\n\treturn rb, nil',
  ],
  [
    'rb, err := c.postIMAPIRaw(imapiSendURL, body)\n\tif err != nil {\n\t\treturn res, err\n\t}\n\ttop := decodeTop(rb)\n\tif status, _ := searchPath(top, []int{3}); status != 0 {\n\t\treturn res, fmt.Errorf("发送失败 status=%d: %s", status, snippet(rb))\n\t}',
    `rb, err := c.postIMAPIRaw(imapiSendURL, body)
\tif err != nil {
\t\tif code := 0; strings.HasPrefix(err.Error(), "HTTP ") {
\t\t\tfmt.Sscanf(err.Error(), "HTTP %d", &code)
\t\t\tres.HTTPStatus = code
\t\t}
\t\treturn res, err
\t}
\tres.HTTPStatus = 200
\ttop := decodeTop(rb)
\tif status, _ := searchPath(top, []int{3}); status != 0 {
\t\tres.EnvelopeStatus = status
\t\treturn res, fmt.Errorf("发送失败 status=%d", status)
\t}`,
  ],
  [
    "if smid, ok := searchPath",
    `res.Status,_=searchPath(top,[]int{6,100,3})
 res.Check,_=searchPath(top,[]int{6,100,5})
 res.Review=firstStr(firstMsg(firstMsg(top,6),100),6)
 if smid, ok := searchPath`,
  ],
])
for (const file of ["main.go", "main_test.go"])
  fs.copyFileSync(path.join(root, "bridge", file), path.join(work, file))
const run = (args, env = {}) =>
  execFileSync(go, args, {
    cwd: work,
    stdio: "inherit",
    env: { ...process.env, GOWORK: "off", CGO_ENABLED: "0", ...env },
  })
run(["test", "-mod=readonly", "."])
const all = process.argv.includes("--all")
const targets = all
  ? ["windows", "linux", "darwin"].flatMap(os => ["amd64", "arm64"].map(cpu => [os, cpu]))
  : [
      [
        process.platform === "win32" ? "windows" : process.platform,
        process.arch === "x64" ? "amd64" : process.arch,
      ],
    ]
const hashes = {}
for (const [GOOS, GOARCH] of targets) {
  const name = "jumpbyte" + (all ? `-${GOOS}-${GOARCH}` : "") + (GOOS === "windows" ? ".exe" : "")
  const binary = path.join(out, name)
  run(
    ["build", "-buildvcs=false", "-mod=readonly", "-trimpath", "-ldflags=-s -w", "-o", binary, "."],
    { GOOS, GOARCH },
  )
  hashes[name] = createHash("sha256").update(fs.readFileSync(binary)).digest("hex")
  console.log(name, hashes[name])
}
fs.writeFileSync(
  path.join(out, all ? "release.json" : "native.json"),
  JSON.stringify({ revision, hashes }, null, 2),
)
if (all)
  fs.writeFileSync(
    path.join(root, "bridge/release.json"),
    JSON.stringify(
      {
        tag: "jumpbyte-images-" + hashes["jumpbyte-windows-amd64.exe"].slice(0, 12),
        revision,
        hashes,
      },
      null,
      2,
    ) + "\n",
  )
