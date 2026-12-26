import { createRouter } from "@nanostores/router"

const routes = {
	home: "/",
	containers: "/containers",
	proxmox: "/proxmox",
	smart: "/smart",
	monitors: "/monitors",
	map: "/map",
	diagrams: "/diagrams/:id?",
	system: `/system/:id`,
	settings: `/settings/:name?`,
	forgot_password: `/forgot-password`,
	request_otp: `/request-otp`,
} as const

/**
 * The base path of the application.
 * This is used to prepend the base path to all routes.
 */
export const basePath = globalThis.SAFA?.BASE_PATH || ""

/**
 * Prepends the base path to the given path.
 * @param path The path to prepend the base path to.
 * @returns The path with the base path prepended.
 */
export const prependBasePath = (path: string) => (basePath + path).replaceAll("//", "/")

// prepend base path to routes
for (const route in routes) {
	// @ts-expect-error need as const above to get nanostores to parse types properly
	routes[route] = prependBasePath(routes[route])
}

export const $router = createRouter(routes, { links: false })

export type NavigationGuard = (nextUrl: string) => boolean

const navigationGuards = new Set<NavigationGuard>()

/** Register a guard that can cancel cross-path navigation while mounted. */
export function registerNavigationGuard(guard: NavigationGuard): () => void {
	navigationGuards.add(guard)
	return () => {
		navigationGuards.delete(guard)
	}
}

function normalizeNavigationPath(path: string): string {
	const withoutTrailingSlash = path.replace(/\/+$/, "")
	return withoutTrailingSlash || "/"
}

function parseNavigationUrl(url: string): { path: string; search: string } {
	try {
		const parsed = new URL(url, "http://safa.local")
		return { path: normalizeNavigationPath(parsed.pathname), search: parsed.search }
	} catch {
		const withoutHash = url.split("#")[0] ?? ""
		const queryIndex = withoutHash.indexOf("?")
		const path = queryIndex === -1 ? withoutHash : withoutHash.slice(0, queryIndex)
		const search = queryIndex === -1 ? "" : withoutHash.slice(queryIndex)
		return { path: normalizeNavigationPath(path || "/"), search }
	}
}

/** Whether changing from `fromUrl` to `toUrl` leaves the current path. */
export function isCrossPathNavigation(fromUrl: string, toUrl: string): boolean {
	return parseNavigationUrl(fromUrl).path !== parseNavigationUrl(toUrl).path
}

/**
 * Run registered guards for cross-path navigations. Same-path query-only
 * changes (such as presentation/kiosk parameters) are always allowed.
 */
export function canNavigateWithGuards(
	fromUrl: string,
	toUrl: string,
	guards: Iterable<NavigationGuard> = navigationGuards
): boolean {
	if (!isCrossPathNavigation(fromUrl, toUrl)) return true
	for (const guard of guards) {
		if (!guard(toUrl)) return false
	}
	return true
}

function readBrowserUrl(): string {
	if (typeof window === "undefined" || typeof window.location === "undefined") return "/"
	return `${window.location.pathname}${window.location.search}`
}

let currentNavigationUrl = readBrowserUrl()

export function syncCurrentNavigationUrl() {
	currentNavigationUrl = readBrowserUrl()
}

// Register before @nanostores/router mounts its own popstate listener so a
// cancelled cross-path Back/Forward can be stopped before the page changes.
if (typeof window !== "undefined") {
	window.addEventListener("popstate", (event) => {
		const nextUrl = readBrowserUrl()
		if (!isCrossPathNavigation(currentNavigationUrl, nextUrl)) {
			currentNavigationUrl = nextUrl
			return
		}
		if (!canNavigateWithGuards(currentNavigationUrl, nextUrl)) {
			event.stopImmediatePropagation()
			window.history.pushState(null, "", currentNavigationUrl)
			return
		}
		currentNavigationUrl = nextUrl
	})
}

/** Navigate to url using router
 *  Base path is automatically prepended if serving from subpath
 */
export const navigate = (urlString: string) => {
	const fromUrl = typeof window !== "undefined" ? readBrowserUrl() : currentNavigationUrl
	if (!canNavigateWithGuards(fromUrl, urlString)) return
	$router.open(urlString)
	syncCurrentNavigationUrl()
}

export function Link({ href, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
	return (
		<a
			{...props}
			href={href}
			onClick={(e) => {
				e.preventDefault()
				if (e.ctrlKey || e.metaKey) {
					window.open(href, "_blank")
				} else {
					navigate(href)
					props.onClick?.(e)
				}
			}}
		></a>
	)
}
