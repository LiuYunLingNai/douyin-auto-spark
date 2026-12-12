import { readFileSync } from 'node:fs'

const items = JSON.parse(readFileSync(new URL('../assets/emojis.json', import.meta.url), 'utf8'))
const names = new Map(items.map(item => [item.value, item.name]))

export function getTemplateEmojiCatalog() {
  return items
}

export function emojiName(value) {
  const name = names.get(value)
  if (!name) throw new Error('未找到小表情“' + value + '”，请从表情列表重新选择')
  return name
}
