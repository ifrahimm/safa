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
type MapModelInput = import("../src/features/map/map-model").MapModelInput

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

function mainInput(): MapModelInput {
	return {
		systems: {
			"sys-gojo": system("sys-gojo", "Gojo", "up"),
			"sys-sukuna": system("sys-sukuna", "Sukuna", "down"),
			"sys-megumi": system("sys-megumi", "Megumi", "up"),
		},
		containers: [
			// Gojo: three containers in `immich`, two standalone (one unhealthy) including a duplicate name.
			container("sys-gojo", "immich-web", { stack: "immich" }),
			container("sys-gojo", "immich-ml", { stack: "immich", health: ContainerHealth.Starting }),
			container("sys-gojo", "immich-server", { stack: "immich" }),
			container("sys-gojo", "orphan-job", {
				stack: "",
				status: "Exited (1) 5 seconds ago",
			}),
			container("sys-gojo", "opencode", { stack: "" }),
			// Sukuna: two containers in `arr`; opencode is down and duplicates Gojo's container name.
			container("sys-sukuna", "prowlarr", { stack: "arr" }),
			container("sys-sukuna", "opencode", {
				stack: "arr",
				status: "Exited (1) 1 minute ago",
			}),
		],
		services: [
			service("sys-gojo", "alpha.service", { cpu: 50 }),
			service("sys-gojo", "beta.service", { cpu: 10 }),
			service("sys-gojo", "failed-high.service", {
				state: ServiceStatus.Failed,
				sub: ServiceSubState.Failed,
				cpu: 90,
			}),
			service("sys-gojo", "activating.service", { state: ServiceStatus.Activating, cpu: 5 }),
			service("sys-gojo", "inactive.service", { state: ServiceStatus.Inactive, sub: ServiceSubState.Dead }),
			service("sys-gojo", "failed-low.service", {
				state: ServiceStatus.Failed,
				sub: ServiceSubState.Failed,
				cpu: 1,
			}),
			service("sys-gojo", "gamma.service", { cpu: 30 }),
			service("sys-gojo", "delta.service", { cpu: 10 }),
		],
		monitors: [
			monitor("mon-down", "sys-gojo", {
				name: "Gojo HTTP",
				target: "gojo.lan",
				res: 0,
				loss1h: 100,
			}),
			monitor("mon-disabled", "sys-gojo", {
				name: "Old check",
				target: "old.lan",
				enabled: false,
			}),
		],
	}
}

type MapModel = ReturnType<typeof buildMapModel>

function findHost(model: MapModel, systemId: string) {
	const host = model.hosts.find((entry) => entry.system.id === systemId)
	if (!host) throw new Error(`missing host ${systemId}`)
	return host
}

const expectedTotals = {
	systems: 3,
	systemsUp: 2,
	systemsDown: 1,
	containers: 7,
	containersUnhealthy: 2,
	services: 8,
	servicesFailed: 2,
	monitors: 2,
	monitorsDown: 1,
}

describe("buildMapModel", () => {
	test("returns an empty model for empty input", () => {
		expect(buildMapModel({ systems: {}, containers: [], services: [], monitors: [] })).toEqual({
			hosts: [],
			totals: {
				systems: 0,
				systemsUp: 0,
				systemsDown: 0,
				containers: 0,
				containersUnhealthy: 0,
				services: 0,
				servicesFailed: 0,
				monitors: 0,
				monitorsDown: 0,
			},
		})
	})

	test("groups hosts in deterministic name order and sorts children", () => {
		const model = buildMapModel(mainInput())
		expect(model.hosts.map((host) => host.system.name)).toEqual(["Gojo", "Megumi", "Sukuna"])

		const gojo = findHost(model, "sys-gojo")
		expect(gojo.stacks.map((stack) => stack.name)).toEqual(["immich", "Standalone"])
		expect(gojo.stacks[0].containers.map((c) => c.name)).toEqual(["immich-ml", "immich-server", "immich-web"])
		expect(gojo.stacks[1].containers.map((c) => c.name)).toEqual(["opencode", "orphan-job"])

		const expectedServices = [
			"failed-high.service",
			"failed-low.service",
			"alpha.service",
			"gamma.service",
			"beta.service",
			"delta.service",
			"activating.service",
			"inactive.service",
		]
		expect(gojo.services.map((s) => s.name)).toEqual(expectedServices)
		expect(gojo.services).toHaveLength(8)
		expect(gojo.notableServices.map((s) => s.name)).toEqual(expectedServices.slice(0, 6))
		expect(gojo.notableServices.length).toBeLessThanOrEqual(6)
		expect(gojo.monitors.map((m) => m.id)).toEqual(["mon-down", "mon-disabled"])

		const sukuna = findHost(model, "sys-sukuna")
		expect(sukuna.stacks.map((stack) => stack.name)).toEqual(["arr"])
		expect(sukuna.stacks[0].containers.map((c) => c.name)).toEqual(["opencode", "prowlarr"])
		expect(sukuna.services).toEqual([])
		expect(sukuna.notableServices).toEqual([])
		expect(sukuna.monitors).toEqual([])

		const megumi = findHost(model, "sys-megumi")
		expect(megumi.stacks).toEqual([])
		expect(megumi.services).toEqual([])
		expect(megumi.notableServices).toEqual([])
		expect(megumi.monitors).toEqual([])
	})

	test("computes totals from unfiltered input", () => {
		const model = buildMapModel(mainInput())
		expect(model.totals).toEqual(expectedTotals)
	})

	test("excludes orphan rows from grouping and totals", () => {
		const model = buildMapModel({
			systems: { "sys-live": system("sys-live", "Live", "up") },
			containers: [
				container("sys-live", "real"),
				container("sys-ghost", "ghost", { status: "Exited (1) 1 second ago" }),
			],
			services: [
				service("sys-live", "real.service"),
				service("sys-ghost", "ghost.service", {
					state: ServiceStatus.Failed,
					sub: ServiceSubState.Failed,
				}),
			],
			monitors: [monitor("mon-real", "sys-live"), monitor("mon-ghost", "sys-ghost", { res: 0, loss1h: 100 })],
		})
		expect(model.totals).toEqual({
			systems: 1,
			systemsUp: 1,
			systemsDown: 0,
			containers: 1,
			containersUnhealthy: 0,
			services: 1,
			servicesFailed: 0,
			monitors: 1,
			monitorsDown: 0,
		})
		expect(model.hosts).toHaveLength(1)
		expect(model.hosts[0].stacks.flatMap((stack) => stack.containers).map((c) => c.name)).toEqual(["real"])
		expect(model.hosts[0].services.map((s) => s.name)).toEqual(["real.service"])
		expect(model.hosts[0].monitors.map((m) => m.id)).toEqual(["mon-real"])

		const onlyOrphans = buildMapModel({
			systems: {},
			containers: [container("sys-ghost", "ghost")],
			services: [service("sys-ghost", "ghost.service")],
			monitors: [monitor("mon-ghost", "sys-ghost")],
		})
		expect(onlyOrphans.hosts).toEqual([])
		expect(onlyOrphans.totals).toEqual({
			systems: 0,
			systemsUp: 0,
			systemsDown: 0,
			containers: 0,
			containersUnhealthy: 0,
			services: 0,
			servicesFailed: 0,
			monitors: 0,
			monitorsDown: 0,
		})
	})

	test("counts only bad and warn statuses as host problems", () => {
		const model = buildMapModel(mainInput())
		const problems = Object.fromEntries(model.hosts.map((host) => [host.system.id, host.problems]))
		// Gojo: starting container + exited container + 2 failed services + activating service + down monitor.
		// Sukuna: down system + exited duplicate container. Megumi: nothing.
		expect(problems).toEqual({ "sys-gojo": 6, "sys-megumi": 0, "sys-sukuna": 2 })
	})

	test("does not count paused systems, disabled monitors, or muted services as problems", () => {
		const model = buildMapModel({
			systems: { "sys-paused": system("sys-paused", "Paused", "paused") },
			containers: [],
			services: [service("sys-paused", "idle.service", { state: ServiceStatus.Inactive, sub: ServiceSubState.Dead })],
			monitors: [monitor("mon-off", "sys-paused", { enabled: false })],
		})
		expect(model.totals).toMatchObject({
			systems: 1,
			systemsUp: 0,
			systemsDown: 0,
			monitors: 1,
			monitorsDown: 0,
		})
		expect(model.hosts[0].problems).toBe(0)
	})

	test("counts pending systems and their monitors as warnings, not down", () => {
		const model = buildMapModel({
			systems: { "sys-pending": system("sys-pending", "Pending", "pending") },
			containers: [],
			services: [],
			monitors: [monitor("mon-pending", "sys-pending")],
		})
		expect(model.totals).toMatchObject({ systemsUp: 0, systemsDown: 0, monitorsDown: 0 })
		// Pending system + enabled monitor on pending system.
		expect(model.hosts[0].problems).toBe(2)
	})

	test("sorts named stacks alphabetically with Standalone last", () => {
		const model = buildMapModel({
			systems: { "sys-1": system("sys-1", "Host", "up") },
			containers: [
				container("sys-1", "z", { stack: "zeta" }),
				container("sys-1", "solo", { stack: "" }),
				container("sys-1", "a", { stack: "alpha" }),
				container("sys-1", "m", { stack: "middle" }),
			],
			services: [],
			monitors: [],
		})
		expect(model.hosts[0].stacks.map((stack) => stack.name)).toEqual(["alpha", "middle", "zeta", "Standalone"])
		expect(model.hosts[0].stacks[3].containers.map((c) => c.name)).toEqual(["solo"])
	})

	test("keeps duplicate container names under their own hosts", () => {
		const model = buildMapModel(mainInput())
		const gojo = findHost(model, "sys-gojo")
		const sukuna = findHost(model, "sys-sukuna")
		const gojoMatch = gojo.stacks.flatMap((stack) => stack.containers).find((c) => c.name === "opencode")
		const sukunaMatch = sukuna.stacks.flatMap((stack) => stack.containers).find((c) => c.name === "opencode")
		expect(gojoMatch).toMatchObject({ system: "sys-gojo", name: "opencode" })
		expect(sukunaMatch).toMatchObject({ system: "sys-sukuna", name: "opencode" })
	})

	test("systemId filter narrows hosts but not totals", () => {
		const base = buildMapModel(mainInput())
		const model = buildMapModel({ ...mainInput(), systemId: "sys-megumi" })
		expect(model.hosts.map((host) => host.system.id)).toEqual(["sys-megumi"])
		expect(model.hosts[0].stacks).toEqual([])
		expect(model.totals).toEqual(base.totals)

		expect(buildMapModel({ ...mainInput(), systemId: "missing" }).hosts).toEqual([])
		expect(model.totals).toEqual(base.totals)
	})

	test("query matching a system keeps its children", () => {
		const model = buildMapModel({ ...mainInput(), query: "gojo" })
		expect(model.hosts.map((host) => host.system.id)).toEqual(["sys-gojo"])
		const gojo = model.hosts[0]
		expect(gojo.stacks.map((stack) => stack.name)).toEqual(["immich", "Standalone"])
		expect(gojo.stacks.flatMap((stack) => stack.containers)).toHaveLength(5)
		expect(gojo.services).toHaveLength(8)
		expect(gojo.monitors).toHaveLength(2)
		expect(gojo.problems).toBe(6)
	})

	test("query prunes nonmatching children when the host itself does not match", () => {
		const base = buildMapModel(mainInput())
		const model = buildMapModel({ ...mainInput(), query: "opencode" })
		expect(model.hosts.map((host) => host.system.id)).toEqual(["sys-gojo", "sys-sukuna"])
		expect(model.totals).toEqual(base.totals)

		const gojo = findHost(model, "sys-gojo")
		expect(gojo.stacks).toHaveLength(1)
		expect(gojo.stacks[0].name).toBe("Standalone")
		expect(gojo.stacks[0].containers.map((c) => c.name)).toEqual(["opencode"])
		expect(gojo.services).toEqual([])
		expect(gojo.monitors).toEqual([])
		expect(gojo.problems).toBe(0)

		const sukuna = findHost(model, "sys-sukuna")
		expect(sukuna.stacks).toHaveLength(1)
		expect(sukuna.stacks[0].name).toBe("arr")
		expect(sukuna.stacks[0].containers.map((c) => c.name)).toEqual(["opencode"])
		expect(sukuna.problems).toBe(2)
	})

	test("query matches stack, service, and monitor target names case-insensitively", () => {
		const stackModel = buildMapModel({ ...mainInput(), query: "IMMICH" })
		expect(stackModel.hosts.map((host) => host.system.id)).toEqual(["sys-gojo"])
		expect(stackModel.hosts[0].stacks.map((stack) => stack.name)).toEqual(["immich"])
		expect(stackModel.hosts[0].stacks[0].containers).toHaveLength(3)
		expect(stackModel.hosts[0].services).toEqual([])
		expect(stackModel.hosts[0].monitors).toEqual([])

		const serviceModel = buildMapModel({ ...mainInput(), query: "GAMMA" })
		expect(serviceModel.hosts.map((host) => host.system.id)).toEqual(["sys-gojo"])
		expect(serviceModel.hosts[0].stacks).toEqual([])
		expect(serviceModel.hosts[0].services.map((s) => s.name)).toEqual(["gamma.service"])
		expect(serviceModel.hosts[0].notableServices.map((s) => s.name)).toEqual(["gamma.service"])
		expect(serviceModel.hosts[0].monitors).toEqual([])

		const monitorModel = buildMapModel({ ...mainInput(), query: "gojo.lan" })
		expect(monitorModel.hosts.map((host) => host.system.id)).toEqual(["sys-gojo"])
		expect(monitorModel.hosts[0].stacks).toEqual([])
		expect(monitorModel.hosts[0].services).toEqual([])
		expect(monitorModel.hosts[0].monitors.map((m) => m.id)).toEqual(["mon-down"])
		expect(monitorModel.hosts[0].problems).toBe(1)
	})

	test("query with no matches returns no hosts and whitespace is ignored", () => {
		const base = buildMapModel(mainInput())
		const noMatch = buildMapModel({ ...mainInput(), query: "nothing-matches" })
		expect(noMatch.hosts).toEqual([])
		expect(noMatch.totals).toEqual(base.totals)

		const whitespace = buildMapModel({ ...mainInput(), query: "   " })
		expect(whitespace).toEqual(base)
	})

	test("problemsOnly keeps problem items and drops healthy-only hosts, stacks, and children", () => {
		const base = buildMapModel(mainInput())
		const model = buildMapModel({ ...mainInput(), problemsOnly: true })
		expect(model.totals).toEqual(base.totals)
		expect(model.hosts.map((host) => host.system.id)).toEqual(["sys-gojo", "sys-sukuna"])

		const gojo = findHost(model, "sys-gojo")
		expect(gojo.stacks.map((stack) => stack.name)).toEqual(["immich", "Standalone"])
		expect(gojo.stacks[0].containers.map((c) => c.name)).toEqual(["immich-ml"])
		expect(gojo.stacks[1].containers.map((c) => c.name)).toEqual(["orphan-job"])
		expect(gojo.services.map((s) => s.name)).toEqual([
			"failed-high.service",
			"failed-low.service",
			"activating.service",
		])
		expect(gojo.notableServices.map((s) => s.name)).toEqual(gojo.services.map((s) => s.name))
		expect(gojo.monitors.map((m) => m.id)).toEqual(["mon-down"])
		expect(gojo.problems).toBe(6)

		const sukuna = findHost(model, "sys-sukuna")
		expect(sukuna.stacks.map((stack) => stack.name)).toEqual(["arr"])
		expect(sukuna.stacks[0].containers.map((c) => c.name)).toEqual(["opencode"])
		expect(sukuna.services).toEqual([])
		expect(sukuna.monitors).toEqual([])
		expect(sukuna.problems).toBe(2)
	})

	test("problemsOnly returns no hosts when nothing is wrong", () => {
		const input: MapModelInput = {
			systems: { "sys-1": system("sys-1", "Healthy", "up") },
			containers: [container("sys-1", "web")],
			services: [service("sys-1", "web.service")],
			monitors: [monitor("mon-1", "sys-1")],
			problemsOnly: true,
		}
		expect(buildMapModel(input).hosts).toEqual([])
	})

	test("sorts monitors deterministically by name, target, or id with id tie-breaker", () => {
		const systems = { "sys-1": system("sys-1", "Host", "up") }
		const monitors = [
			monitor("zeta-mon", "sys-1", { name: "zeta", target: "z.example" }),
			monitor("beta-mon", "sys-1", { name: "", target: "beta.example" }),
			monitor("alpha-2", "sys-1", { name: "alpha", target: "a.example" }),
			monitor("alpha-1", "sys-1", { name: "alpha", target: "a.example" }),
			monitor("mid-b", "sys-1", { name: "", target: "" }),
			monitor("mid-a", "sys-1", { name: "", target: "" }),
		]
		const expected = ["alpha-1", "alpha-2", "beta-mon", "mid-a", "mid-b", "zeta-mon"]
		const forward = buildMapModel({ systems, containers: [], services: [], monitors })
		const reversed = buildMapModel({ systems, containers: [], services: [], monitors: [...monitors].reverse() })
		expect(forward.hosts[0].monitors.map((entry) => entry.id)).toEqual(expected)
		expect(reversed.hosts[0].monitors.map((entry) => entry.id)).toEqual(expected)
	})

	test("combines systemId and query filters", () => {
		const model = buildMapModel({ ...mainInput(), systemId: "sys-gojo", query: "gamma" })
		expect(model.hosts.map((host) => host.system.id)).toEqual(["sys-gojo"])
		expect(model.hosts[0].services.map((s) => s.name)).toEqual(["gamma.service"])

		const noMatch = buildMapModel({ ...mainInput(), systemId: "sys-sukuna", query: "gamma" })
		expect(noMatch.hosts).toEqual([])
	})
})
