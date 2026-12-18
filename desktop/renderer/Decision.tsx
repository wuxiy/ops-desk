import { useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, CircleX, Info, TriangleAlert } from 'lucide-react'
import { branches, version } from '../../content/pod.ts'
import type { Target } from '../../core/commands.ts'

const symbols = [CircleX, CircleX, TriangleAlert, Info]

export function Decision({ target, onChange, restart }: {
  target: Target; onChange: (selected: boolean) => void; restart: () => void
}) {
  const [branch, setBranch] = useState<(typeof branches)[number]>()
  const [option, setOption] = useState<NonNullable<typeof branch>['options'][number]>()
  const [time, setTime] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const result = option?.result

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
        const Icon = symbols[index]!
        return <button className="row" key={item.label} onClick={() => {
          onChange(true)
          setBranch(item)
          focus()
        }}>
          <Icon className={['red','red','orange','blue'][index]} />
          <span><strong>{item.label}</strong><em>{item.hint}</em></span>
          <ChevronRight />
        </button>
      })}
    </div> : <div className="branch">
      <button className="link back" onClick={() => {
        if (option) setOption(undefined)
        else { setBranch(undefined); onChange(false) }
        focus()
      }}><ChevronLeft />{option ? '重新选择证据' : '重新选择现象'}</button>
      {result ? <div className="summary" aria-live="polite">
        <h3>排障摘要</h3>
        <div className="meta">{target.context} / {target.namespace} / {target.pod} · {time} 记录 · {version}</div>
        <dl>
          <dt>人工观察</dt><dd>{result.fact}</dd>
          <dt>待核实</dt><dd>{result.missing}</dd>
          <dt>下一步</dt><dd>{result.next}</dd>
        </dl>
        {branch.guide && <p>{branch.guide}</p>}
        {option.followUp && <button className="primary" onClick={() => {
          setBranch(option.followUp)
          setOption(undefined)
          focus()
        }}>继续核对驱逐证据<ChevronRight /></button>}
        <button className={option.followUp ? 'link' : 'primary'} onClick={restart}>开始新排查</button>
      </div> : <>
        <h3>{branch.label}</h3>
        <p>{branch.question}</p>
        <div className="choices">
          {branch.options.map(item => <button className="row" key={item.label} onClick={() => {
            setOption(item)
            setTime(new Date().toLocaleString('zh-CN', { hour12: false }))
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
