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
const { buildMapLayout } = await import("../src/features/map/map-layout")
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
		// `ghost` is deliberately absent so its layout node resolves as unknown/unresolved.
		containers: containers.filter((c) => c.name !== "ghost"),
		services,
		monitors,
	}
	return { model, snapshot }
}

const EXPECTED_TYPES: Record<string, string> = {
	host: "mapHost",
	stack: "mapStack",
	container: "mapContainer",
	services: "mapServices",
	monitor: "mapMonitor",
}

function must<T>(value: T | undefined, message = "expected value"): T {
	if (value === undefined) throw new Error(message)
	return value
}

describe("buildMapLayout", () => {
	test("returns empty nodes and edges for an empty model", () => {
		const { model } = fixture()
		const empty = buildMapLayout({ ...model, hosts: [] }, { systems: {}, containers: [], services: [], monitors: [] })
		expect(empty).toEqual({ nodes: [], edges: [] })
	})

	test("creates deterministic unique nodes with parents before children and no edges", () => {
		const { model, snapshot } = fixture()
		const layout = buildMapLayout(model, snapshot)
		expect(layout.edges).toEqual([])

		const ids = layout.nodes.map((node) => node.id)
		expect(new Set(ids).size).toBe(ids.length)
		const index = new Map(ids.map((id, i) => [id, i]))

		for (const node of layout.nodes) {
			expect(Number.isFinite(node.position.x)).toBe(true)
			expect(Number.isFinite(node.position.y)).toBe(true)
			if (node.width !== undefined) expect(Number.isFinite(node.width)).toBe(true)
			if (node.height !== undefined) expect(Number.isFinite(node.height)).toBe(true)
			expect(EXPECTED_TYPES[node.data.kind]).toBe(node.type)
			if (node.parentId) {
				expect(index.has(node.parentId)).toBe(true)
				expect(must(index.get(node.parentId))).toBeLessThan(must(index.get(node.id)))
			}
		}

		const byKind = (kind: string) => layout.nodes.filter((node) => node.data.kind === kind)
		expect(byKind("host")).toHaveLength(2)
		expect(byKind("stack")).toHaveLength(3)
		expect(byKind("container")).toHaveLength(5)
		expect(byKind("services")).toHaveLength(2)
		expect(byKind("monitor")).toHaveLength(2)
	})

	test("builds parent chains host -> stack -> container and host -> services/monitor", () => {
		const { model, snapshot } = fixture()
		const layout = buildMapLayout(model, snapshot)
		const nodes = layout.nodes

		for (const host of model.hosts) {
			const hostNode = must(
				nodes.find((node) => node.data.kind === "host" && node.data.host?.system.id === host.system.id),
				"host node"
			)
			expect(hostNode.parentId).toBeUndefined()

			for (const stack of host.stacks) {
				const stackNode = must(
					nodes.find((node) => node.data.kind === "stack" && node.data.stack?.id === stack.id),
					"stack node"
				)
				expect(stackNode.parentId).toBe(hostNode.id)

				for (const c of stack.containers) {
					const containerNode = must(
						nodes.find((node) => node.data.kind === "container" && node.data.container?.id === c.id),
						"container node"
					)
					expect(containerNode.parentId).toBe(stackNode.id)
					expect(stackNode.parentId).toBe(hostNode.id)
				}
			}

			const servicesNodes = nodes.filter((node) => node.data.kind === "services" && node.parentId === hostNode.id)
			expect(servicesNodes).toHaveLength(1)
			expect(servicesNodes[0].data.host).toEqual(host)
			expect(servicesNodes[0].data.services).toEqual(host.services)
			expect(servicesNodes[0].data.notableServices).toEqual(host.notableServices)
			expect(must(servicesNodes[0].data.notableServices).length).toBeLessThanOrEqual(6)

			for (const m of host.monitors) {
				const monitorNode = must(
					nodes.find((node) => node.data.kind === "monitor" && node.data.monitor?.id === m.id),
					"monitor node"
				)
				expect(monitorNode.parentId).toBe(hostNode.id)
			}
		}

		// Beta has no services but still gets one services node.
		const alpha = must(
			model.hosts.find((host) => host.system.id === "sys-a"),
			"alpha host"
		)
		const beta = must(
			model.hosts.find((host) => host.system.id === "sys-b"),
			"beta host"
		)
		const alphaHost = must(
			nodes.find((node) => node.data.kind === "host" && node.data.host?.system.id === alpha.system.id),
			"alpha host node"
		)
		const betaHost = must(
			nodes.find((node) => node.data.kind === "host" && node.data.host?.system.id === beta.system.id),
			"beta host node"
		)
		const betaServices = must(
			nodes.find((node) => node.data.kind === "services" && node.parentId === betaHost.id),
			"beta services node"
		)
		expect(betaServices.data.host).toEqual(beta)
		expect(betaServices.data.host?.system.id).toBe("sys-b")
		expect(betaServices.data.services).toEqual([])
		expect(betaServices.data.notableServices).toEqual([])
		expect(alphaHost.id).not.toBe(betaHost.id)
	})

	test("services nodes carry the host data the services card and drawer need", () => {
		const { model, snapshot } = fixture()
		const layout = buildMapLayout(model, snapshot)
		for (const host of model.hosts) {
			const servicesNode = must(
				layout.nodes.find((node) => node.data.kind === "services" && node.data.host?.system.id === host.system.id),
				"services node"
			)
			expect(servicesNode.data.host).toEqual(host)
			expect(servicesNode.data.host?.system).toMatchObject({
				id: host.system.id,
				name: host.system.name,
			})
			expect(servicesNode.data.host?.services).toBe(servicesNode.data.services)
			expect(servicesNode.data.host?.notableServices).toBe(servicesNode.data.notableServices)
		}
	})

	test("positions children relative to their parent and draws hosts in columns", () => {
		const { model, snapshot } = fixture()
		const layout = buildMapLayout(model, snapshot)
		const byId = new Map(layout.nodes.map((node) => [node.id, node]))
		const hostNodes = layout.nodes.filter((node) => node.data.kind === "host")
		expect(hostNodes[0].position.x).toBeLessThan(hostNodes[1].position.x)

		for (const node of layout.nodes) {
			if (!node.parentId) continue
			const parent = must(byId.get(node.parentId), "parent node")
			expect(node.position.x).toBeGreaterThanOrEqual(0)
			expect(node.position.y).toBeGreaterThanOrEqual(0)
			expect(node.position.x).toBeLessThan(must(parent.width, "parent width"))
			expect(node.position.y).toBeLessThan(must(parent.height, "parent height"))
		}
	})

	test("resolves live state for hosts and containers, including missing and duplicate names", () => {
		const { model, snapshot } = fixture()
		const layout = buildMapLayout(model, snapshot)
		const nodes = layout.nodes

		for (const node of nodes) {
			if (node.data.kind === "host") {
				expect(node.data.live).toEqual(
					resolveBinding({ kind: "system", systemId: must(node.data.host).system.id }, snapshot)
				)
			}
			if (node.data.kind === "monitor") {
				expect(node.data.live).toEqual(
					resolveBinding({ kind: "monitor", monitorId: must(node.data.monitor).id }, snapshot)
				)
			}
			if (node.data.kind === "container") {
				const c = must(node.data.container)
				expect(node.data.live).toEqual(
					resolveBinding({ kind: "container", systemId: c.system, containerName: c.name }, snapshot)
				)
			}
		}

		const ghost = must(
			nodes.find((node) => node.data.container?.name === "ghost"),
			"ghost node"
		)
		expect(ghost.data.live).toEqual({ status: "unknown", resolved: false })

		const duplicates = nodes.filter(
			(node) => node.data.kind === "container" && node.data.container?.name === "opencode"
		)
		expect(duplicates).toHaveLength(2)
		expect(duplicates[0].id).not.toBe(duplicates[1].id)
		expect(duplicates[0].parentId).not.toBe(duplicates[1].parentId)
		expect(new Set(duplicates.map((node) => node.data.live?.status))).toEqual(new Set(["good", "bad"]))
		for (const node of duplicates) {
			expect(node.data.live?.resolved).toBe(true)
		}
	})

	test("marks all live states unknown/unresolved when the snapshot is empty", () => {
		const { model } = fixture()
		const layout = buildMapLayout(model, { systems: {}, containers: [], services: [], monitors: [] })
		for (const node of layout.nodes) {
			if (node.data.kind === "host" || node.data.kind === "container" || node.data.kind === "monitor") {
				expect(node.data.live).toEqual({ status: "unknown", resolved: false })
			}
		}
	})

	test("produces equal positions and node IDs across calls", () => {
		const { model, snapshot } = fixture()
		const first = buildMapLayout(model, snapshot)
		const second = buildMapLayout(model, snapshot)
		expect(second.nodes.map((node) => node.id)).toEqual(first.nodes.map((node) => node.id))
		expect(second.nodes.map((node) => [node.position.x, node.position.y])).toEqual(
			first.nodes.map((node) => [node.position.x, node.position.y])
		)
		expect(second.nodes.map((node) => [node.width, node.height])).toEqual(
			first.nodes.map((node) => [node.width, node.height])
		)
	})
})
