import { bridgeError } from "./bridge.js"
// Different accounts can run in parallel. A single account owns one worker at a time.
export function queue(limit, installing = () => false) {
  const active = new Map(),
    waiting = []
  let stopped = false
  function pump() {
    while (!stopped && active.size < limit()) {
      const i = waiting.findIndex(j => !active.has(j.key))
      if (i < 0) break
      const [job] = waiting.splice(i, 1)
      active.set(job.key, job)
      job.done = Promise.resolve()
        .then(() => {
          job.signal.throwIfAborted()
          return job.fn(job.signal)
        })
        .then(job.resolve, job.reject)
        .finally(() => {
          active.delete(job.key)
          pump()
        })
    }
  }
  function push(key, userId, fn, kind) {
    return new Promise((resolve, reject) => {
      if (installing()) return reject(bridgeError("closed"))
      if (stopped) return reject(bridgeError("cancelled"))
      const ctrl = new AbortController()
      waiting.push({ key, userId, kind, fn, ctrl, signal: ctrl.signal, resolve, reject })
      pump()
    })
  }
  function cancel(match) {
    for (let i = waiting.length - 1; i >= 0; i--) {
      if (match(waiting[i])) waiting.splice(i, 1)[0].reject(bridgeError("cancelled"))
    }
    for (const job of active.values()) if (match(job)) job.ctrl.abort(bridgeError("cancelled"))
  }
  return {
    push,
    cancel,
    counts: () => ({ active: active.size, waiting: waiting.length, limit: limit() }),
    async close() {
      stopped = true
      cancel(() => true)
      await Promise.allSettled([...active.values()].map(j => j.done))
    },
  }
}
