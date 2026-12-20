import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, protocol, session } from 'electron'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { TriageSession } from '../../core/session.ts'
import { buildHandoffText } from '../../core/handoff.ts'
import { ContentStore } from '../../core/content-store.ts'
import { trustedContentKeys } from '../../core/content-trust.ts'
import { handbookContent } from '../../content/pod.ts'

const origin = 'opsdesk://app/'
const entry = origin + 'index.html'
const assets = new Map([
  ['index.html', 'text/html; charset=utf-8'],
  ['app.js', 'text/javascript; charset=utf-8'],
  ['app.css', 'text/css; charset=utf-8'],
])
const csp = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
protocol.registerSchemesAsPrivileged([{ scheme: 'opsdesk', privileges: { standard: true, secure: true } }])
app.setName('OpsDesk')

function createWindow(contentStore: ContentStore) {
  const isolated = session.fromPartition('opsdesk', { cache: false })
  isolated.setPermissionRequestHandler((_wc, _permission, reply) => reply(false))
  isolated.setPermissionCheckHandler(() => false)
  isolated.on('will-download', event => event.preventDefault())
  isolated.webRequest.onBeforeRequest(({ url }, done) => {
    done({ cancel: !url.startsWith(origin) || !assets.has(url.slice(origin.length)) })
  })
  isolated.protocol.handle('opsdesk', async request => {
    const file = request.url.slice(origin.length)
    const mime = assets.get(file)
    if (request.method !== 'GET' || !request.url.startsWith(origin) || !mime) {
      return new Response(null, { status: 404 })
    }
    const bytes = await readFile(join(__dirname, 'ui', file))
    return new Response(new Uint8Array(bytes), {
      headers: {
        'Content-Type': mime,
        'Content-Security-Policy': csp,
        'Permissions-Policy': 'clipboard-read=(), clipboard-write=()',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  })

  const win = new BrowserWindow({
    title: 'OpsDesk',
    width: 1240, height: 820, minWidth: 375, minHeight: 500,
    show: false, backgroundColor: '#ffffff',
    webPreferences: {
      session: isolated,
      preload: join(__dirname, 'preload.cjs'),
      sandbox: true, contextIsolation: true, nodeIntegration: false,
      spellcheck: false, devTools: false,
    },
  })
  const wc = win.webContents
  const flow = new TriageSession(randomUUID)
  let handoffGeneration = 0
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('will-navigate', event => event.preventDefault())
  wc.on('will-attach-webview', event => event.preventDefault())
  const resetFlow = () => {
    handoffGeneration += 1
    flow.reset()
  }
  wc.on('did-start-navigation', resetFlow)
  wc.on('render-process-gone', resetFlow)
  wc.on('destroyed', resetFlow)

  const actions = {
    begin: () => flow.begin(),
    confirmTarget: (expected: unknown, observed: unknown) => flow.confirmTarget(expected, observed),
    preview: (ticket: unknown, target: unknown) => flow.preview(ticket, target),
    invalidate: () => {
      handoffGeneration += 1
      flow.invalidate()
    },
    copyPreview: (id: unknown) => flow.copy(id, {
      confirm: async (text, target) => {
        const scope = target
          ? [target.context, target.namespace, target.pod].join(' / ')
          : '查看当前上下文'
        const { response } = await dialog.showMessageBox(win, {
          type: 'question', title: 'OpsDesk', message: '确认复制只读命令？',
          detail: `${scope}\n\n${text}\n\n请在已授权的堡垒机会话中复核后手动执行。`,
          buttons: ['取消', '确认复制'], defaultId: 0, cancelId: 0, noLink: true,
        })
        return response === 1
      },
      write: text => clipboard.writeText(text),
    }),
    copyHandoff: async (input: unknown) => {
      const snapshot = await contentStore.current()
      const text = buildHandoffText(input, snapshot.handbook)
      if (!text) return 'stale'
      const generation = handoffGeneration
      const { response } = await dialog.showMessageBox(win, {
        type: 'question', title: 'OpsDesk', message: '确认复制交接摘要？',
        detail: text,
        buttons: ['取消', '确认复制'], defaultId: 0, cancelId: 0, noLink: true,
      })
      if (response !== 1) return 'cancelled'
      if (generation !== handoffGeneration) return 'stale'
      try {
        await clipboard.writeText(text)
        return 'copied'
      } catch {
        return 'error'
      }
    },
    getContent: () => contentStore.current(),
    importContentPackage: async () => {
      const selection = await dialog.showOpenDialog(win, {
        title: '导入离线内容包',
        properties: ['openFile'],
        filters: [{ name: 'OpsDesk 内容包', extensions: ['json'] }],
      })
      if (selection.canceled || !selection.filePaths[0]) {
        return { ok: false, code: 'cancelled', message: '已取消内容更新。' }
      }
      try {
        const result = await contentStore.importPackage(await readFile(selection.filePaths[0]))
        if (result.ok) resetFlow()
        return result
      } catch {
        return { ok: false, code: 'read-failed', message: '无法读取内容包，当前版本未改变。' }
      }
    },
    rollbackContent: async () => {
      const current = await contentStore.current()
      if (!current.canRollback) return { ok: false, code: 'no-rollback', message: '没有可回退的可信内容版本。' }
      const { response } = await dialog.showMessageBox(win, {
        type: 'question', title: 'OpsDesk', message: '确认回退内容版本？',
        detail: `当前内容修订号：${current.revision}\n\n将恢复上一可信版本。`,
        buttons: ['取消', '确认回退'], defaultId: 0, cancelId: 0, noLink: true,
      })
      if (response !== 1) return { ok: false, code: 'cancelled', message: '已取消内容回退。' }
      const result = await contentStore.rollback()
      if (result.ok) resetFlow()
      return result
    },
  }

  for (const [name, action] of Object.entries(actions)) {
    ipcMain.handle('opsdesk:' + name, (event, ...args: unknown[]) => {
      if (win.isDestroyed() || event.sender !== wc || event.senderFrame !== wc.mainFrame ||
          event.senderFrame.url !== entry || args.length !== action.length) {
        throw new Error('请求被拒绝')
      }
      return Reflect.apply(action, undefined, args)
    })
  }

  win.once('ready-to-show', () => win.show())
  void win.loadURL(entry)
}

app.whenReady().then(async () => {
  const contentStore = new ContentStore(join(app.getPath('userData'), 'opsdesk-content'), handbookContent, {
    appVersion: app.getVersion(), trustedKeys: trustedContentKeys,
  })
  await contentStore.load()
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([
    { label: 'OpsDesk', submenu: [{ role: 'quit' }] },
    { label: '编辑', submenu: [{ role: 'undo' }, { role: 'redo' }, { role: 'paste' }, { role: 'selectAll' }] },
  ]) : null)
  createWindow(contentStore)
})
app.on('window-all-closed', () => app.quit())
