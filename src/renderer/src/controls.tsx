import { ChevronRightIcon } from '@radix-ui/react-icons'
import { Button, Callout, Select } from '@radix-ui/themes'
import { Collapsible } from 'radix-ui'
import type { ComponentProps, ReactNode } from 'react'

export function SelectField({
  id,
  label,
  placeholder,
  children,
  ...props
}: ComponentProps<typeof Select.Root> & {
  id?: string
  label?: string
  placeholder?: string
}) {
  return (
    <Select.Root {...props}>
      <Select.Trigger id={id} aria-label={label} placeholder={placeholder} />
      <Select.Content position="popper" collisionPadding={8}>
        {children}
      </Select.Content>
    </Select.Root>
  )
}

export function Disclosure({
  label,
  children,
  defaultOpen,
  className,
}: {
  label: ReactNode
  children: ReactNode
  defaultOpen?: boolean
  className?: string
}) {
  return (
    <Collapsible.Root defaultOpen={defaultOpen} className={className}>
      <Collapsible.Trigger asChild>
        <Button variant="ghost" className="disclosure-trigger">
          {label}
          <ChevronRightIcon width={14} height={14} aria-hidden="true" />
        </Button>
      </Collapsible.Trigger>
      <Collapsible.Content>{children}</Collapsible.Content>
    </Collapsible.Root>
  )
}

export function ErrorNotice({ children }: { children: ReactNode }) {
  return (
    <Callout.Root size="1" role="alert" className="inline-error">
      <Callout.Text>{children}</Callout.Text>
    </Callout.Root>
  )
}
