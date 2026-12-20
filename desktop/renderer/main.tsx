import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Check, ChevronRight, Copy, Info, RefreshCw, ShieldCheck, Terminal } from 'lucide-react'
import { validContext, validNamespace, validPod } from '../../core/commands.ts'
import type { Bridge, CopyResult, Preview, Target } from '../../core/commands.ts'
import type { ContentSnapshot } from '../../core/content-store.ts'
import { handbookContent } from '../../content/pod.ts'
import type { Handbook } from '../../content/model.ts'
import { Library } from './Library.tsx'
import { Decision } from './Decision.tsx'
import './style.css'

declare global {
  interface Window { opsDesk: Bridge }
}

const host = window.opsDesk
const sample = { context: 'lab-a', namespace: 'demo', pod: 'worker-7' }
const messages: Record<CopyResult, string> = {
  copied: '已复制，请在目标会话复核。执行结果需要手动判读。',
  cancelled: '已取消复制。剪贴板可能仍是旧内容。',
  error: '复制失败。请勿粘贴旧内容，请重新预览。',
  stale: '预览已失效。请勿粘贴旧内容，请重新预览。',
}

function Field({ label, value, placeholder, change, error }: {
  label: string; value: string; placeholder: string; change: (text: string) => void; error?: string
}) {
  const [badPaste, setBadPaste] = useState(false)
  return <label>{label}
    <input aria-label={label} autoComplete="off" spellCheck={false} value={value} placeholder={placeholder}
      aria-invalid={Boolean(error || badPaste)}
      onPaste={event => {
        // A single-line HTML input would silently strip line breaks.
        if (/[\r\n]/.test(event.clipboardData.getData('text/plain'))) {
          event.preventDefault()
          change('')
          setBadPaste(true)
        }
      }}
      onChange={e => { setBadPaste(false); change(e.target.value) }} />
    {(badPaste || error) && <small role="alert">{badPaste ? '禁止粘贴多行内容，请重新输入。' : error}</small>}
  </label>
}

function Command({ ticket, context, namespace, pod }: Target & { ticket?: string }) {
  const [preview, setPreview] = useState<Preview | null>(null)
  const [result, setResult] = useState<CopyResult>()
  const [busy, setBusy] = useState(false)
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    let live = true
    const request = ticket ? host.preview(ticket, { context, namespace, pod }) : host.begin()
    request.then(value => {
      if (!live) return
      setPreview(value)
      if (!value) setResult('stale')
    }).catch(() => { if (live) setResult('error') })
    return () => { live = false }
  }, [ticket, context, namespace, pod, refresh])

  async function copy() {
    if (result) {
      setPreview(null)
      setResult(undefined)
      setRefresh(n => n + 1)
    } else if (preview && !busy) {
      setBusy(true)
      try {
        setResult(await host.copyPreview(preview.id))
      } catch {
        setResult('error')
      } finally {
        setBusy(false)
      }
    }
  }

  return <>
    <div className="terminal">
      <div className="term-bar"><Terminal />命令预览
        <button className="primary" disabled={busy || (!preview && !result)} onClick={copy}>
          {result ? <RefreshCw /> : <Copy />}{result ? '重新预览' : '复制命令'}
        </button>
      </div>
      <code>{preview?.text.split(/( )/).map((word, index) => word === ' ' ? word :
        <span className="token" key={index}>{word.split(/(^kubectl$|^--context|^--namespace|PHASE|REASON)/).map((part, i) =>
          <span key={i} className={i % 2 ? (part === 'kubectl' ? 'bin' : part.startsWith('--') ? 'flag' : 'col') : undefined}>{part}</span>
        )}</span>
      ) ?? (result ? '无法生成预览' : '正在核对参数…')}</code>
    </div>
    <p className={'notice ' + (result ?? '')} role="status">
      {result === 'copied' ? <Check /> : <Info />}
      {result ? messages[result] : '请在已授权的堡垒机会话中核对后执行。'}
    </p>
  </>
}

function Triage({ content, restart }: { content: Handbook; restart: () => void }) {
  const [target, setTarget] = useState(sample)
  const [actual, setActual] = useState('')
  const [ticket, setTicket] = useState<string>()
  const [selected, setSelected] = useState(false)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState(false)
  const { context, namespace, pod } = target
  const mismatch = actual !== '' && context !== actual
  const valid = validNamespace(namespace) && validPod(pod)
  const allowed = validContext(context) && actual === context

  function editContext() {
    void host.invalidate()
    setTicket(undefined)
    setTarget({ context, namespace: '', pod: '' })
    setActual('')
    setSelected(false)
    document.querySelector('main')?.scrollTo(0, 0)
  }

  function edit(field: keyof Target, value: string) {
    void host.invalidate()
    setSelected(false)
    if (field === 'context') {
      setActual('')
      setTarget({ context: value, namespace: '', pod: '' })
    } else {
      setTarget({ ...target, [field]: value })
    }
  }

  async function confirm() {
    if (!allowed || checking) return
    setChecking(true)
    setError(false)
    try {
      const id = await host.confirmTarget(context, actual)
      if (!id) setError(true)
      else setTicket(id)
    } catch {
      setError(true)
    } finally {
      setChecking(false)
    }
  }

  return <article>
    <h1>{content.title}<span className="read"><ShieldCheck />只读</span></h1>
    <p className="lead">查看 Pod 阶段和原因，根据实际观察选择下一步。</p>
    <section className={'step ' + (ticket ? 'done' : 'verify')}>
      <span className={'number ' + (ticket ? 'checked' : 'active')}>{ticket ? <Check /> : 1}</span>
      <div className="step-title">
        <h2>核对会话</h2>
        <span>{context === sample.context ? '演练项目 / 测试环境' : '自定义上下文'}{ticket && <> &nbsp;/ &nbsp;{context}</>}</span>
        {ticket && <button className="link" onClick={editContext}>修改</button>}
      </div>
      {!ticket && <>
        <p className="instructions">在堡垒机核对主机和身份，确认具备读取权限。用下方命令查看当前上下文，并与环境清单核对。</p>
        <Command key={context} {...target} />
        <fieldset disabled={checking}>
          <div className="fields">
            <Field label="预期上下文" value={context} placeholder="例如 lab-a" change={value => edit('context', value)}
              error={!validContext(context) ? '请输入 1–64 位合法上下文名称。' : undefined} />
            <Field label="现场上下文" value={actual} placeholder="填写实际核对的名称" change={setActual} />
          </div>
          <div className="approve">
            {mismatch ? <span className="alert" role="alert">上下文不一致，请停止并核实目标。{context !== sample.context && ' 同名也需核对主机。'}</span>
              : <span>同名上下文也要核对主机。{context === sample.context && '纸面演练可填写 lab-a。'}</span>}
            <button className="primary" disabled={!allowed} onClick={confirm}>已核对，继续<ChevronRight /></button>
          </div>
          {error && <span role="alert" className="alert">核对失败，请重新开始。</span>}
        </fieldset>
      </>}
    </section>
    <section className={'step ' + (ticket ? selected ? 'reviewing' : 'query' : 'waiting')}>
      <span className={'number' + (ticket && !selected ? ' active' : '')}>2</span>
      <h2>查询 Pod 状态</h2>
      {ticket && <>
        <div className="fields">
          <Field label="命名空间" value={namespace} placeholder="例如 demo" change={value => edit('namespace', value)}
            error={!validNamespace(namespace) ? '以小写字母开头，仅限小写字母、数字和连字符，最多 63 位，不以连字符结尾。' : undefined} />
          <Field label="Pod 名称" value={pod} placeholder="例如 worker-7" change={value => edit('pod', value)}
            error={!validPod(pod) ? '填写完整名称。限小写字母、数字、点和连字符，每段 1–63 位，两端为字母或数字。' : undefined} />
        </div>
        {valid && !selected && <Command key={namespace + '/' + pod} ticket={ticket} {...target} />}
      </>}
    </section>
    {ticket && valid ? <Decision key={namespace + '/' + pod} content={content} target={target} copyHandoff={host.copyHandoff} restart={restart}
      onChange={value => { void host.invalidate(); setSelected(value) }} />
      : <section className="step waiting"><span className="number">3</span><h2>结果判读</h2></section>}
  </article>
}

function App() {
  const [round, setRound] = useState(0)
  const [contentReady, setContentReady] = useState(false)
  const [contentSnapshot, setContentSnapshot] = useState<ContentSnapshot>({
    handbook: handbookContent, revision: 0, source: 'builtin', canRollback: false,
  })
  const [updateMessage, setUpdateMessage] = useState('')
  useEffect(() => {
    host.getContent().then(snapshot => {
      setContentSnapshot(snapshot)
      setContentReady(true)
    }).catch(() => {
      setUpdateMessage('无法读取当前内容版本，继续使用内置手册。')
      setContentReady(true)
    })
  }, [])
  function restart() {
    void host.invalidate()
    setRound(r => r + 1)
    document.querySelector('main')?.scrollTo(0, 0)
  }
  async function importContent() {
    setUpdateMessage('')
    try {
      const result = await host.importContentPackage()
      if (!result.ok) {
        setUpdateMessage(result.message)
        return
      }
      const snapshot = await host.getContent()
      setContentSnapshot(snapshot)
      setUpdateMessage(`已激活内容修订号 ${snapshot.revision}。`)
      restart()
    } catch {
      setUpdateMessage('内容更新失败，当前版本未改变。')
    }
  }
  async function rollbackContent() {
    setUpdateMessage('')
    try {
      const result = await host.rollbackContent()
      if (!result.ok) {
        setUpdateMessage(result.message)
        return
      }
      const snapshot = await host.getContent()
      setContentSnapshot(snapshot)
      setUpdateMessage(`已回退到内容修订号 ${snapshot.revision}。`)
      restart()
    } catch {
      setUpdateMessage('内容回退失败，当前版本未改变。')
    }
  }
  if (!contentReady) return <main>正在读取可信手册…</main>
  const libraryKey = `${contentSnapshot.source}:${contentSnapshot.revision}:${contentSnapshot.packageId ?? 'builtin'}`
  return <Library key={libraryKey} content={contentSnapshot.handbook} canRollback={contentSnapshot.canRollback}
    updateMessage={updateMessage} onImport={importContent} onRollback={rollbackContent} restart={restart}>
    <Triage key={round} content={contentSnapshot.handbook} restart={restart} />
  </Library>
}

// Prevent default page copy/cut, including selected documentation and code blocks.
for (const name of ['copy', 'cut', 'dragstart', 'drop']) {
  document.addEventListener(name, event => event.preventDefault(), true)
}
createRoot(document.getElementById('root')!).render(<App />)
