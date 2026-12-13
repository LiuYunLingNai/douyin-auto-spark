import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const revision = 'b2524422524343b18e8af047ac36887b448c3daf'
const root = fileURLToPath(new URL('../', import.meta.url))
const output = join(root, 'artifacts', process.platform === 'win32' ? 'jumpbyte.exe' : 'jumpbyte')
const release = process.argv.includes('--release')
const targets = ['windows-amd64', 'linux-amd64', 'linux-arm64', 'darwin-arm64', 'darwin-amd64', 'windows-arm64']
const cwd = mkdtempSync(join(tmpdir(), 'spark-jumpbyte-'))
const run = (command, ...args) => execFileSync(command, args, {
  cwd, stdio: 'inherit', env: { ...process.env, CGO_ENABLED: '0', GOWORK: 'off' },
})

function adapt(file, changes) {
  const path = join(cwd, 'internal', file)
  let source = readFileSync(path, 'utf8')
  for (const [before, after] of changes) {
    if (!source.includes(before)) throw new Error('JumpByte 版本不匹配 ' + file)
    source = source.replace(before, after)
  }
  writeFileSync(path, source)
}

try {
  run('git', 'init', '-q')
  run('git', 'fetch', '--depth=1', 'https://github.com/sisi0318/jumpbyte-bot.git', revision)
  run('git', 'checkout', '-q', '--detach', revision)
  adapt('engine/proto.go', [
    ['Type: "message", VMsg: nested', 'Type: "message", VMsg: nested, VBytes: raw'],
  ])
  adapt('engine/convlist.go', [
    ['ListConversations(count int)', 'ListConversations(count, cursor int)'],
    ['encodeFieldVarint(2, 0),', 'encodeFieldVarint(2, uint64(cursor)),'],
    ['return parseConvListResp(rb), nil', 'if firstMsg(firstMsg(decodeTop(rb), 6), 2006) == nil { return nil, fmt.Errorf("会话列表响应缺少列表字段") }\n return parseConvListResp(rb), nil'],
    ['if f.Field == num && f.Type == "string" {', 'if f.Field == num && f.Type == "message" { return string(f.VBytes) }\n if f.Field == num && f.Type == "string" {'],
    ['type Conversation struct {', 'type Conversation struct {\n Name string'],
    ['conv.Avatar =', 'conv.Name = firstStr(core, 5)\n conv.Avatar ='],
  ])
  adapt('webapi/im.go', [
    ['Nickname, Avatar string', 'Nickname, Remark, Avatar string'],
    ['AvatarThumb struct', 'Remark string \x60json:"remark_name"\x60\n AvatarThumb struct'],
    ['Nickname: d.Nickname,', 'Nickname: d.Nickname, Remark: d.Remark,'],
  ])
  adapt('login/client.go', [
    ['if err := json.Unmarshal(data, &out);', 'decoder := json.NewDecoder(bytes.NewReader(data))\n decoder.UseNumber()\n if err := decoder.Decode(&out);'],
  ])
  adapt('login/helpers.go', [
    ['import "strconv"', 'import ("strconv"; "encoding/json")'],
    ['case string:', 'case json.Number: return x.String()\n case string:'],
    ['func jint(v any) int {', 'func jint(v any) int {\n if number, ok := v.(json.Number); ok { v = number.String() }'],
  ])
  adapt('engine/client.go', [
    ['type SendResult struct {', 'type SendResult struct {\n Status int32\n CheckCode uint64\n CheckMessage string'],
  ])
  adapt('engine/httpsend.go', [
    ['if smid, ok := searchPath', 'status, _ := searchPath(top, []int{6,100,3})\n res.Status = int32(status)\n res.CheckCode, _ = searchPath(top, []int{6,100,5})\n res.CheckMessage = firstStr(firstMsg(firstMsg(top, 6), 100), 6)\n if smid, ok := searchPath'],
  ])
  adapt('engine/upload.go', [
    ['c.commitUpload(creds, sessionKey)', 'c.commitUpload(creds, sessionKey, imageBytes)'],
    ['commitUpload(cr stsCreds, sessionKey string)', 'commitUpload(cr stsCreds, sessionKey string, images ...[]byte)'],
    ['json.Marshal(map[string]string{"SessionKey": sessionKey})', 'commitBody(sessionKey, images)'],
    ['if json.Unmarshal(rb, &j) != nil || len(j.Result.Results) == 0 {', 'if err := checkCommit(resp.StatusCode, rb); err != nil { return "", "", "", err }\n if json.Unmarshal(rb, &j) != nil || len(j.Result.Results) == 0 {'],
    ['return "", "", "", fmt.Errorf("响应异常: %s", snippet(rb))', 'return "", "", "", fmt.Errorf("未返回上传结果")'],
    ['fmt.Errorf("无加密信息: %s", snippet(rb))', 'fmt.Errorf("未返回完整的图片加密信息")'],
    ['fmt.Errorf("CommitUpload 失败: %w", err)', 'fmt.Errorf("CommitUpload 失败（%w）", err)'],
  ])
  copyFileSync(join(root, 'bridge', 'commit.go'), join(cwd, 'internal', 'engine', 'spark_commit.go'))
  copyFileSync(join(root, 'bridge', 'friends.go'), join(cwd, 'internal', 'webapi', 'friends.go'))
  copyFileSync(join(root, 'bridge', 'main.go'), join(cwd, 'spark.go'))
  mkdirSync(join(root, 'artifacts'), { recursive: true })
  const hashes = {}
  const go = process.env.GO_BINARY || 'go'
  const nativeEnv = { ...process.env, GO111MODULE: 'off', GOWORK: 'off' }
  for (const target of release ? targets : ['native']) {
    let destination = output
    if (release) {
      const [os, arch] = target.split('-')
      process.env.GOOS = os
      process.env.GOARCH = arch
      destination = join(root, 'artifacts', 'release', 'jumpbyte-' + target + (os === 'windows' ? '.exe' : ''))
      mkdirSync(join(root, 'artifacts', 'release'), { recursive: true })
    }
    console.log('Building ' + target)
    run(go, 'build', '-trimpath', '-buildvcs=false', '-ldflags=-s -w', '-o', destination, 'spark.go')
    if (release) hashes[target] = createHash('sha256').update(readFileSync(destination)).digest('hex')
  }
  if (release) {
    const tag = 'bridge-' + createHash('sha256').update(JSON.stringify(hashes)).digest('hex').slice(0, 12)
    writeFileSync(join(root, 'bridge', 'release.json'), JSON.stringify({ tag, hashes }, null, 2) + '\n')
    execFileSync(go, ['run', 'bridge/package.go'], { cwd: root, env: nativeEnv, stdio: 'inherit' })
  }
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
