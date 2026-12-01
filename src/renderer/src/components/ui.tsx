import React from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import * as SelectPrimitive from '@radix-ui/react-select'
import * as SwitchPrimitive from '@radix-ui/react-switch'
import * as TooltipPrimitive from '@radix-ui/react-tooltip'
import { AnimatePresence, motion } from 'framer-motion'
import { Check, ChevronDown, Loader2, X } from 'lucide-react'
import { cn } from '../lib/utils'

/* -------------------------------- Button -------------------------------- */

type BtnVariant = 'default' | 'primary' | 'soft' | 'ghost' | 'danger'

export function Button({
  variant = 'default',
  size,
  icon,
  loading,
  className,
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: BtnVariant
  size?: 'sm'
  icon?: React.ReactNode
  loading?: boolean
}) {
  return (
    <button
      className={cn(
        'btn',
        variant !== 'default' && `btn-${variant}`,
        size === 'sm' && 'btn-sm',
        !children && icon && 'btn-icon',
        className
      )}
      {...rest}
    >
      {loading ? <Loader2 size={15} className="spin" /> : icon}
      {children}
    </button>
  )
}

export function IconButton({
  label,
  children,
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <Tooltip content={label}>
      <button className={cn('btn btn-ghost btn-icon', className)} aria-label={label} {...rest}>
        {children}
      </button>
    </Tooltip>
  )
}

/* -------------------------------- Badge --------------------------------- */

export function Badge({
  tone = 'default',
  children,
  className
}: {
  tone?: 'default' | 'accent' | 'ok' | 'warn' | 'danger'
  children: React.ReactNode
  className?: string
}) {
  return <span className={cn('badge', tone !== 'default' && tone, className)}>{children}</span>
}

/* ------------------------------- Progress ------------------------------- */

export function ProgressBar({ value, className }: { value: number | null; className?: string }) {
  const indeterminate = value === null
  return (
    <div className={cn('progress', indeterminate && 'indeterminate', className)}>
      <motion.div
        className="progress-fill"
        initial={false}
        animate={{ width: `${Math.round((indeterminate ? 0.38 : Math.min(1, Math.max(0, value))) * 100)}%` }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      />
    </div>
  )
}

/* -------------------------------- Inputs -------------------------------- */

export function Field({
  label,
  hint,
  children,
  style
}: {
  label?: string
  hint?: React.ReactNode
  children: React.ReactNode
  style?: React.CSSProperties
}) {
  return (
    <div className="field" style={style}>
      {label && <span className="label">{label}</span>}
      {children}
      {hint && <span className="hint">{hint}</span>}
    </div>
  )
}

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn('input', props.className)} />
}

export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cn('textarea', props.className)} />
}

export function Switch({
  checked,
  onCheckedChange,
  id
}: {
  checked: boolean
  onCheckedChange: (v: boolean) => void
  id?: string
}) {
  return (
    <SwitchPrimitive.Root className="switch-root" checked={checked} onCheckedChange={onCheckedChange} id={id}>
      <SwitchPrimitive.Thumb className="switch-thumb" />
    </SwitchPrimitive.Root>
  )
}

export function ToggleRow({
  title,
  desc,
  checked,
  onChange
}: {
  title: string
  desc?: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 20 }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 600 }}>{title}</div>
        {desc && <div className="hint" style={{ marginTop: 2 }}>{desc}</div>}
      </div>
      <Switch checked={checked} onCheckedChange={onChange} />
    </div>
  )
}

export function Select<T extends string>({
  value,
  onChange,
  options,
  placeholder,
  width
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string; desc?: string }[]
  placeholder?: string
  width?: number | string
}) {
  return (
    <SelectPrimitive.Root value={value} onValueChange={(v) => onChange(v as T)}>
      <SelectPrimitive.Trigger className="select-trigger" style={{ width }}>
        <SelectPrimitive.Value placeholder={placeholder} />
        <SelectPrimitive.Icon>
          <ChevronDown size={14} opacity={0.6} />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content className="rt" position="popper" sideOffset={6} style={{ minWidth: 180 }}>
          <SelectPrimitive.Viewport>
            {options.map((o) => (
              <SelectPrimitive.Item key={o.value} value={o.value} className="rt-item">
                <SelectPrimitive.ItemText>{o.label}</SelectPrimitive.ItemText>
                {o.desc && <span className="muted" style={{ fontSize: 11 }}>{o.desc}</span>}
                <SelectPrimitive.ItemIndicator style={{ marginLeft: 'auto' }}>
                  <Check size={13} />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  )
}

/* ------------------------------- Segmented ------------------------------ */

export function Segmented<T extends string>({
  value,
  onChange,
  options
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string }[]
}) {
  return (
    <div className="seg">
      {options.map((o) => (
        <button
          key={o.value}
          className={cn('seg-btn', value === o.value && 'active')}
          onClick={() => onChange(o.value)}
          type="button"
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/* -------------------------------- Tooltip ------------------------------- */

export function Tooltip({ content, children }: { content: string; children: React.ReactElement }) {
  return (
    <TooltipPrimitive.Root delayDuration={350}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          sideOffset={6}
          style={{
            background: 'var(--text)',
            color: 'var(--panel)',
            fontSize: 11.5,
            padding: '5px 8px',
            borderRadius: 7,
            zIndex: 80,
            boxShadow: 'var(--shadow-m)'
          }}
        >
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  )
}

export function TooltipProvider({ children }: { children: React.ReactNode }) {
  return <TooltipPrimitive.Provider delayDuration={350}>{children}</TooltipPrimitive.Provider>
}

/* --------------------------------- Modal -------------------------------- */

export function Modal({
  open,
  onOpenChange,
  title,
  desc,
  children,
  footer,
  size,
  headRight
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  title: string
  desc?: string
  children: React.ReactNode
  footer?: React.ReactNode
  size?: 'sm'
  headRight?: React.ReactNode
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay className="dialog-overlay" />
            <Dialog.Content className={cn('dialog-content', size === 'sm' && 'sm')}>
              <div className="dialog-head">
                <div>
                  <Dialog.Title asChild>
                    <h2>{title}</h2>
                  </Dialog.Title>
                  {desc && <Dialog.Description asChild><p>{desc}</p></Dialog.Description>}
                </div>
                <div className="row">
                  {headRight}
                  <Dialog.Close asChild>
                    <button className="btn btn-ghost btn-icon" aria-label="关闭">
                      <X size={16} />
                    </button>
                  </Dialog.Close>
                </div>
              </div>
              <div className="dialog-body">{children}</div>
              {footer && <div className="dialog-foot">{footer}</div>}
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  )
}

/* --------------------------------- Empty -------------------------------- */

export function Empty({
  icon,
  title,
  desc,
  action
}: {
  icon?: React.ReactNode
  title: string
  desc?: string
  action?: React.ReactNode
}) {
  return (
    <div className="empty">
      {icon && <div className="empty-icon">{icon}</div>}
      <div className="empty-title">{title}</div>
      {desc && <p>{desc}</p>}
      {action && <div style={{ marginTop: 14 }}>{action}</div>}
    </div>
  )
}

export function Stat({
  icon,
  value,
  label
}: {
  icon: React.ReactNode
  value: React.ReactNode
  label: string
}) {
  return (
    <div className="stat">
      <div className="stat-icon">{icon}</div>
      <div>
        <div className="stat-value">{value}</div>
        <div className="stat-label">{label}</div>
      </div>
    </div>
  )
}
