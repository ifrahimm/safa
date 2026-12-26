import { describe, expect, mock, test } from "bun:test"

mock.module("@lingui/core/macro", () => ({
	t: (strings: string | TemplateStringsArray) => (typeof strings === "string" ? strings : (strings?.[0] ?? "")),
	plural: (_count: number, forms: { other?: string }) => forms.other ?? "",
}))
mock.module("@lingui/react/macro", () => ({
	Trans: ({ children }: { children?: unknown }) => children,
	useLingui: () => ({ t: (value: string) => value }),
}))

const { ContainerHealth, ServiceStatus, ServiceSubState } = await import("../src/lib/enums")
const { formatMicroseconds } = await import("../src/lib/utils")
const {
	LIVE_STATUS_LABELS,
	STATUS_DOT_CLASS,
	containerLiveStatus,
	formatContainerMetric,
	formatMonitorMetric,
	formatServiceMetric,
	formatSystemMetric,
	monitorLiveStatus,
	serviceLiveStatus,
	systemLiveStatus,
} = await import("../src/features/live/status")
type LiveStatus = import("../src/features/live/status").LiveStatus

describe("system live status", () => {
	test.each([
		["up", "good"],
		["down", "bad"],
		["paused", "muted"],
		["pending", "warn"],
	] as const)("%s maps to %s", (status, expected) => {
		expect(systemLiveStatus(status)).toBe(expected)
	})
})

describe("container live status", () => {
	test("uses health when present", () => {
		expect(containerLiveStatus({ health: ContainerHealth.Healthy, status: "Up 2 hours" })).toBe("good")
		expect(containerLiveStatus({ health: ContainerHealth.Unhealthy, status: "Up 2 hours" })).toBe("bad")
		expect(containerLiveStatus({ health: ContainerHealth.Starting, status: "Up 2 hours" })).toBe("warn")
	})

	test("falls back to status text when health is none", () => {
		expect(containerLiveStatus({ health: ContainerHealth.None, status: "Up 2 hours" })).toBe("good")
		expect(containerLiveStatus({ health: ContainerHealth.None, status: "Exited (0) 3 seconds ago" })).toBe("bad")
		expect(containerLiveStatus({ health: ContainerHealth.None, status: "Restarting (1) 2 seconds ago" })).toBe("warn")
		expect(containerLiveStatus({ health: ContainerHealth.None, status: "Created" })).toBe("unknown")
		expect(containerLiveStatus({ health: ContainerHealth.None, status: "Paused" })).toBe("warn")
	})
})

describe("service live status", () => {
	test.each([
		[ServiceStatus.Active, ServiceSubState.Running, "good"],
		[ServiceStatus.Failed, ServiceSubState.Failed, "bad"],
		[ServiceStatus.Activating, ServiceSubState.Running, "warn"],
		[ServiceStatus.Inactive, ServiceSubState.Dead, "muted"],
	] as const)("state %d with sub %d maps to %s", (state, sub, expected) => {
		expect(serviceLiveStatus({ state, sub })).toBe(expected)
	})
})

describe("monitor live status", () => {
	test("maps enabled and results", () => {
		expect(monitorLiveStatus({ enabled: true, res: 12000, loss1h: 0 })).toBe("good")
		expect(monitorLiveStatus({ enabled: false, res: 12000, loss1h: 0 })).toBe("muted")
		expect(monitorLiveStatus({ enabled: true, res: 12000, loss1h: 100 })).toBe("bad")
		expect(monitorLiveStatus({ enabled: true, res: 12000, loss1h: 5 })).toBe("good")
		expect(monitorLiveStatus({ enabled: true, res: 0, loss1h: 0 })).toBe("bad")
	})

	test("reflects owning system status", () => {
		expect(monitorLiveStatus({ enabled: true, res: 12000, loss1h: 0 }, "down")).toBe("bad")
		expect(monitorLiveStatus({ enabled: true, res: 12000, loss1h: 0 }, "paused")).toBe("muted")
	})
})

describe("metric formatting", () => {
	test("formats system CPU and RAM percentages", () => {
		expect(formatSystemMetric({ cpu: 12.4, mp: 43.2 })).toBe("12% CPU · 43% RAM")
	})

	test("formats container metrics", () => {
		expect(formatContainerMetric({ cpu: 0.42, memory: 128 })).toBe("0.4% CPU · 128 MB")
		expect(formatContainerMetric({ cpu: 12.34, memory: 1536 })).toBe("12.3% CPU · 1.5 GB")
	})

	test("formats service metrics from byte memory", () => {
		expect(formatServiceMetric({ cpu: 0, memory: 67_108_864 })).toBe("0.0% CPU · 64.0 MB")
		expect(formatServiceMetric({ cpu: 0, memory: 64 })).toBe("0.0% CPU · 64.0 B")
	})

	test("formats monitor metrics using loss1h", () => {
		expect(formatMonitorMetric({ res: 12000, loss1h: 0 })).toBe(`${formatMicroseconds(12000)} · 0% loss`)
		expect(formatMonitorMetric({ res: 12000, loss1h: 5 })).toBe(`${formatMicroseconds(12000)} · 5% loss`)
		expect(formatMonitorMetric({ res: Number.NaN, loss1h: 0 })).toBe("- · 0% loss")
	})

	test("avoids NaN for missing metric values", () => {
		expect(formatSystemMetric({ cpu: Number.NaN, mp: Number.NaN })).not.toContain("NaN")
		expect(formatContainerMetric({ cpu: Number.NaN, memory: Number.NaN })).not.toContain("NaN")
		expect(formatServiceMetric({ cpu: Number.NaN, memory: Number.NaN })).not.toContain("NaN")
		expect(formatMonitorMetric({ res: Number.NaN, loss1h: Number.NaN })).not.toContain("NaN")
	})
})

describe("status presentation maps", () => {
	const statuses: LiveStatus[] = ["good", "warn", "bad", "muted", "unknown", "static"]

	test("defines a dot class for every status", () => {
		for (const status of statuses) {
			expect(STATUS_DOT_CLASS[status]).toBeTruthy()
		}
	})

	test("defines a label for every status", () => {
		for (const status of statuses) {
			expect(LIVE_STATUS_LABELS[status]).toBeTruthy()
		}
	})
})
