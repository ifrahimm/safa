import { describe, expect, mock, test } from "bun:test"

mock.module("@lingui/core/macro", () => ({
	t: (strings: string | TemplateStringsArray) => (typeof strings === "string" ? strings : (strings?.[0] ?? "")),
	plural: (_count: number, forms: { other?: string }) => forms.other ?? "",
}))
mock.module("@lingui/react/macro", () => ({
	Trans: ({ children }: { children?: unknown }) => children,
	useLingui: () => ({ t: (value: string) => value }),
}))

const { clearKioskSearch, isKioskSearch } = await import("../src/features/canvas/kiosk")
const { getPagePath } = await import("@nanostores/router")
const { $router } = await import("../src/components/router")

describe("kiosk URL helpers", () => {
	test("isKioskSearch detects an exact kiosk=1 first value", () => {
		expect(isKioskSearch("?kiosk=1")).toBe(true)
		expect(isKioskSearch("?foo=1&kiosk=1")).toBe(true)
		expect(isKioskSearch("?kiosk=0")).toBe(false)
		expect(isKioskSearch("")).toBe(false)
		expect(isKioskSearch("?kiosk=1&kiosk=0")).toBe(true)
	})

	test("clearKioskSearch removes kiosk and preserves unrelated params in order", () => {
		expect(clearKioskSearch("?kiosk=1")).toBe("")
		expect(clearKioskSearch("?foo=1&kiosk=1")).toBe("?foo=1")
		expect(clearKioskSearch("?foo=1&kiosk=1&bar=2")).toBe("?foo=1&bar=2")
		expect(clearKioskSearch("?bar=2&foo=1&kiosk=1")).toBe("?bar=2&foo=1")
		expect(clearKioskSearch("")).toBe("")
	})
})

describe("route paths", () => {
	test("optional diagrams id omits the segment and map route resolves", () => {
		expect(getPagePath($router, "diagrams")).toBe("/diagrams")
		expect(getPagePath($router, "diagrams", { id: "abc123" })).toBe("/diagrams/abc123")
		expect(getPagePath($router, "map")).toBe("/map")
	})
})
