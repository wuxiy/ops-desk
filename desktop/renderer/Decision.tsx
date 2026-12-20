import { useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, CircleX, Info, TriangleAlert } from 'lucide-react'
import type { BranchOption, Handbook } from '../../content/model.ts'
import type { CopyResult, HandoffRequest, Target } from '../../core/commands.ts'

const symbols = [CircleX, CircleX, TriangleAlert, Info]
const handoffMessages: Record<CopyResult, string> = {
  copied: '交接摘要已复制，请在获准位置复核。',
  cancelled: '已取消摘要复制。',
  stale: '摘要已失效，请重新选择证据。',
  error: '摘要复制失败，请重试。',
}

export function Decision({ target, content, onChange, restart, copyHandoff }: {
  target: Target; onChange: (selected: boolean) => void; restart: () => void
  content: Handbook
  copyHandoff: (request: HandoffRequest) => Promise<CopyResult>
}) {
  const { branches } = content
  const [branchId, setBranchId] = useState<string>()
  const [option, setOption] = useState<BranchOption>()
  const [time, setTime] = useState('')
  const [recordedAt, setRecordedAt] = useState<number>()
  const [handoffResult, setHandoffResult] = useState<CopyResult>()
  const heading = useRef<HTMLHeadingElement>(null)
  const branch = branches.find(item => item.id === branchId)
  const result = option?.result

  async function copySummary() {
    if (!branch || !option || recordedAt === undefined) return
    try {
      setHandoffResult(await copyHandoff({
        handbookId: content.id,
        handbookVersion: content.version,
        branchId: branch.id,
        optionId: option.id,
        target,
        recordedAt,
      }))
    } catch {
      setHandoffResult('error')
    }
  }

  function focus() {
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true })
      heading.current?.scrollIntoView({ block: 'start' })
    })
  }

  return <section className="step decision">
    <span className={'number' + (branch ? ' active' : '')}>3</span>
    <h2 tabIndex={-1} ref={heading}>结果判读</h2>
    {!branch ? <div className="choices">
      {branches.map((item, index) => {
        const Icon = symbols[index] ?? Info
        return <button className="row" key={item.label} onClick={() => {
          onChange(true)
          setBranchId(item.id)
          focus()
        }}>
          <Icon className={['red','red','orange','blue'][index] ?? 'blue'} />
          <span><strong>{item.label}</strong><em>{item.hint}</em></span>
          <ChevronRight />
        </button>
      })}
    </div> : <div className="branch">
      <button className="link back" onClick={() => {
        if (option) {
          setOption(undefined)
          setHandoffResult(undefined)
        } else {
          setBranchId(undefined)
          setHandoffResult(undefined)
          onChange(false)
        }
        focus()
      }}><ChevronLeft />{option ? '重新选择证据' : '重新选择现象'}</button>
      {result ? <div className="summary" aria-live="polite">
        <h3>排障摘要</h3>
        <div className="meta">{target.context} / {target.namespace} / {target.pod} · {time} 记录 · {content.version}</div>
        <dl>
          <dt>人工观察</dt><dd>{result.fact}</dd>
          <dt>待核实</dt><dd>{result.missing}</dd>
          <dt>下一步</dt><dd>{result.next}</dd>
        </dl>
        {branch.guide && <p>{branch.guide}</p>}
        {option.followUp && <button className="primary" onClick={() => {
          setBranchId(option.followUp)
          setOption(undefined)
          setRecordedAt(undefined)
          setHandoffResult(undefined)
          focus()
        }}>继续核对驱逐证据<ChevronRight /></button>}
        <button className={option.followUp ? 'link' : 'primary'} onClick={copySummary}>
          {handoffResult === 'copied' ? '再次复制交接摘要' : '复制交接摘要'}
        </button>
        {handoffResult && <p className={'notice ' + handoffResult} role="status"><Info />{handoffMessages[handoffResult]}</p>}
        <button className={option.followUp ? 'link' : 'primary'} onClick={restart}>开始新排查</button>
      </div> : <>
        <h3>{branch.label}</h3>
        <p>{branch.question}</p>
        <div className="choices">
          {branch.options.map(item => <button className="row" key={item.label} onClick={() => {
            setOption(item)
            const timestamp = Date.now()
            setRecordedAt(timestamp)
            setTime(new Date(timestamp).toLocaleString('zh-CN', { hour12: false }))
            setHandoffResult(undefined)
            focus()
          }}>
            <span><strong>{item.label}</strong><em>{item.hint}</em></span><ChevronRight />
          </button>)}
        </div>
        {branch.guide && <p>{branch.guide}</p>}
      </>}
    </div>}
  </section>
}
