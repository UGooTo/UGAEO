import { useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import {
  listOperationDrafts,
  readOperationDraft,
  writeOperationDraft,
  type OperationDraftEntry,
} from '../../lib/operation-drafts'

function flushEventTargets(): { add: (fn: () => void) => () => void } {
  return {
    add(fn) {
      const onVisibility = () => {
        if (document.visibilityState === 'hidden') fn()
      }
      window.addEventListener('pagehide', fn)
      document.addEventListener('visibilitychange', onVisibility)
      return () => {
        window.removeEventListener('pagehide', fn)
        document.removeEventListener('visibilitychange', onVisibility)
      }
    },
  }
}

export interface PersistentStateOptions<T> {
  /** 显示在「操作暂存」列表里的名字 */
  label?: string
  /** 写入防抖，默认 200ms；切页 / 刷新会立即落盘 */
  debounceMs?: number
  /** 读取后与当前值合并（例如保留 URL 带来的字段） */
  mergeLoaded?: (stored: T) => T
}

/**
 * 持久化 state：刷新 / 切页 / 关闭标签页后回来自动恢复。
 *
 * 注意：在读取完成前不会写回，避免把初始值盖到已保存的暂存上。
 */
export function usePersistentState<T>(
  key: string | null,
  initial: T | (() => T),
  options: PersistentStateOptions<T> = {}
): [T, Dispatch<SetStateAction<T>>, boolean] {
  const { label, debounceMs = 200, mergeLoaded } = options
  const resolveInitial = () => (typeof initial === 'function' ? (initial as () => T)() : initial)
  const [state, setState] = useState<T>(resolveInitial)
  const [hydrated, setHydrated] = useState(false)
  const stateRef = useRef(state)
  stateRef.current = state
  const initialRef = useRef(initial)
  initialRef.current = initial
  const mergeRef = useRef(mergeLoaded)
  mergeRef.current = mergeLoaded
  const hydratedRef = useRef(false)
  const dirtyRef = useRef(false)

  useEffect(() => {
    let alive = true
    hydratedRef.current = false
    dirtyRef.current = false
    setHydrated(false)
    if (!key) {
      hydratedRef.current = true
      setHydrated(true)
      return
    }
    readOperationDraft<T>(key)
      .then(stored => {
        if (!alive) return
        if (stored !== null && stored !== undefined) {
          const next = mergeRef.current ? mergeRef.current(stored) : stored
          stateRef.current = next
          setState(next)
        } else {
          const fn = initialRef.current
          const fallback = typeof fn === 'function' ? (fn as () => T)() : fn
          stateRef.current = fallback
          setState(fallback)
        }
        hydratedRef.current = true
        setHydrated(true)
      })
      .catch(() => {
        if (!alive) return
        hydratedRef.current = true
        setHydrated(true)
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  useEffect(() => {
    if (!key || !hydratedRef.current) return
    dirtyRef.current = true
    const timer = setTimeout(() => {
      if (!key) return
      dirtyRef.current = false
      void writeOperationDraft(key, stateRef.current, label)
    }, debounceMs)
    return () => clearTimeout(timer)
  }, [key, state, label, debounceMs])

  useEffect(() => {
    if (!key) return
    const flush = () => {
      if (!hydratedRef.current || !dirtyRef.current) return
      dirtyRef.current = false
      void writeOperationDraft(key, stateRef.current, label)
    }
    const remove = flushEventTargets().add(flush)
    return () => {
      remove()
      flush()
    }
  }, [key, label])

  return [state, setState, hydrated]
}

export interface DraftSnapshotOptions<T extends object> {
  label?: string
  onRestore: (stored: Partial<T>) => void
  debounceMs?: number
}

/**
 * 把一个页面里的多个 state 合成一份暂存。
 *
 * 用于字段很多、逐个改造成 usePersistentState 成本太高的表单：只要把要保留的
 * 字段拼成快照对象传进来，加载时通过 onRestore 写回各自的 setState 即可。
 */
export function useDraftSnapshot<T extends object>(
  key: string | null,
  snapshot: T,
  options: DraftSnapshotOptions<T>
): { hydrated: boolean; snapshotRef: MutableRefObject<T> } {
  const { label, onRestore, debounceMs = 250 } = options
  const serialized = JSON.stringify(snapshot)
  const serializedRef = useRef(serialized)
  serializedRef.current = serialized
  const snapshotRef = useRef(snapshot)
  snapshotRef.current = snapshot
  const onRestoreRef = useRef(onRestore)
  onRestoreRef.current = onRestore
  const [hydrated, setHydrated] = useState(false)
  const hydratedRef = useRef(false)
  const dirtyRef = useRef(false)

  useEffect(() => {
    let alive = true
    hydratedRef.current = false
    dirtyRef.current = false
    setHydrated(false)
    if (!key) {
      hydratedRef.current = true
      setHydrated(true)
      return
    }
    readOperationDraft<Record<string, unknown>>(key)
      .then(stored => {
        if (!alive) return
        if (stored && typeof stored === 'object') {
          onRestoreRef.current(stored as Partial<T>)
        }
        hydratedRef.current = true
        setHydrated(true)
      })
      .catch(() => {
        if (!alive) return
        hydratedRef.current = true
        setHydrated(true)
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  useEffect(() => {
    if (!key || !hydratedRef.current) return
    dirtyRef.current = true
    const timer = setTimeout(() => {
      if (!key) return
      dirtyRef.current = false
      try {
        void writeOperationDraft(key, JSON.parse(serializedRef.current), label)
      } catch {
        // 忽略序列化异常
      }
    }, debounceMs)
    return () => clearTimeout(timer)
  }, [key, serialized, label, debounceMs])

  useEffect(() => {
    if (!key) return
    const flush = () => {
      if (!hydratedRef.current || !dirtyRef.current) return
      dirtyRef.current = false
      try {
        void writeOperationDraft(key, JSON.parse(serializedRef.current), label)
      } catch {
        // 忽略
      }
    }
    const remove = flushEventTargets().add(flush)
    return () => {
      remove()
      flush()
    }
  }, [key, label])

  return { hydrated, snapshotRef }
}

/** 手动把某个暂存立即写盘（用于 AI 结果在页面已切走时也能保住） */
export function persistDraftNow<T>(key: string, value: T, label?: string): void {
  void writeOperationDraft(key, value, label)
}

/** 读取操作暂存索引（设置页展示 / 清理用） */
export async function loadDraftEntries(): Promise<OperationDraftEntry[]> {
  return listOperationDrafts()
}
