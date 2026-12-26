import { XIcon } from "lucide-react"
import { type JSX, type ReactNode, useEffect, useRef } from "react"
import { Button } from "@/components/ui/button"

export interface KioskShellProps {
	onExit: () => void
	children: ReactNode
}

export function isKioskSearch(search: string): boolean {
	return new URLSearchParams(search).get("kiosk") === "1"
}

export function clearKioskSearch(search: string): string {
	const params = new URLSearchParams(search)
	params.delete("kiosk")
	const next = params.toString()
	return next ? `?${next}` : ""
}

/**
 * Fixed full-viewport presentation overlay used by the Map and Diagrams pages.
 * Locks body scrolling while mounted and exits on Escape or the Exit button.
 */
export function KioskShell({ onExit, children }: KioskShellProps): JSX.Element {
	const onExitRef = useRef(onExit)
	onExitRef.current = onExit

	useEffect(() => {
		const previousOverflow = document.body.style.overflow
		document.body.style.overflow = "hidden"

		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || event.defaultPrevented) return
			event.preventDefault()
			onExitRef.current()
		}

		window.addEventListener("keydown", handleKeyDown)
		return () => {
			document.body.style.overflow = previousOverflow
			window.removeEventListener("keydown", handleKeyDown)
		}
	}, [])

	return (
		<div
			role="dialog"
			aria-modal="true"
			aria-label="Presentation view"
			className="fixed inset-0 z-50 flex h-[100dvh] w-screen flex-col overflow-hidden bg-background"
		>
			<div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
				{children}
				<Button
					type="button"
					variant="outline"
					size="sm"
					onClick={onExit}
					className="absolute end-3 top-3 z-20 bg-background/95 shadow-sm backdrop-blur-sm"
					aria-label="Exit presentation"
					title="Exit presentation (Esc)"
				>
					<XIcon className="me-1.5 size-4" />
					Exit
				</Button>
			</div>
		</div>
	)
}
