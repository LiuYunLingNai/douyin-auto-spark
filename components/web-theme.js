import { SPARK_MARK } from './render.js'

export function heroHtml({ title, badge = '' }) {
  return `<header class="hero"><div><div class="masthead">Douyin Auto Spark</div><h1>${title}</h1>${badge ? `<span>${badge}</span>` : ''}</div>${SPARK_MARK}</header>`
}

const base = `
:root{--ink:#16263f;--muted:#51647b;--line:#dbe3ed;--accent:#b43d0d;--bg:#f1f5fa;--panel:#fff;--err:#af243e;--ok:#067158;--sp-2:8px;--sp-3:12px;--sp-4:16px;color-scheme:light}
*{box-sizing:border-box;margin:0;min-width:0}
[hidden]{display:none!important}
body{background:var(--bg);color:var(--ink);font:16px/1.6 -apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;overflow-wrap:anywhere;padding:28px 16px max(32px,env(safe-area-inset-bottom))}
main,.msg-card{width:min(850px,100%);margin:auto}
.hero{display:flex;align-items:center;justify-content:space-between;position:relative;isolation:isolate;overflow:hidden;border-radius:20px;background:#14233c;color:white;padding:26px 32px;margin-bottom:20px}
.hero:before,.hero:after{content:'';position:absolute;z-index:-1;right:-60px;top:38px;width:294px;height:80px;border:1px solid #536989;border-radius:50%;transform:rotate(-22deg)}
.hero:after{transform:rotate(-36deg);border-color:#405779}
.mark{flex:none;width:102px;height:102px;margin-right:6px;transform:rotate(8deg)}
.masthead{font-size:13px;letter-spacing:1.3px;color:#ffb380;font-weight:700}
.hero h1{font-size:clamp(24px,4vw,32px);line-height:1.3;margin:6px 0}
.hero span{font-size:14px;color:#d4dff1}
button,input,textarea,select{font:inherit;color:inherit}
button,input[type=file]::file-selector-button{border-radius:10px;border:1px solid #cbd6e4;font-weight:600;font-size:14px;min-height:44px;cursor:pointer;background:white;padding:9px 15px}
button:hover:not(:disabled),input[type=file]::file-selector-button:hover{background:#e9f0f9;border-color:#94a8c0}
button[type=submit],.primary,#loadSessions,#scanLogin{background:var(--ink);border-color:var(--ink);color:#fff}
button[type=submit]{background:var(--accent);border-color:var(--accent);padding-inline:26px;font-size:16px}
button:is([type=submit],.primary,#loadSessions,#scanLogin):hover:not(:disabled){background:#92340e;border-color:#92340e}
button:disabled{opacity:.5;cursor:not-allowed}
input:not([type=file],[type=checkbox]),textarea,select{display:block;width:100%;border:1px solid #bdcadb;border-radius:10px;padding:11px 13px;font-size:16px;font-weight:400;background:#fbfcff;min-height:46px}
input[type=file]{max-width:100%;font-size:14px;font-weight:400}
input[type=file]::file-selector-button{margin-right:10px;color:var(--ink)}
input[type=checkbox]{width:20px;height:20px;accent-color:var(--accent);flex:none}
textarea{resize:vertical;line-height:1.65}
:focus-visible{outline:3px solid #ed884d;outline-offset:2px}
label{display:grid;gap:7px;font-weight:600;font-size:15px}
summary{cursor:pointer;color:#344f77;font-size:15px;font-weight:600;padding:8px 0}
details[open] summary{margin-bottom:6px}
.hint,#status,#pageInfo{font-size:14px;line-height:1.6;color:var(--muted);font-weight:400}
#status:not(:empty){padding:10px 0;color:var(--err)}#status.ok{color:var(--ok)}
a,.danger{color:var(--err)}
.actions,.tools,.pages,.scan-actions,.check{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.panel,.template-editor,.stats,.table{background:var(--panel);border:1px solid var(--line);border-radius:18px;padding:24px;box-shadow:0 4px 14px #24395b05}
@media(max-width:640px){
  body{padding:12px 10px 30px}.hero{padding:19px;margin-bottom:14px;border-radius:16px}.mark{width:68px;height:68px;margin:0}.hero:before,.hero:after{right:-125px;opacity:.55}
  .panel,.template-editor,.stats,.table{padding:16px;border-radius:14px}.masthead{letter-spacing:.6px}.hint{font-size:13px}
  .scan-actions button{flex:auto}button[type=submit]{width:100%}
}
`

export const SETUP_CSS = base + `
form,.panel,.scan,.picker{display:grid;gap:16px}
.panel h2,.template-editor>label{font-size:19px;font-weight:700;line-height:1.35;display:flex;align-items:center;gap:10px}
.panel h2:before,.template-editor>label:before{content:'';width:5px;height:19px;background:#f17e3f;border-radius:4px;flex:none}
.check{cursor:pointer;font-weight:400;min-height:40px}
.qr{display:none;width:min(264px,100%);padding:12px;background:white;border:1px solid var(--line);border-radius:14px;justify-self:center}
.sms{display:none;gap:8px;grid-template-columns:minmax(0,1fr) auto}
.manual{border-top:1px solid var(--line);padding-top:6px}.manual label+label{margin-top:14px}
.cookie{min-height:130px;font:14px/1.6 monospace}
.picker-list{max-height:340px;overflow:auto;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;scrollbar-gutter:stable}
.picker-list:empty{display:none}.picker-empty{grid-column:1/-1;color:var(--muted);font-size:14px}
.picker-item{display:flex;align-items:center;gap:9px;padding:12px 10px;border:1px solid var(--line);border-radius:10px;font-weight:500;cursor:pointer}
.picker-item:hover{background:var(--bg)}.picker-item:has(:checked){border-color:#f1a278;background:#fff4ec}
.tag,#selectedCount{font-size:13px;color:#355780;background:#eaf0fa;border-radius:6px;padding:3px 7px;flex:none}.tag.group{color:#08745d;background:#dcf3e9}
#selectedCount{margin-left:auto;color:var(--accent);background:#fff0e6}
#pickerPages{justify-content:center}.save{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:4px 0}.save button{flex:none}
#status:empty{display:none}.save button{margin-left:auto}
@media(max-width:640px){form{gap:12px}.picker-list{grid-template-columns:1fr}.save{flex-wrap:wrap}.sms button{padding-inline:10px}}
`

export const ADMIN_CSS = base + `
main{width:min(1120px,100%)}.tools input{flex:1}.stats{display:grid;grid-template-columns:repeat(3,1fr);margin-top:18px;text-align:center}
.stat-cell+.stat-cell{border-left:1px solid var(--line)}.num{font:700 34px/1.25 Arial,sans-serif;font-variant-numeric:tabular-nums}.c2{color:var(--ok)}.c3{color:var(--accent)}.lab{font-size:14px;color:var(--muted)}
#status:not(:empty){color:var(--muted);padding:14px 4px}.table{padding:8px 20px;overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:15px}
th,td{text-align:left;padding:15px 10px;max-width:240px}th{font-size:13px;color:var(--muted);white-space:nowrap}td{border-top:1px solid var(--line)}
td.name{font-weight:700}tbody tr:hover{background:#f7f9fd}.actions button{padding:6px 14px;min-height:38px}.pages{justify-content:center;margin-top:18px}
#confirmDelete{position:fixed;inset:0;margin:auto;width:min(420px,92%);height:fit-content;background:white;border-radius:18px;padding:24px;box-shadow:0 0 0 100vmax #14233c80;z-index:2}
#confirmDelete .actions{margin-top:20px;justify-content:flex-end}#deleteYes{background:var(--err);color:white}
@media(max-width:780px){.tools input{flex-basis:100%}.tools button,.actions button{flex:1}.table{background:none;padding:0;border:0}table,tbody,tr,td{display:block;width:100%;max-width:none}thead{display:none}
tbody tr{background:white;padding:16px;border-radius:14px;margin-bottom:12px}td{display:flex;align-items:center;gap:12px;border:none;padding:5px 0}td:before{width:74px;flex:none;color:var(--muted);font-size:13px}
td:nth-child(1):before{content:'用户 ID'}td:nth-child(2):before{content:'账号名'}td:nth-child(3):before{content:'抖音 UID'}td:nth-child(4):before{content:'目标数'}td:nth-child(5):before{content:'Cookie'}td:last-child{padding-top:12px}.actions{width:100%}.actions button{min-height:44px}.num{font-size:27px}.lab{font-size:13px}.pages button{padding-inline:10px}}
`

export const MESSAGE_CSS = base + `
body{display:grid;min-height:100vh;place-items:center}.msg-card{max-width:530px;background:white;border-radius:20px;padding-bottom:24px}.msg-card p,.msg-card .chip{display:block;margin:16px 24px 0}.msg-card .chip{color:var(--accent);font-weight:600}.msg-card h1{font-size:24px}
`
