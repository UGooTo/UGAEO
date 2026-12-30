/**
 * 指标快照与归因点击仓库（metricSnapshots / touches 表）
 */
import type { MetricSnapshotRecord, TouchRecord } from '@ugaeo/core'
import { dbGetAll, dbPut, serialWrite } from './db'

export async function listSnapshots(): Promise<MetricSnapshotRecord[]> {
  const all = await dbGetAll<MetricSnapshotRecord>('metricSnapshots')
  return all.sort((a, b) => a.at - b.at)
}

export async function listSnapshotsByProject(projectId: string): Promise<MetricSnapshotRecord[]> {
  const all = await listSnapshots()
  return all.filter(s => s.projectId === projectId)
}

/** 保存一条快照（同 id 覆盖）；缺 id 时按 project/platform/at 生成 */
export function saveSnapshot(snapshot: MetricSnapshotRecord): Promise<void> {
  const record: MetricSnapshotRecord = {
    ...snapshot,
    id: snapshot.id || `snap-${snapshot.projectId}-${snapshot.platform}-${snapshot.at}`,
  }
  return serialWrite(() => dbPut('metricSnapshots', record))
}

export async function listTouches(): Promise<TouchRecord[]> {
  return (await dbGetAll<TouchRecord>('touches')).sort((a, b) => b.at - a.at)
}

export function saveTouch(touch: TouchRecord): Promise<void> {
  return serialWrite(() => dbPut('touches', touch))
}
