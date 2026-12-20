import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { verifyContentPackage } from './content-update.ts'
import type { ContentUpdateOptions } from './content-update.ts'
import type { Handbook } from '../content/model.ts'

export type ContentSnapshot = {
  handbook: Handbook
  revision: number
  packageId?: string
  digest?: string
  source: 'builtin' | 'updated' | 'rollback'
  canRollback: boolean
}

export type ContentStoreResult =
  | { ok: true; snapshot: ContentSnapshot }
  | { ok: false; code: string; message: string }

type StoredPackage = { bytes: Uint8Array; snapshot: ContentSnapshot }

export class ContentStore {
  private snapshot?: ContentSnapshot
  private readonly activePath: string
  private readonly previousPath: string
  private readonly rootDir: string
  private readonly builtIn: Handbook
  private readonly options: Omit<ContentUpdateOptions, 'currentRevision' | 'builtIn'>

  constructor(
    rootDir: string,
    builtIn: Handbook,
    options: Omit<ContentUpdateOptions, 'currentRevision' | 'builtIn'>,
  ) {
    this.rootDir = rootDir
    this.builtIn = builtIn
    this.options = options
    this.activePath = join(rootDir, 'active.json')
    this.previousPath = join(rootDir, 'previous.json')
  }

  async load(): Promise<ContentSnapshot> {
    const active = await this.readVerified(this.activePath)
    if (active) {
      const canRollback = Boolean(await this.readVerified(this.previousPath))
      this.snapshot = { ...active.snapshot, canRollback }
      return this.snapshot
    }
    const previous = await this.readVerified(this.previousPath)
    if (previous) {
      this.snapshot = { ...previous.snapshot, source: 'rollback', canRollback: false }
      return this.snapshot
    }
    this.snapshot = { handbook: this.builtIn, revision: 0, source: 'builtin', canRollback: false }
    return this.snapshot
  }

  async current(): Promise<ContentSnapshot> {
    return this.snapshot ?? this.load()
  }

  async importPackage(bytes: Uint8Array): Promise<ContentStoreResult> {
    const current = await this.current()
    const result = verifyContentPackage(bytes, {
      ...this.options,
      currentRevision: current.revision,
      builtIn: this.builtIn,
    })
    if (!result.ok) return result
    const stored = new TextEncoder().encode(JSON.stringify(result.package))
    await this.activate(stored)
    const snapshot: ContentSnapshot = {
      handbook: result.handbook,
      revision: result.package.revision,
      packageId: result.package.packageId,
      digest: result.digest,
      source: 'updated',
      canRollback: current.source !== 'builtin',
    }
    this.snapshot = snapshot
    return { ok: true, snapshot }
  }

  async rollback(): Promise<ContentStoreResult> {
    const previous = await this.readVerified(this.previousPath)
    if (!previous) return { ok: false, code: 'no-rollback', message: '没有可回退的可信内容版本' }
    const active = await this.readVerified(this.activePath)
    if (active) {
      await this.replaceWithBackup(active.bytes, previous.bytes)
    } else {
      await this.writeAtomic(this.activePath, previous.bytes)
      await unlink(this.previousPath).catch(() => undefined)
    }
    const snapshot: ContentSnapshot = {
      ...previous.snapshot,
      source: 'rollback',
      canRollback: Boolean(active),
    }
    this.snapshot = snapshot
    return { ok: true, snapshot }
  }

  private async readVerified(path: string): Promise<StoredPackage | null> {
    const bytes = await this.readBytes(path)
    if (!bytes) return null
    const result = verifyContentPackage(bytes, {
      ...this.options,
      currentRevision: 0,
      builtIn: this.builtIn,
    })
    if (!result.ok) return null
    return {
      bytes,
      snapshot: {
        handbook: result.handbook,
        revision: result.package.revision,
        packageId: result.package.packageId,
        digest: result.digest,
        source: 'updated',
        canRollback: false,
      },
    }
  }

  private async readBytes(path: string): Promise<Uint8Array | null> {
    try {
      return await readFile(path)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      return null
    }
  }

  private async activate(bytes: Uint8Array) {
    await mkdir(this.rootDir, { recursive: true })
    const active = await this.readVerified(this.activePath)
    if (active) {
      await this.replaceWithBackup(active.bytes, bytes)
    } else {
      await this.writeAtomic(this.activePath, bytes)
    }
  }

  private async replaceWithBackup(active: Uint8Array, next: Uint8Array) {
    await mkdir(this.rootDir, { recursive: true })
    const stagedPath = join(this.rootDir, `.staged-${randomUUID()}.json`)
    await writeFile(stagedPath, next, { mode: 0o600 })
    try {
      await unlink(this.previousPath).catch(() => undefined)
      await rename(this.activePath, this.previousPath)
      await rename(stagedPath, this.activePath)
    } catch (error) {
      await unlink(stagedPath).catch(() => undefined)
      if (!(await this.readBytes(this.activePath)) && active) await this.writeAtomic(this.activePath, active)
      throw error
    }
  }

  private async writeAtomic(path: string, bytes: Uint8Array) {
    await mkdir(this.rootDir, { recursive: true })
    const stagedPath = join(this.rootDir, `.staged-${randomUUID()}.json`)
    await writeFile(stagedPath, bytes, { mode: 0o600 })
    try {
      await unlink(path).catch(() => undefined)
      await rename(stagedPath, path)
    } catch (error) {
      await unlink(stagedPath).catch(() => undefined)
      throw error
    }
  }
}
