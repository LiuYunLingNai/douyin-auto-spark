import { worker } from "./bridge.js"
import { queue } from "./queue.js"
import { accounts } from "./account.js"
import { images } from "./images.js"
import { runner } from "./runner.js"
import { database } from "../database/index.js"
import { load } from "../components/config.js"
import { root, check } from "./common.js"
import path from "node:path"
export function createService({
  dir = path.resolve(root, "../../data/douyin-auto-spark"),
  cfg = load(),
  now = Date.now,
  makeWorker = worker,
} = {}) {
  const s = { db: database(dir), cfg, now, worker: makeWorker }
  s.queue = queue(
    () => s.cfg.runner.concurrency,
    () => s.installing,
  )
  s.images = images(s)
  s.account = accounts(s)
  s.runner = runner(s)
  s.close = async () => {
    await s.queue.close()
    await s.runner.drain()
    s.db.close()
  }
  return s
}
let current
export function active() {
  check(current, "续火插件未加载", 503)
  return current
}
export function attach(service) {
  current = service
}
