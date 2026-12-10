/**
 * Project ERiDU — shadcn/ui-faithful Preact Primitive Layer
 * Conforms to /DESIGN.md and ~/.agents/skills/shadcn/SKILL.md:
 * semantic CSS tokens, consistent 28px/32px heights, 2–4px architectural radii,
 * accessible ARIA roles, zero raw color overrides, zero blinking/pill bloat.
 */

import type { ComponentChildren, JSX } from "preact";
import "./tokens.css";

/** Merge conditional class names cleanly (shadcn `cn` idiom). */
export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export type ButtonVariant = "default" | "secondary" | "outline" | "ghost" | "warm" | "destructive";
export type ButtonSize = "md" | "sm" | "xs" | "icon" | "icon-sm";

export interface ButtonProps extends Omit<JSX.IntrinsicElements["button"], "size"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children?: ComponentChildren;
}

export function Button({
  variant = "outline",
  size = "sm",
  type = "button",
  class: classProp,
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      data-slot="button"
      class={cn(
        "ui-btn",
        `ui-btn--${variant}`,
        size !== "md" && `ui-btn--${size}`,
        typeof classProp === "string" ? classProp : undefined,
        typeof className === "string" ? className : undefined,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Separator({
  orientation = "horizontal",
  class: classProp,
  className,
}: {
  orientation?: "horizontal" | "vertical";
  class?: string;
  className?: string;
}) {
  return (
    <div
      role="separator"
      aria-orientation={orientation}
      data-slot="separator"
      class={cn("ui-sep", orientation === "vertical" ? "ui-sep--vertical" : "ui-sep--horizontal", classProp, className)}
    />
  );
}

export function TabsList({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children?: ComponentChildren;
}) {
  return (
    <div role="tablist" aria-label={label} data-slot="tabs-list" class={cn("ui-tabs-list", className)}>
      {children}
    </div>
  );
}

export function TabsTrigger({
  active,
  count,
  onClick,
  title,
  className,
  children,
}: {
  active: boolean;
  count?: number | string | null;
  onClick: () => void;
  title?: string;
  className?: string;
  children?: ComponentChildren;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active ? "true" : "false"}
      data-state={active ? "active" : "inactive"}
      data-slot="tabs-trigger"
      class={cn("ui-tabs-trigger", active && "is-active", className)}
      onClick={onClick}
      title={title}
    >
      <span>{children}</span>
      {count != null && count !== "" && <span class="ui-tabs-count">{count}</span>}
    </button>
  );
}

export function ToggleGroup({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children?: ComponentChildren;
}) {
  return (
    <div role="group" aria-label={label} data-slot="toggle-group" class={cn("ui-toggle-group", className)}>
      {children}
    </div>
  );
}

export function ToggleGroupItem({
  pressed,
  warm = false,
  onClick,
  disabled,
  title,
  className,
  children,
}: {
  pressed: boolean;
  warm?: boolean;
  onClick: () => void;
  disabled?: boolean;
  title?: string;
  className?: string;
  children?: ComponentChildren;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      data-state={pressed ? "on" : "off"}
      data-slot="toggle-group-item"
      disabled={disabled}
      title={title}
      class={cn("ui-toggle-item", warm && "is-warm", className)}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function Badge({
  variant = "default",
  className,
  children,
  title,
}: {
  variant?: "default" | "primary" | "warm" | "destructive";
  className?: string;
  children?: ComponentChildren;
  title?: string;
}) {
  return (
    <span
      data-slot="badge"
      title={title}
      class={cn("ui-badge", variant !== "default" && `ui-badge--${variant}`, className)}
    >
      {children}
    </span>
  );
}

export function Empty({
  title,
  description,
  className,
}: {
  title: string;
  description?: string;
  className?: string;
}) {
  return (
    <div data-slot="empty" class={cn("ui-empty", className)}>
      <div class="ui-empty-title">{title}</div>
      {description && <div>{description}</div>}
    </div>
  );
}
