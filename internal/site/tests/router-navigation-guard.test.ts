import { describe, expect, test } from "bun:test"
import { canNavigateWithGuards, isCrossPathNavigation, registerNavigationGuard } from "../src/components/router"

describe("isCrossPathNavigation", () => {
	test("compares paths while ignoring search, hash, origin, and trailing slash", () => {
		expect(isCrossPathNavigation("/diagrams/abc", "/diagrams/abc?kiosk=1")).toBe(false)
		expect(isCrossPathNavigation("/diagrams/abc?foo=1", "/diagrams/abc?foo=2")).toBe(false)
		expect(isCrossPathNavigation("/diagrams/abc", "/diagrams/abc/#section")).toBe(false)
		expect(isCrossPathNavigation("/diagrams/abc", "http://example.test/diagrams/abc?x=1")).toBe(false)
		expect(isCrossPathNavigation("/", "/")).toBe(false)
		expect(isCrossPathNavigation("/diagrams/abc", "/diagrams/other")).toBe(true)
		expect(isCrossPathNavigation("/diagrams/abc", "/map")).toBe(true)
		expect(isCrossPathNavigation("/", "/map")).toBe(true)
	})
})

describe("canNavigateWithGuards", () => {
	test("allows cross-path navigation when no guards are registered", () => {
		expect(canNavigateWithGuards("/diagrams/abc", "/map", [])).toBe(true)
	})

	test("does not run guards for same-path query changes", () => {
		let calls = 0
		const guard = () => {
			calls += 1
			return false
		}
		expect(canNavigateWithGuards("/diagrams/abc?kiosk=0", "/diagrams/abc?kiosk=1", [guard])).toBe(true)
		expect(calls).toBe(0)
	})

	test("blocks cross-path navigation when a guard declines and passes the next URL", () => {
		const seen: string[] = []
		const decision = canNavigateWithGuards("/diagrams/abc", "/map?foo=1", [
			(nextUrl) => {
				seen.push(nextUrl)
				return false
			},
		])
		expect(decision).toBe(false)
		expect(seen).toEqual(["/map?foo=1"])
	})

	test("requires every guard to accept cross-path navigation", () => {
		const calls: string[] = []
		const guards = [
			(nextUrl: string) => {
				calls.push(`first:${nextUrl}`)
				return true
			},
			(nextUrl: string) => {
				calls.push(`second:${nextUrl}`)
				return false
			},
			() => {
				calls.push("third")
				return true
			},
		]
		expect(canNavigateWithGuards("/diagrams/abc", "/diagrams", guards)).toBe(false)
		expect(calls).toEqual(["first:/diagrams", "second:/diagrams"])
	})
})

describe("registerNavigationGuard", () => {
	test("keeps a guard active until its cleanup unregisters it", () => {
		const unregister = registerNavigationGuard(() => false)
		try {
			expect(canNavigateWithGuards("/diagrams/abc", "/map")).toBe(false)
		} finally {
			unregister()
		}
		expect(canNavigateWithGuards("/diagrams/abc", "/map")).toBe(true)
	})
})
