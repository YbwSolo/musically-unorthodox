import { useEffect, useState } from 'react'

// What a control does, shown when the pointer rests on it or the keyboard reaches it. One listener for the whole
// window reads the text the control carries (the engine's own explanation of that parameter), so every control on
// every page has help without each one having to ask for it.
export function HelpCard() {
  const [help, setHelp] = useState<{ title: string; body: string } | null>(null)
  useEffect(() => {
    let timer = 0, shown: Element | null = null
    const find = (t: EventTarget | null) => (t instanceof Element ? t.closest('[data-help]') : null)
    const show = (el: Element, wait: number) => {
      if (el === shown) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        const [title, ...rest] = (el.getAttribute('data-help') ?? '').split('\n')
        shown = el; setHelp({ title, body: rest.join(' ') })
      }, wait)
    }
    const hide = () => { window.clearTimeout(timer); shown = null; setHelp(null) }
    const over = (e: Event) => { const el = find(e.target); if (el) show(el, 450); else if (shown) hide() }
    const focus = (e: Event) => { const el = find(e.target); if (el) show(el, 0) }
    const down = () => hide()                              // while a control is being moved its value is what matters
    document.addEventListener('pointerover', over)
    document.addEventListener('focusin', focus)
    document.addEventListener('pointerdown', down)
    document.documentElement.addEventListener('pointerleave', hide)
    return () => { window.clearTimeout(timer); document.removeEventListener('pointerover', over); document.removeEventListener('focusin', focus); document.removeEventListener('pointerdown', down); document.documentElement.removeEventListener('pointerleave', hide) }
  }, [])
  if (!help) return null
  return <div className="help-card" role="note"><strong>{help.title}</strong><p>{help.body}</p></div>
}
