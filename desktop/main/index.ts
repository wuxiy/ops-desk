import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, protocol, session } from 'electron'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { TriageSession } from '../../core/session.ts'
import { buildHandoffText } from '../../core/handoff.ts'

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

function createWindow() {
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
      const text = buildHandoffText(input)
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

app.whenReady().then(() => {
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([
    { label: 'OpsDesk', submenu: [{ role: 'quit' }] },
    { label: '编辑', submenu: [{ role: 'undo' }, { role: 'redo' }, { role: 'paste' }, { role: 'selectAll' }] },
  ]) : null)
  createWindow()
})
app.on('window-all-closed', () => app.quit())
