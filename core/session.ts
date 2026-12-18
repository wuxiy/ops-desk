import { checkCommand, isTarget, statusCommand, validContext } from './commands.ts'
import type { CopyResult, Preview, Target } from './commands.ts'

type Pending = Preview & { target?: Target; expires: number }
type CopyHost = {
  confirm: (text: string, target?: Target) => Promise<boolean>
  write: (text: string) => Promise<void>
}

// One session per top-level document. Values from the renderer are never clipboard payloads.
export class TriageSession {
  private active?: { id: string; context: string }
  private pending?: Pending
  private confirming = false
  private readonly nextId: () => string
  private readonly now: () => number

  constructor(nextId: () => string, now = Date.now) {
    this.nextId = nextId
    this.now = now
  }

  reset() {
    this.active = undefined
    this.invalidate()
  }

  invalidate() {
    this.pending = undefined
  }

  begin() {
    this.reset()
    return this.issue(checkCommand)
  }

  confirmTarget(expected: unknown, observed: unknown) {
    this.reset()
    if (!validContext(expected) || observed !== expected) return null
    this.active = { id: this.nextId(), context: expected }
    return this.active.id
  }

  preview(session: unknown, target: unknown) {
    this.invalidate()
    if (!this.active || session !== this.active.id || !isTarget(target) ||
      target.context !== this.active.context) return null
    return this.issue(statusCommand(target), { ...target })
  }

  private issue(text: string, target?: Target): Preview {
    const id = this.nextId()
    this.pending = { id, text, target, expires: this.now() + 120_000 }
    return { id, text }
  }

  private current(entry: Pending) {
    if (entry !== this.pending || this.now() >= entry.expires) return false
    if (!entry.target) return !this.active && entry.text === checkCommand
    return entry.target.context === this.active?.context && statusCommand(entry.target) === entry.text
  }

  async copy(id: unknown, host: CopyHost): Promise<CopyResult> {
    const entry = this.pending
    if (!entry || entry.id !== id || this.confirming || !this.current(entry)) return 'stale'
    this.confirming = true
    try {
      if (!await host.confirm(entry.text, entry.target)) return 'cancelled'
      // A target edit, navigation or expiry while the native prompt was open cancels the write.
      if (!this.current(entry)) return 'stale'
      this.invalidate()
      await host.write(entry.text)
      return 'copied'
    } catch {
      return 'error'
    } finally {
      if (this.pending === entry) this.invalidate()
      this.confirming = false
    }
  }
}
