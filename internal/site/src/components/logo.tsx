const PULSE_S_PATH = "M43 14H25a9 9 0 0 0 0 18h4l5-8 5 16 5-8h-3a9 9 0 0 1 0 18H13"
const PULSE_TRACE_PATH = "M25 32h4l5-8 5 16 5-8h-3"

export function Logo({ className }: { className?: string }) {
	return (
		<svg
			role="img"
			aria-label="Safa"
			xmlns="http://www.w3.org/2000/svg"
			viewBox="0 0 128 48"
			className={className}
			style={{ color: "var(--foreground)" }}
		>
			<g transform="scale(0.75)" fill="none" strokeLinecap="round" strokeLinejoin="round">
				<path d={PULSE_S_PATH} stroke="currentColor" strokeWidth="4.5" />
				<path d={PULSE_TRACE_PATH} stroke="var(--brand-accent, #3ecf9a)" strokeWidth="4.5" />
			</g>
			<text
				x="49"
				y="38"
				fill="currentColor"
				fontFamily="Inter, Avenir Next, Segoe UI, system-ui, sans-serif"
				fontSize="38"
				fontWeight="690"
				letterSpacing="-1.7"
			>
				Safa
			</text>
		</svg>
	)
}
