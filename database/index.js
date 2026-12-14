import { DatabaseSync } from "node:sqlite"
import fs from "node:fs"
import path from "node:path"
import { randomBytes, createCipheriv, createDecipheriv } from "node:crypto"
import { makeFeedbackCode } from "../core/common.js"
export function database(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = path.join(dir, "spark.sqlite"),
    keyFile = path.join(dir, "secret.key")
  if (!fs.existsSync(file) && !fs.existsSync(keyFile))
    fs.writeFileSync(keyFile, randomBytes(32), { flag: "wx", mode: 0o600 })
  const key = fs.readFileSync(keyFile)
  if (key.length !== 32) throw Error("密钥文件无效")
  const db = new DatabaseSync(file)
  db.exec(
    `PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA secure_delete=ON;`,
  )
  const statements = new Map()
  function sql(q) {
    if (!statements.has(q)) statements.set(q, db.prepare(q))
    return statements.get(q)
  }
  const one = (q, ...args) => sql(q).get(...args),
    all = (q, ...args) => sql(q).all(...args),
    run = (q, ...args) => sql(q).run(...args)
  function tx(fn) {
    db.exec("BEGIN IMMEDIATE")
    try {
      const value = fn()
      db.exec("COMMIT")
      return value
    } catch (e) {
      db.exec("ROLLBACK")
      throw e
    }
  }
  if (one("PRAGMA user_version").user_version > 4) throw Error("请使用新版续火插件")
  tx(() => {
    db.exec(`
 CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,adapter TEXT,bot TEXT,qq TEXT,nickname TEXT,disabled INTEGER DEFAULT 0,created INTEGER,lastSeen INTEGER, UNIQUE(adapter,bot,qq));
 CREATE TABLE IF NOT EXISTS activity(userId TEXT REFERENCES users ON DELETE CASCADE,day TEXT,PRIMARY KEY(userId,day));
 CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY,userId TEXT REFERENCES users ON DELETE CASCADE,uid TEXT UNIQUE,name TEXT,nickname TEXT,secret TEXT,login TEXT,enabled INTEGER DEFAULT 1,paused INTEGER DEFAULT 0,time TEXT,template TEXT DEFAULT '',created INTEGER,scheduled TEXT DEFAULT '',error TEXT DEFAULT '',UNIQUE(userId,name));
 CREATE TABLE IF NOT EXISTS chats(accountId TEXT REFERENCES accounts ON DELETE CASCADE,convId TEXT,shortId TEXT,kind TEXT,name TEXT,avatar TEXT,lastMessage INTEGER,selected INTEGER DEFAULT 0,remark TEXT DEFAULT '',template TEXT DEFAULT '',PRIMARY KEY(accountId,convId));
 CREATE TABLE IF NOT EXISTS templates(id TEXT PRIMARY KEY,userId TEXT REFERENCES users ON DELETE CASCADE,name TEXT,template TEXT);
 CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY,userId TEXT REFERENCES users ON DELETE CASCADE,source TEXT,day TEXT,status TEXT,created INTEGER,finished INTEGER);
 CREATE TABLE IF NOT EXISTS results(taskId TEXT REFERENCES tasks ON DELETE CASCADE,accountId TEXT REFERENCES accounts ON DELETE CASCADE,convId TEXT,kind TEXT,day TEXT,status TEXT,reason TEXT DEFAULT '',updated INTEGER,PRIMARY KEY(taskId,accountId,convId));
 CREATE TABLE IF NOT EXISTS task_meta(taskId TEXT PRIMARY KEY REFERENCES tasks ON DELETE CASCADE,feedbackCode TEXT UNIQUE NOT NULL);
 CREATE TABLE IF NOT EXISTS result_diag(taskId TEXT NOT NULL,accountId TEXT NOT NULL,convId TEXT NOT NULL,httpStatus INTEGER DEFAULT NULL,bizCode TEXT DEFAULT '',checkCode TEXT DEFAULT '',detail TEXT DEFAULT '',PRIMARY KEY(taskId,accountId,convId),FOREIGN KEY(taskId,accountId,convId) REFERENCES results(taskId,accountId,convId) ON DELETE CASCADE);
 CREATE INDEX IF NOT EXISTS daily ON results(accountId,day,convId,status);
 CREATE UNIQUE INDEX IF NOT EXISTS once_per_day ON results(accountId,convId,day) WHERE status IN ('sending','success','unknown');
 CREATE INDEX IF NOT EXISTS task_owner ON tasks(userId,created);
 CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,created INTEGER,actor TEXT,action TEXT,userId TEXT,accountId TEXT,ok INTEGER);`)
    // Backfill feedback codes for any existing v1 tasks without task_meta.
    for (const row of all(
      `SELECT t.id,t.day FROM tasks t LEFT JOIN task_meta m ON m.taskId=t.id WHERE m.taskId IS NULL`,
    )) {
      for (let i = 0; i < 8; i++) {
        try {
          run(
            `INSERT INTO task_meta(taskId,feedbackCode) VALUES(?,?)`,
            row.id,
            makeFeedbackCode(row.day),
          )
          break
        } catch {}
      }
    }
    db.exec(`CREATE TABLE IF NOT EXISTS images(id TEXT PRIMARY KEY,userId TEXT NOT NULL REFERENCES users ON DELETE CASCADE,hash TEXT NOT NULL,mime TEXT NOT NULL,content BLOB NOT NULL,created INTEGER NOT NULL,UNIQUE(userId,hash));
    CREATE TABLE IF NOT EXISTS image_progress(accountId TEXT REFERENCES accounts ON DELETE CASCADE,convId TEXT,day TEXT,digest TEXT NOT NULL,nextPart INTEGER NOT NULL,PRIMARY KEY(accountId,convId,day));
    CREATE TABLE IF NOT EXISTS spark_emojis(accountId TEXT PRIMARY KEY REFERENCES accounts ON DELETE CASCADE,secret TEXT NOT NULL,expires INTEGER);
    PRAGMA user_version=4;`)
  })
  function seal(data, uid) {
    const iv = randomBytes(12),
      c = createCipheriv("aes-256-gcm", key, iv)
    c.setAAD(Buffer.from(uid))
    return Buffer.concat([iv, c.update(JSON.stringify(data)), c.final(), c.getAuthTag()]).toString(
      "base64",
    )
  }
  function open(secret, uid) {
    const b = Buffer.from(secret, "base64"),
      d = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12))
    d.setAAD(Buffer.from(uid))
    d.setAuthTag(b.subarray(-16))
    return JSON.parse(Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString())
  }
  return { file, one, all, run, tx, seal, open, close: () => db.close() }
}
