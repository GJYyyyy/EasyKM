// 自定义脚本记录列表的纯数据工具。

export const sourceLabel = (source) => source === 'installed' ? '安装版' : '免安装版'

export function recordKey(record) {
  return record ? `${record.source}:${record.id}` : ''
}

export function recalculateNameConflicts(records) {
  const counts = new Map()
  for (const record of records) {
    const key = record.name.trim().toLowerCase()
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  for (const record of records) {
    record.nameConflict = (counts.get(record.name.trim().toLowerCase()) || 0) > 1
  }
}

export function sortRecords(records) {
  records.sort((a, b) => {
    if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt
    return b.createdAt - a.createdAt
  })
  recalculateNameConflicts(records)
}

export function upsertRecord(records, record) {
  const key = recordKey(record)
  const index = records.findIndex((item) => recordKey(item) === key)
  if (index < 0) records.push({ ...record })
  else records.splice(index, 1, { ...records[index], ...record })
  sortRecords(records)
}
