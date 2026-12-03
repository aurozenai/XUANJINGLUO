import { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button } from './button'

export function AppDialog({ title, icon, actions, closeLabel, onClose, children }: {
  title: string
  icon: ReactNode
  actions?: ReactNode
  closeLabel: string
  onClose: () => void
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  return <dialog ref={dialog} className="plan-dialog" aria-labelledby={titleId}
    onCancel={(event) => { event.preventDefault(); onClose() }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <div className="plan-dialog-content">
      <header className="plan-dialog-heading">
        <div>{icon}<h2 id={titleId}>{title}</h2></div>
        <div>{actions}<Button className="icon-button" aria-label={closeLabel} onClick={onClose}><X size={17} /></Button></div>
      </header>
      <div className="plan-dialog-scroll">{children}</div>
    </div>
  </dialog>
}
