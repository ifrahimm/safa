import { beforeEach, describe, expect, mock, test } from "bun:test"
import type { ContainerRecord, SystemRecord, SystemdRecord } from "../src/types"

const subscribe = mock((_topic: string, _callback: (payload: unknown) => void, _options?: unknown) =>
	Promise.resolve(mock(() => {}))
)

mock.module("@/lib/api", () => ({
	pb: { authStore: { isValid: false, record: null }, realtime: { subscribe } },
	queueUserSettings: mock(),
}))

const {
	$liveSystemData,
	$liveSystems,
	LIVE_STALE_AFTER_MS,
	applyLivePayload,
	mergeLiveContainers,
	mergeLiveServices,
	mergeLiveSystem,
	pruneStaleLiveData,
	startLiveStream,
	stopLiveStream,
} = await import("../src/features/live/live-stream")
const { $allSystemsById } = await import("../src/lib/stores")
const { $router } = await import("../src/components/router")

const system = (overrides: Partial<SystemRecord> = {}): SystemRecord =>
	({
		id: "sys-1",
		name: "Alpha",
		host: "alpha.lan",
		status: "up",
		info: { cpu: 10, mp: 20, h: "alpha", c: 4, m: "cpu", u: 100, dp: 30, b: 0, v: "0.21.2" },
		...overrides,
	}) as unknown as SystemRecord

const container = (systemId: string, name: string, overrides: Partial<ContainerRecord> = {}): ContainerRecord =>
	({
		id: `${systemId}:${name}`,
		system: systemId,
		name,
		image: "nginx:latest",
		ports: "",
		stack: "",
		health: 0,
		status: "Up 2 hours",
		cpu: 1,
		memory: 128,
		net: 0,
		updated: Date.now(),
		...overrides,
	}) as unknown as ContainerRecord

const service = (systemId: string, name: string, overrides: Partial<SystemdRecord> = {}): SystemdRecord =>
	({
		id: `${systemId}:${name}`,
		system: systemId,
		name,
		state: 0,
		sub: 1,
		cpu: 0,
		cpuPeak: 0,
		memory: 1024,
		memPeak: 2048,
		updated: Date.now(),
		...overrides,
	}) as unknown as SystemdRecord

describe("mergeLiveSystem", () => {
	test("overlays live info on an active system", () => {
		const base = system({ status: "up", info: { ...system().info, cpu: 10, mp: 20 } })
		const merged = mergeLiveSystem(base, { info: { cpu: 42, mp: 55 }, receivedAt: 1000 }, 1500)
		expect(merged.status).toBe("up")
		expect(merged.info).toMatchObject({ cpu: 42, mp: 55, h: "alpha" })
	})

	test("ignores stale overlays and never overrides down or paused systems", () => {
		const base = system({ status: "up" })
		expect(mergeLiveSystem(base, { info: { cpu: 42 }, receivedAt: 1000 }, 1000 + LIVE_STALE_AFTER_MS + 1)).toBe(base)
		const down = system({ status: "down" })
		expect(mergeLiveSystem(down, { info: { cpu: 42 }, receivedAt: 1000 }, 1500)).toBe(down)
		const paused = system({ status: "paused" })
		expect(mergeLiveSystem(paused, { info: { cpu: 42 }, receivedAt: 1000 }, 1500)).toBe(paused)
	})
})

describe("live snapshot overlays", () => {
	beforeEach(() => {
		$liveSystems.set({})
		$liveSystemData.set({})
	})

	test("applyLivePayload normalizes and stores live system/container/service state", () => {
		const now = 50_000
		const liveService = service("sys-1", "nginx.service", { memory: 2048 })
		delete (liveService as { updated?: number }).updated
		applyLivePayload(
			"sys-1",
			{
				info: { cpu: 33, mp: 44 },
				containers: [container("sys-1", "nginx", { cpu: 7, updated: 49_000 })],
				services: [liveService],
			},
			now
		)
		expect($liveSystems.get()["sys-1"]).toEqual({ info: { cpu: 33, mp: 44 }, receivedAt: now })
		expect($liveSystemData.get()["sys-1"].containers?.[0]).toMatchObject({
			name: "nginx",
			system: "sys-1",
			cpu: 7,
			updated: 49_000,
		})
		expect($liveSystemData.get()["sys-1"].services?.[0]).toMatchObject({
			name: "nginx.service",
			system: "sys-1",
			memory: 2048,
			updated: now,
		})

		// Payloads that omit a collection (for example an older agent) must not
		// replace the existing live snapshot.
		applyLivePayload("sys-1", { info: { cpu: 40 } }, now + 1000)
		expect($liveSystemData.get()["sys-1"].containers).toHaveLength(1)
		expect($liveSystemData.get()["sys-1"].services).toHaveLength(1)
		applyLivePayload("sys-1", { containers: [] }, now + 2000)
		expect($liveSystemData.get()["sys-1"].containers).toEqual([])
		expect($liveSystemData.get()["sys-1"].services).toHaveLength(1)

		// A container-only update must not keep an older services snapshot fresh.
		const baseService = service("sys-1", "fallback.service", { updated: now + 20_000 })
		expect(
			mergeLiveServices([baseService], $liveSystemData.get(), "sys-1", now + 16_000).map((item) => item.name)
		).toEqual(["fallback.service"])
	})

	test("pruneStaleLiveData expires info and collections independently", () => {
		const now = 100_000
		applyLivePayload(
			"sys-1",
			{
				info: { cpu: 30 },
				containers: [container("sys-1", "nginx", { updated: now })],
				services: [service("sys-1", "nginx.service", { updated: now })],
			},
			now
		)
		applyLivePayload("sys-1", { containers: [container("sys-1", "nginx", { updated: now + 10_000 })] }, now + 10_000)

		pruneStaleLiveData(now + LIVE_STALE_AFTER_MS)
		expect($liveSystems.get()["sys-1"]).toBeDefined()
		expect($liveSystemData.get()["sys-1"].services).toHaveLength(1)

		pruneStaleLiveData(now + LIVE_STALE_AFTER_MS + 1)
		expect($liveSystems.get()["sys-1"]).toBeUndefined()
		expect($liveSystemData.get()["sys-1"].services).toBeUndefined()
		expect($liveSystemData.get()["sys-1"].containers).toHaveLength(1)

		pruneStaleLiveData(now + 10_000 + LIVE_STALE_AFTER_MS + 1)
		expect($liveSystemData.get()["sys-1"]).toBeUndefined()
	})

	test("mergeLiveContainers prefers fresh live rows, keeps fallback systems, and drops stale rows", () => {
		const now = 100_000
		const live = container("sys-1", "nginx", { cpu: 9, updated: now })
		const fallback = container("sys-2", "db", { updated: now - 60_000 })
		const staleFallback = container("sys-3", "old", { updated: now - 80_000 })
		$liveSystemData.set({
			"sys-1": { receivedAt: now, containers: [live] },
		})
		const merged = mergeLiveContainers(
			[container("sys-1", "old-nginx", { updated: now - 1000 }), fallback, staleFallback],
			$liveSystemData.get(),
			undefined,
			now
		)
		expect(merged.map((item) => `${item.system}:${item.name}`)).toEqual(["sys-1:nginx", "sys-2:db"])

		expect(mergeLiveContainers([fallback], $liveSystemData.get(), "sys-2", now)).toHaveLength(1)
		expect(mergeLiveContainers([fallback], $liveSystemData.get(), "sys-1", now)).toEqual([live])
	})

	test("mergeLiveServices uses fresh live services and clears an explicit empty snapshot", () => {
		const now = 100_000
		const live = service("sys-1", "nginx.service", { updated: now })
		$liveSystemData.set({
			"sys-1": { receivedAt: now, services: [live] },
		})
		expect(
			mergeLiveServices(
				[service("sys-1", "old.service", { updated: now - 1000 })],
				$liveSystemData.get(),
				undefined,
				now
			)
		).toEqual([live])

		$liveSystemData.set({
			"sys-1": { receivedAt: now, services: [] },
		})
		expect(
			mergeLiveServices(
				[service("sys-1", "old.service", { updated: now - 1000 })],
				$liveSystemData.get(),
				undefined,
				now
			)
		).toEqual([])
	})

	test("mergeLiveServices scopes persisted and live rows to systemId", () => {
		const now = 100_000
		const sys1Base = service("sys-1", "sys1.service", { updated: now })
		const sys2Base = service("sys-2", "sys2.service", { updated: now })
		expect(mergeLiveServices([sys1Base, sys2Base], {}, "sys-1", now)).toEqual([sys1Base])

		const live = service("sys-1", "live.service", { updated: now })
		$liveSystemData.set({ "sys-1": { receivedAt: now, services: [live] } })
		expect(mergeLiveServices([sys1Base, sys2Base], $liveSystemData.get(), "sys-1", now)).toEqual([live])
	})

	test("live streams subscribe only to up systems and clear overlays when they stop", async () => {
		$allSystemsById.set({
			sys1: system({ id: "sys1" }),
			paused: system({ id: "paused", status: "paused" }),
			down: system({ id: "down", status: "down" }),
		})
		;(globalThis as { window?: unknown }).window = {}
		try {
			subscribe.mockClear()
			startLiveStream()
			expect(subscribe).toHaveBeenCalledTimes(1)
			expect(subscribe.mock.calls[0]?.[0]).toBe("rt_metrics")
			expect(subscribe.mock.calls[0]?.[2]).toEqual({ query: { system: "sys1" } })
			await Promise.resolve()

			applyLivePayload("sys1", { info: { cpu: 50 }, containers: [] })
			expect($liveSystems.get().sys1).toBeDefined()
			$allSystemsById.set({ sys1: system({ id: "sys1", status: "down" }) })
			expect(subscribe).toHaveBeenCalledTimes(1)
			expect($liveSystems.get()).toEqual({})
			expect($liveSystemData.get()).toEqual({})
		} finally {
			stopLiveStream()
			delete (globalThis as { window?: unknown }).window
			$allSystemsById.set({})
		}
		expect($liveSystems.get()).toEqual({})
		expect($liveSystemData.get()).toEqual({})
	})

	test("stops a subscription that resolves after stopLiveStream", async () => {
		const unsubscribe = mock(() => {})
		let resolveSubscription: ((unsub: () => void) => void) | undefined
		subscribe.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveSubscription = resolve
				})
		)
		$allSystemsById.set({ sys1: system({ id: "sys1" }) })
		;(globalThis as { window?: unknown }).window = {}
		try {
			startLiveStream()
			stopLiveStream()
			resolveSubscription?.(unsubscribe)
			await Promise.resolve()
			expect(unsubscribe).toHaveBeenCalledTimes(1)
		} finally {
			stopLiveStream()
			delete (globalThis as { window?: unknown }).window
			$allSystemsById.set({})
		}
	})

	test("live streams follow route scope including legacy system names", () => {
		$allSystemsById.set({
			sys1: system({ id: "sys1", name: "Alpha" }),
			sys2: system({ id: "sys2", name: "Beta" }),
		})
		;(globalThis as { window?: unknown }).window = { location: { pathname: "/system/Alpha" } }
		try {
			$router.open("/system/Alpha")
			subscribe.mockClear()
			startLiveStream()
			expect(subscribe).toHaveBeenCalledTimes(1)
			expect(subscribe.mock.calls[0]?.[2]).toEqual({ query: { system: "sys1" } })

			$router.open("/system/sys2")
			expect(subscribe).toHaveBeenCalledTimes(2)
			expect(subscribe.mock.calls[1]?.[2]).toEqual({ query: { system: "sys2" } })

			$router.open("/settings/general")
			expect(subscribe).toHaveBeenCalledTimes(2)
			expect($liveSystemData.get()).toEqual({})

			$router.open("/does-not-exist")
			expect(subscribe).toHaveBeenCalledTimes(2)
		} finally {
			$router.open("/")
			stopLiveStream()
			delete (globalThis as { window?: unknown }).window
			$allSystemsById.set({})
		}
	})

	test("live streams pause while the document is hidden", () => {
		const listeners: Array<() => void> = []
		const doc = {
			hidden: true,
			addEventListener: (type: string, listener: () => void) => {
				if (type === "visibilitychange") listeners.push(listener)
			},
			removeEventListener: () => {},
		}
		;(globalThis as { window?: unknown; document?: unknown }).window = { location: { pathname: "/" } }
		;(globalThis as { document?: unknown }).document = doc
		$allSystemsById.set({ sys1: system({ id: "sys1" }) })
		try {
			subscribe.mockClear()
			startLiveStream()
			expect(subscribe).not.toHaveBeenCalled()
			doc.hidden = false
			for (const listener of listeners) listener()
			expect(subscribe).toHaveBeenCalledTimes(1)
		} finally {
			stopLiveStream()
			delete (globalThis as { window?: unknown }).window
			delete (globalThis as { document?: unknown }).document
			$allSystemsById.set({})
		}
	})
})
