import { useEffect, type ReactNode } from "react"
import { CloseIcon } from "./Icons"

type ModalProps = {
  open: boolean
  title: string
  onClose: () => void
  wide?: boolean
  children: ReactNode
  footer?: ReactNode
}

export function Modal({ open, title, onClose, wide, children, footer }: ModalProps) {
  useEffect(() => {
    if (!open) return
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose()
    }
    window.addEventListener("keydown", handleKey)
    return () => window.removeEventListener("keydown", handleKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={ev => {
        if (ev.target === ev.currentTarget) onClose()
      }}
    >
      <div className={`modal-panel${wide ? " modal-panel-wide" : ""}`}>
        <div className="modal-head">
          <h2 className="modal-title">{title}</h2>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={onClose}
            aria-label="关闭窗口"
          >
            <CloseIcon size={18} />
          </button>
        </div>
        <div>{children}</div>
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>
  )
}
