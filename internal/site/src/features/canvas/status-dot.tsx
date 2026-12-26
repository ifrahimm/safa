import { cn } from "@/lib/utils"
import { type LiveStatus, STATUS_DOT_CLASS } from "@/features/live/status"

export interface StatusDotProps {
	status: LiveStatus
	label: string
	className?: string
}

export function StatusDot({ status, label, className }: StatusDotProps) {
	return (
		<span
			role="img"
			aria-label={label}
			title={label}
			className={cn("inline-block size-2 shrink-0 rounded-full", STATUS_DOT_CLASS[status], className)}
		/>
	)
}
