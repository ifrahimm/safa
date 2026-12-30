import { describe, expect, mock, test } from "bun:test"
import type { ContainerRecord, NetworkMonitorRecord, SystemRecord, SystemdRecord } from "../src/types"

mock.module("@lingui/core/macro", () => ({
	t: (strings: string | TemplateStringsArray) => (typeof strings === "string" ? strings : (strings?.[0] ?? "")),
	plural: (_count: number, forms: { other?: string }) => forms.other ?? "",
}))
mock.module("@lingui/react/macro", () => ({
	Trans: ({ children }: { children?: unknown }) => children,
	useLingui: () => ({ t: (value: string) => value }),
}))

const { ContainerHealth, ServiceStatus, ServiceSubState } = await import("../src/lib/enums")
const { buildMapModel } = await import("../src/features/map/map-model")
const {
	buildMapView,
	mapContainerAriaLabel,
	mapHostActionAriaLabel,
	mapHostAriaLabel,
	mapMonitorAriaLabel,
	mapServiceRowAriaLabel,
	mapServicesFooterAriaLabel,
	mapServicesHeaderAriaLabel,
} = await import("../src/features/map/map-view")
const { resolveBinding } = await import("../src/features/live/bindings")
type LiveSnapshot = import("../src/features/live/bindings").LiveSnapshot

const system = (id: string, name: string, status: SystemRecord["status"]): SystemRecord =>
	({
		id,
		name,
		host: `${name.toLowerCase()}.lan`,
		status,
		info: { cpu: 12, mp: 34 },
	}) as unknown as SystemRecord

const container = (systemId: string, name: string, overrides: Partial<ContainerRecord> = {}): ContainerRecord =>
	({
		id: `${systemId}-${name}`,
		system: systemId,
		name,
		image: "nginx:latest",
		ports: "",
		health: ContainerHealth.None,
		status: "Up 2 hours",
		cpu: 0.5,
		memory: 128,
		net: 0,
		updated: 1,
		...overrides,
	}) as unknown as ContainerRecord

const service = (systemId: string, name: string, overrides: Partial<SystemdRecord> = {}): SystemdRecord =>
	({
		id: `${systemId}-${name}`,
		system: systemId,
		name,
		state: ServiceStatus.Active,
		sub: ServiceSubState.Running,
		cpu: 0,
		cpuPeak: 0,
		memory: 64,
		memPeak: 64,
		updated: 1,
		...overrides,
	}) as unknown as SystemdRecord

const monitor = (id: string, systemId: string, overrides: Partial<NetworkMonitorRecord> = {}): NetworkMonitorRecord =>
	({
		id,
		system: systemId,
		name: "",
		target: "example.com",
		protocol: "http",
		port: 443,
		server: "",
		skipTlsVerify: false,
		ipVersion: 0,
		statusCodes: "",
		res: 12000,
		resMin1h: 12000,
		resMax1h: 12000,
		resAvg1h: 12000,
		loss1h: 0,
		interval: 60,
		enabled: true,
		updated: "",
		...overrides,
	}) as unknown as NetworkMonitorRecord

function fixture() {
	const systems = {
		"sys-a": system("sys-a", "Alpha", "up"),
		"sys-b": system("sys-b", "Beta", "down"),
	}
	const containers = [
		container("sys-a", "nginx", { stack: "web" }),
		container("sys-a", "worker", { stack: "web", health: ContainerHealth.Starting }),
		container("sys-a", "opencode", { stack: "" }),
		container("sys-a", "ghost", { stack: "" }),
		container("sys-b", "opencode", {
			stack: "arr",
			status: "Exited (1) 1 minute ago",
		}),
	]
	const services = [
		service("sys-a", "nginx.service", { cpu: 2 }),
		service("sys-a", "worker.service", {
			state: ServiceStatus.Failed,
			sub: ServiceSubState.Failed,
			cpu: 1,
		}),
	]
	const monitors = [monitor("mon-a", "sys-a", { name: "Alpha HTTP" }), monitor("mon-b", "sys-b", { name: "Beta HTTP" })]
	const model = buildMapModel({ systems, containers, services, monitors })
	const snapshot: LiveSnapshot = {
		systems,
		// `ghost` is deliberately absent so its view resolves as unknown/unresolved.
		containers: containers.filter((c) => c.name !== "ghost"),
		services,
		monitors,
	}
	return { model, snapshot }
}

describe("buildMapView", () => {
	test("returns an empty view for an empty model", () => {
		const { model } = fixture()
		expect(buildMapView({ ...model, hosts: [] }, { systems: {}, containers: [], services: [], monitors: [] })).toEqual(
			[]
		)
	})

	test("keeps host/stack order and resolves live state for hosts, containers, and monitors", () => {
		const { model, snapshot } = fixture()
		const view = buildMapView(model, snapshot)
		expect(view.map((host) => host.group.system.name)).toEqual(["Alpha", "Beta"])
		expect(view[0].stacks.map((stack) => stack.name)).toEqual(["web", "Standalone"])
		expect(view[0].stacks[0].containers.map((entry) => entry.container.name)).toEqual(["nginx", "worker"])

		for (const host of view) {
			const systemId = host.group.system.id
			expect(host.live).toEqual(resolveBinding({ kind: "system", systemId }, snapshot))
			for (const stack of host.stacks) {
				for (const entry of stack.containers) {
					expect(entry.live).toEqual(
						resolveBinding({ kind: "container", systemId, containerName: entry.container.name }, snapshot)
					)
				}
			}
			for (const entry of host.monitors) {
				expect(entry.live).toEqual(resolveBinding({ kind: "monitor", monitorId: entry.monitor.id }, snapshot))
			}
		}
	})

	test("marks missing container bindings unresolved and preserves duplicate names across hosts", () => {
		const { model, snapshot } = fixture()
		const view = buildMapView(model, snapshot)
		const ghost = view[0].stacks[1].containers.find((entry) => entry.container.name === "ghost")
		expect(ghost?.live).toEqual({ status: "unknown", resolved: false })

		const duplicates = view.flatMap((host) =>
			host.stacks.flatMap((stack) => stack.containers.filter((entry) => entry.container.name === "opencode"))
		)
		expect(duplicates).toHaveLength(2)
		expect(new Set(duplicates.map((entry) => entry.live.status))).toEqual(new Set(["good", "bad"]))
		for (const entry of duplicates) expect(entry.live.resolved).toBe(true)
	})

	test("marks all bound live states unknown when the snapshot is empty", () => {
		const { model } = fixture()
		const view = buildMapView(model, { systems: {}, containers: [], services: [], monitors: [] })
		for (const host of view) {
			expect(host.live).toEqual({ status: "unknown", resolved: false })
			for (const stack of host.stacks) {
				for (const entry of stack.containers) {
					expect(entry.live).toEqual({ status: "unknown", resolved: false })
				}
			}
			for (const entry of host.monitors) {
				expect(entry.live).toEqual({ status: "unknown", resolved: false })
			}
		}
	})

	test("returns deterministic views across calls", () => {
		const { model, snapshot } = fixture()
		const first = buildMapView(model, snapshot)
		const second = buildMapView(model, snapshot)
		expect(second).toEqual(first)
	})

	test("builds descriptive, unique accessible labels for all Map controls", () => {
		const { model, snapshot } = fixture()
		const view = buildMapView(model, snapshot)
		const alpha = view[0]

		const hostLabel = mapHostAriaLabel(alpha)
		expect(hostLabel).toContain("Alpha")
		expect(hostLabel).toContain("Good")
		expect(hostLabel).toContain("12% CPU · 34% RAM")
		expect(hostLabel).toContain("2 issues")
		expect(mapHostActionAriaLabel(alpha)).toBe("Open Alpha metrics")

		const nginx = alpha.stacks[0].containers.find((entry) => entry.container.name === "nginx")
		const worker = alpha.stacks[0].containers.find((entry) => entry.container.name === "worker")
		const ghost = alpha.stacks[1].containers.find((entry) => entry.container.name === "ghost")
		expect(mapContainerAriaLabel(nginx!)).toContain("Open container nginx, Good")
		expect(mapContainerAriaLabel(worker!)).toContain("Open container worker, Warning")
		expect(mapContainerAriaLabel(ghost!)).toContain("Open container ghost, Unknown")

		expect(mapMonitorAriaLabel(alpha.monitors[0])).toContain("Open monitor Alpha HTTP, Good")
		expect(mapServicesHeaderAriaLabel(alpha)).toBe("Open all 2 services for Alpha")
		expect(mapServicesFooterAriaLabel(alpha)).toBe("View all 2 services for Alpha")

		const serviceLabels = alpha.group.services.map((service) => mapServiceRowAriaLabel(alpha, service))
		expect(new Set(serviceLabels).size).toBe(serviceLabels.length)
		expect(serviceLabels[0]).toContain("worker.service")
		expect(serviceLabels[0]).toContain("Failed")
		expect(serviceLabels[0]).not.toBe(mapServicesHeaderAriaLabel(alpha))
	})
})
