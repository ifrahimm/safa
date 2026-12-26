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
const { formatMicroseconds } = await import("../src/lib/utils")
const { resolveBinding } = await import("../src/features/live/bindings")
type LiveSnapshot = import("../src/features/live/bindings").LiveSnapshot

const system = (id: string, name: string, status: SystemRecord["status"], cpu = 12.4, mp = 43.2) =>
	({ id, name, status, info: { cpu, mp } }) as unknown as SystemRecord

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
		memory: 67_108_864,
		...overrides,
	}) as unknown as SystemdRecord

const monitor = (id: string, systemId: string, overrides: Partial<NetworkMonitorRecord> = {}) =>
	({
		id,
		system: systemId,
		name: "",
		target: "example.com",
		protocol: "http",
		enabled: true,
		res: 12000,
		loss1h: 0,
		...overrides,
	}) as unknown as NetworkMonitorRecord

const snapshot: LiveSnapshot = {
	systems: {
		"sys-1": system("sys-1", "Megumi", "up", 12.4, 43.2),
		"sys-2": system("sys-2", "Gojo", "down", 4, 80),
		"sys-3": system("sys-3", "Sukuna", "paused", 0, 20),
	},
	containers: [
		container("sys-1", "nginx"),
		container("sys-2", "nginx", { health: ContainerHealth.Unhealthy }),
		container("sys-3", "paused-one", {
			status: "Exited (0) 3 seconds ago",
		}),
	],
	services: [
		service("sys-1", "nginx.service"),
		service("sys-2", "nginx.service", {
			state: ServiceStatus.Failed,
			sub: ServiceSubState.Failed,
		}),
	],
	monitors: [monitor("mon-1", "sys-1"), monitor("mon-down", "sys-2"), monitor("mon-paused", "sys-3")],
}

describe("resolveBinding", () => {
	test("treats an undefined binding as static and resolved", () => {
		expect(resolveBinding(undefined, snapshot)).toEqual({ status: "static", resolved: true })
	})

	test("resolves a system by id with metric and detail", () => {
		const result = resolveBinding({ kind: "system", systemId: "sys-1" }, snapshot)
		expect(result).toMatchObject({
			status: "good",
			resolved: true,
			metric: "12% CPU · 43% RAM",
		})
		expect(typeof result.detail).toBe("string")
	})

	test("returns unresolved unknown for a missing system", () => {
		expect(resolveBinding({ kind: "system", systemId: "gone" }, snapshot)).toEqual({
			status: "unknown",
			resolved: false,
		})
	})

	test("does not resolve inherited object keys as systems", () => {
		for (const systemId of ["constructor", "toString", "__proto__"]) {
			expect(resolveBinding({ kind: "system", systemId }, snapshot)).toEqual({
				status: "unknown",
				resolved: false,
			})
		}
	})

	test("resolves a container by system and name", () => {
		const result = resolveBinding({ kind: "container", systemId: "sys-1", containerName: "nginx" }, snapshot)
		expect(result).toMatchObject({
			status: "good",
			resolved: true,
			metric: "0.4% CPU · 128 MB",
		})
		expect(typeof result.detail).toBe("string")
	})

	test("scopes identical container names to their own system", () => {
		const result = resolveBinding({ kind: "container", systemId: "sys-2", containerName: "nginx" }, snapshot)
		expect(result).toMatchObject({
			status: "bad",
			resolved: true,
		})
	})

	test("does not return a stale container after rename or recreate", () => {
		expect(resolveBinding({ kind: "container", systemId: "sys-1", containerName: "recreated" }, snapshot)).toEqual({
			status: "unknown",
			resolved: false,
		})
	})

	test("resolves a service by system and name with metric", () => {
		const result = resolveBinding({ kind: "service", systemId: "sys-1", serviceName: "nginx.service" }, snapshot)
		expect(result).toMatchObject({
			status: "good",
			resolved: true,
			metric: "0.2% CPU · 64.0 MB",
		})
		expect(typeof result.detail).toBe("string")
	})

	test("returns unresolved unknown for a missing service", () => {
		expect(resolveBinding({ kind: "service", systemId: "sys-1", serviceName: "missing.service" }, snapshot)).toEqual({
			status: "unknown",
			resolved: false,
		})
	})

	test("resolves a monitor by id using the owning system status", () => {
		const healthy = resolveBinding({ kind: "monitor", monitorId: "mon-1" }, snapshot)
		expect(healthy).toMatchObject({
			status: "good",
			resolved: true,
			metric: `${formatMicroseconds(12000)} · 0% loss`,
		})
		expect(typeof healthy.detail).toBe("string")

		expect(resolveBinding({ kind: "monitor", monitorId: "mon-down" }, snapshot)).toMatchObject({
			status: "bad",
			resolved: true,
		})
		expect(resolveBinding({ kind: "monitor", monitorId: "mon-paused" }, snapshot)).toMatchObject({
			status: "muted",
			resolved: true,
		})
	})

	test("returns unresolved unknown for a missing monitor", () => {
		expect(resolveBinding({ kind: "monitor", monitorId: "gone" }, snapshot)).toEqual({
			status: "unknown",
			resolved: false,
		})
	})

	test("returns unresolved unknown when the monitor's owning system is missing or inherited", () => {
		const ownerless: LiveSnapshot = {
			...snapshot,
			monitors: [
				...snapshot.monitors,
				monitor("mon-missing-owner", "sys-missing"),
				monitor("mon-inherited-owner", "constructor"),
			],
		}
		expect(resolveBinding({ kind: "monitor", monitorId: "mon-missing-owner" }, ownerless)).toEqual({
			status: "unknown",
			resolved: false,
		})
		expect(resolveBinding({ kind: "monitor", monitorId: "mon-inherited-owner" }, ownerless)).toEqual({
			status: "unknown",
			resolved: false,
		})
	})
})
