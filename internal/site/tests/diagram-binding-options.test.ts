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
const { containerBindingOptions, monitorBindingOptions, serviceBindingOptions, systemBindingOptions } = await import(
	"../src/features/diagrams/binding-options"
)
type LiveSnapshot = import("../src/features/live/bindings").LiveSnapshot

const system = (id: string, name: string, overrides: Partial<SystemRecord> = {}) =>
	({ id, name, status: "up", info: { cpu: 1, mp: 2 }, ...overrides }) as unknown as SystemRecord

const container = (systemId: string, name: string, overrides: Partial<ContainerRecord> = {}) =>
	({
		id: `${systemId}-${name}`,
		system: systemId,
		name,
		image: "nginx:latest",
		health: ContainerHealth.None,
		status: "Up 2 hours",
		cpu: 0.42,
		memory: 128,
		...overrides,
	}) as unknown as ContainerRecord

const service = (systemId: string, name: string, overrides: Partial<SystemdRecord> = {}) =>
	({
		id: `${systemId}-${name}`,
		system: systemId,
		name,
		state: ServiceStatus.Active,
		sub: ServiceSubState.Running,
		cpu: 0.2,
		memory: 64 * 1024 * 1024,
		...overrides,
	}) as unknown as SystemdRecord

const monitor = (id: string, overrides: Partial<NetworkMonitorRecord> = {}) =>
	({
		id,
		system: "sys-1",
		name: "",
		target: "example.com",
		protocol: "http",
		port: 0,
		server: "",
		skipTlsVerify: false,
		ipVersion: 0,
		statusCodes: "",
		res: 12000,
		resMin1h: 12000,
		resMax1h: 12000,
		resAvg1h: 12000,
		loss: 0,
		loss1h: 0,
		interval: 60,
		enabled: true,
		updated: "",
		...overrides,
	}) as unknown as NetworkMonitorRecord

const snapshot: LiveSnapshot = {
	systems: {
		"sys-2": system("sys-2", "Gojo"),
		"sys-1": system("sys-1", "Megumi"),
		"sys-3": system("sys-3", "Sukuna"),
	},
	containers: [
		container("sys-1", "redis"),
		container("sys-1", "nginx"),
		container("sys-2", "nginx"),
		container("sys-2", "postgres"),
		container("sys-3", "api"),
	],
	services: [
		service("sys-1", "postgresql.service"),
		service("sys-1", "nginx.service"),
		service("sys-2", "nginx.service"),
		service("sys-2", "docker.service"),
	],
	monitors: [
		monitor("mon-c", { name: "Status page", target: "status.example.com" }),
		monitor("mon-a", { name: "", target: "https://example.com" }),
		monitor("mon-b", { name: "DNS", target: "1.1.1.1", enabled: false }),
	],
}

const emptySnapshot: LiveSnapshot = {
	systems: {},
	containers: [],
	services: [],
	monitors: [],
}

describe("systemBindingOptions", () => {
	test("sorts systems by name and binds systemId", () => {
		const options = systemBindingOptions(snapshot)
		expect(options).toEqual([
			{ value: { kind: "system", systemId: "sys-2" }, label: "Gojo" },
			{ value: { kind: "system", systemId: "sys-1" }, label: "Megumi" },
			{ value: { kind: "system", systemId: "sys-3" }, label: "Sukuna" },
		])
	})

	test("returns empty array for an empty snapshot", () => {
		expect(systemBindingOptions(emptySnapshot)).toEqual([])
	})
})

describe("containerBindingOptions", () => {
	test("filters strictly by systemId, sorts by name, and binds container fields", () => {
		const megumi = containerBindingOptions(snapshot, "sys-1")
		expect(megumi).toEqual([
			{
				value: { kind: "container", systemId: "sys-1", containerName: "nginx" },
				label: "nginx",
			},
			{
				value: { kind: "container", systemId: "sys-1", containerName: "redis" },
				label: "redis",
			},
		])
		expect(megumi.some((option) => option.label === "postgres")).toBe(false)

		const gojo = containerBindingOptions(snapshot, "sys-2")
		expect(gojo.map((option) => option.label)).toEqual(["nginx", "postgres"])
		expect(gojo).toEqual([
			{
				value: { kind: "container", systemId: "sys-2", containerName: "nginx" },
				label: "nginx",
			},
			{
				value: { kind: "container", systemId: "sys-2", containerName: "postgres" },
				label: "postgres",
			},
		])
	})

	test("duplicate names on another system never appear", () => {
		const options = containerBindingOptions(snapshot, "sys-1")
		expect(options.filter((option) => option.label === "nginx")).toHaveLength(1)
		expect(options.every((option) => option.value.kind === "container" && option.value.systemId === "sys-1")).toBe(true)
		expect(containerBindingOptions(snapshot, "sys-3")).toEqual([
			{
				value: { kind: "container", systemId: "sys-3", containerName: "api" },
				label: "api",
			},
		])
		expect(containerBindingOptions(snapshot, "missing")).toEqual([])
	})

	test("returns empty array for an empty snapshot", () => {
		expect(containerBindingOptions(emptySnapshot, "sys-1")).toEqual([])
	})
})

describe("serviceBindingOptions", () => {
	test("filters strictly by systemId, sorts by name, and binds service fields", () => {
		expect(serviceBindingOptions(snapshot, "sys-1")).toEqual([
			{
				value: { kind: "service", systemId: "sys-1", serviceName: "nginx.service" },
				label: "nginx.service",
			},
			{
				value: { kind: "service", systemId: "sys-1", serviceName: "postgresql.service" },
				label: "postgresql.service",
			},
		])
		expect(serviceBindingOptions(snapshot, "sys-2")).toEqual([
			{
				value: { kind: "service", systemId: "sys-2", serviceName: "docker.service" },
				label: "docker.service",
			},
			{
				value: { kind: "service", systemId: "sys-2", serviceName: "nginx.service" },
				label: "nginx.service",
			},
		])
	})

	test("duplicate service names on another system never appear", () => {
		const options = serviceBindingOptions(snapshot, "sys-1")
		expect(options.filter((option) => option.label === "nginx.service")).toHaveLength(1)
		expect(options.every((option) => option.value.kind === "service" && option.value.systemId === "sys-1")).toBe(true)
		expect(serviceBindingOptions(snapshot, "missing")).toEqual([])
		expect(serviceBindingOptions(emptySnapshot, "sys-1")).toEqual([])
	})
})

describe("monitorBindingOptions", () => {
	test("uses name or target as label, includes target when named, and sorts by label", () => {
		expect(monitorBindingOptions(snapshot)).toEqual([
			{
				value: { kind: "monitor", monitorId: "mon-b" },
				label: "DNS (1.1.1.1)",
			},
			{
				value: { kind: "monitor", monitorId: "mon-a" },
				label: "https://example.com",
			},
			{
				value: { kind: "monitor", monitorId: "mon-c" },
				label: "Status page (status.example.com)",
			},
		])
	})

	test("still lists disabled monitors", () => {
		const options = monitorBindingOptions(snapshot)
		expect(options.some((option) => option.value.kind === "monitor" && option.value.monitorId === "mon-b")).toBe(true)
	})

	test("returns empty array for an empty snapshot", () => {
		expect(monitorBindingOptions(emptySnapshot)).toEqual([])
	})
})
