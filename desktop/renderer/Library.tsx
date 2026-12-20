import { useEffect, useRef, useState } from 'react'
import {
  Activity, BookOpen, Box, ChevronDown, ChevronRight, CloudOff, FileText, Info, Layers,
  Menu, RotateCcw, Search, Shield, Terminal, Users, X,
} from 'lucide-react'
import { searchHandbooks } from '../../content/registry.ts'
import type { Handbook } from '../../content/model.ts'
import type { ReactNode } from 'react'

const icons = [Users, Activity, Shield, Layers]
const narrow = () => window.matchMedia('(max-width: 880px)').matches

export function Library({ children, restart, content, canRollback, updateMessage, onImport, onRollback }: {
  children: ReactNode; restart: () => void; content: Handbook; canRollback: boolean
  updateMessage: string; onImport: () => void; onRollback: () => void
}) {
  const [hidden, setHidden] = useState(narrow)
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState(true)
  const [chapter, setChapter] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const reader = useRef<HTMLDialogElement>(null)
  const topics = content.topics
  const hits = searchHandbooks([content], query).map(hit => hit.topic)
  const searching = Boolean(query.trim())
  const closeNav = () => { if (narrow()) setHidden(true) }

  function openChapter(index: number) {
    setChapter(index)
    closeNav()
    reader.current?.showModal()
    reader.current?.scrollTo(0, 0)
  }

  function openHandbook() {
    setQuery('')
    closeNav()
    input.current?.blur()
    document.querySelector('main')?.scrollTo(0, 0)
  }

  useEffect(() => {
    const media = window.matchMedia('(max-width: 880px)')
    const resize = () => setHidden(media.matches)
    function key(event: KeyboardEvent) {
      if (reader.current?.open || event.isComposing) return
      if (event.key === '/' && !(event.target instanceof HTMLInputElement)) {
        event.preventDefault()
        setHidden(false)
        requestAnimationFrame(() => input.current?.focus())
      }
      if (event.key === 'Escape') {
        setQuery('')
        input.current?.blur()
        if (media.matches) setHidden(true)
      }
    }
    media.addEventListener('change', resize)
    window.addEventListener('keydown', key)
    return () => {
      media.removeEventListener('change', resize)
      window.removeEventListener('keydown', key)
    }
  }, [])

  return <div className="shell">
    {!hidden && <button className="scrim" aria-label="收起侧栏" onClick={closeNav} />}
    <aside hidden={hidden}>
      <div className="brand"><span><Terminal /></span>OpsDesk</div>
      <div className="search">
        <Search />
        <input ref={input} aria-label="搜索手册或错误码" placeholder="搜索手册或错误码"
          value={query} maxLength={100} onChange={e => setQuery(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && hits.length) openHandbook()
          }} />
        {query ? <button aria-label="清空搜索" onClick={() => { setQuery(''); input.current?.focus() }}><X /></button> : <kbd>/</kbd>}
      </div>
      <nav>
        <h3>{searching ? '搜索结果' : '运维手册'}</h3>
        {hits.length > 0 ? <>
          {!searching && <button className="navrow group" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? <ChevronDown /> : <ChevronRight />}<Box /> {content.family}
          </button>}
          {(expanded || searching) && <button className={'navrow selected' + (searching ? ' match' : '')} onClick={openHandbook}>
            <FileText /><span>{content.title}{searching && <small>{content.family} · 只读 · {content.version}</small>}</span>
          </button>}
          <h3>{searching ? '匹配章节' : '手册索引'}</h3>
          {hits.map(topic => {
            const index = topics.indexOf(topic)
            const Icon = icons[index] ?? Info
            return <button className="navrow" key={topic.title} onClick={() => openChapter(index)}>
              <Icon />{topic.title}
            </button>
          })}
        </> : <p role="status" className="empty">没有匹配的手册。可尝试搜索“驱逐”或 ImagePullBackOff。</p>}
      </nav>
      <footer>
        <CloudOff /><span>离线模式</span>
        <div className="content-actions">
          <button className="link" onClick={onImport}>内容更新</button>
          <button className="link" onClick={onRollback} disabled={!canRollback}>回退</button>
        </div>
        <small>{content.version}</small>
        {updateMessage && <small role="status">{updateMessage}</small>}
      </footer>
    </aside>
    <div className="workspace">
      <header>
        <button aria-label="切换侧栏" aria-expanded={!hidden} onClick={() => setHidden(!hidden)}><Menu /></button>
        <i />
        <span className="crumb"><span>{content.family}&nbsp; / &nbsp;</span>{content.title}</span>
        <button aria-label="阅读手册" title="阅读手册" onClick={() => openChapter(0)}><BookOpen /><span>阅读手册</span></button>
        <i />
        <button aria-label="重新开始" title="重新开始" onClick={() => { setQuery(''); restart() }}><RotateCcw /><span>重新开始</span></button>
      </header>
      <main>{children}</main>
    </div>
    <dialog ref={reader} aria-labelledby="read-title">
      <div className="reader-top">
        <BookOpen /><strong id="read-title">{content.title}</strong>
        <button aria-label="关闭手册" onClick={() => reader.current?.close()}><X /></button>
      </div>
      <div className="reader-body">
        <small>{content.version} · Bash / kubectl · 只读</small>
        <div className="chapters">{topics.map((topic, index) =>
          <button key={topic.title} aria-pressed={chapter === index} onClick={() => setChapter(index)}>{topic.title}</button>)}
        </div>
        <h2>{topics[chapter]!.title}</h2>
        {topics[chapter]!.body.map(text => <p key={text}>{text}</p>)}
        <button className="primary" onClick={() => { reader.current?.close(); openHandbook() }}>返回排查</button>
      </div>
    </dialog>
  </div>
}
