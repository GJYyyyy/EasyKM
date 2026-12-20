// 自定义脚本记录列表的纯数据工具。
// 所有脚本统一存放在 userData/scripts 下，以脚本 id 作为唯一标识，不再区分来源。

export function recordKey(record) {
  return record ? record.id : ''
}

export function sortRecords(records) {
  records.sort((a, b) => {
    if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt
    return b.createdAt - a.createdAt
  })
}

export function upsertRecord(records, record) {
  const key = recordKey(record)
  const index = records.findIndex((item) => recordKey(item) === key)
  if (index < 0) records.push({ ...record })
  else records.splice(index, 1, { ...records[index], ...record })
  sortRecords(records)
}
