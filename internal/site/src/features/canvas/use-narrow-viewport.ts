import { useEffect, useState } from "react"

function getMediaQuery(breakpoint: number): MediaQueryList | null {
	if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null
	return window.matchMedia(`(max-width: ${breakpoint - 1}px)`)
}

/**
 * Returns true when the viewport is narrower than the breakpoint (default 768px).
 * Uses matchMedia and updates on viewport changes; returns false without a browser.
 */
export function useIsNarrowViewport(breakpoint = 768): boolean {
	const [isNarrow, setIsNarrow] = useState(() => getMediaQuery(breakpoint)?.matches ?? false)

	useEffect(() => {
		const query = getMediaQuery(breakpoint)
		if (!query) {
			setIsNarrow(false)
			return
		}
		const update = () => setIsNarrow(query.matches)
		update()
		query.addEventListener("change", update)
		return () => query.removeEventListener("change", update)
	}, [breakpoint])

	return isNarrow
}
