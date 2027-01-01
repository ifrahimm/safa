import { map } from "nanostores"
import { $router } from "@/components/router"
import { pb } from "@/lib/api"
import { mergeContainerRecords } from "@/lib/containers"
import { $allSystemsById } from "@/lib/stores"
import type { ContainerRecord, SystemInfo, SystemRecord, SystemdRecord } from "@/types"
import { filterFreshSystemdRecords } from "./record-sync"

/** Realtime payload fields emitted by the hub's rt_metrics topic. */
export interface RealtimeMetricsPayload {
	info?: Partial<SystemInfo>
	containers?: ContainerRecord[]
	services?: SystemdRecord[] | null
}

export interface LiveSystemState {
	info: Partial<SystemInfo>
	receivedAt: number
}

export interface LiveSystemData {
	containers?: ContainerRecord[]
	services?: SystemdRecord[]
	containersReceivedAt?: number
	servicesReceivedAt?: number
	receivedAt: number
}

export const $liveSystems = map<Record<string, LiveSystemState>>({})
export const $liveSystemData = map<Record<string, LiveSystemData>>({})

/** Overlays older than this fall back to the last persisted collection state. */
export const LIVE_STALE_AFTER_MS = 15_000

function isFresh(entry: { receivedAt: number }, now: number): boolean {
	return now - entry.receivedAt <= LIVE_STALE_AFTER_MS
}

/** Merge live system info into an active persisted record for display only. */
export function mergeLiveSystem(
	system: SystemRecord,
	live: LiveSystemState | undefined,
	now = Date.now()
): SystemRecord {
	if (!live || !isFresh(live, now) || system.status !== "up") return system
	return {
		...system,
		info: { ...system.info, ...live.info },
	}
}

function liveSystemsWithField<T extends "containers" | "services">(
	live: Record<string, LiveSystemData>,
	field: T,
	systemId: string | undefined,
	now: number
): { ids: Set<string>; snapshots: NonNullable<LiveSystemData[T]>[] } {
	const ids = new Set<string>()
	const snapshots: NonNullable<LiveSystemData[T]>[] = []
	for (const [id, entry] of Object.entries(live)) {
		if (systemId && id !== systemId) continue
		const value = entry[field]
		const receivedAt = field === "containers" ? entry.containersReceivedAt : entry.servicesReceivedAt
		if (value === undefined || !isFresh({ receivedAt: receivedAt ?? entry.receivedAt }, now)) continue
		ids.add(id)
		snapshots.push(value as NonNullable<LiveSystemData[T]>)
	}
	return { ids, snapshots }
}

/** Replace persisted container rows with active live snapshots while retaining fallbacks. */
export function mergeLiveContainers(
	base: ContainerRecord[],
	live: Record<string, LiveSystemData>,
	systemId?: string,
	now = Date.now()
): ContainerRecord[] {
	const { ids, snapshots } = liveSystemsWithField(live, "containers", systemId, now)
	const liveItems = snapshots.flat()
	const fallback = base.filter(
		(container) => !ids.has(container.system) && (!systemId || container.system === systemId)
	)
	return mergeContainerRecords([...liveItems, ...fallback])
}

/** Replace persisted service rows with active live snapshots while retaining fallbacks. */
export function mergeLiveServices(
	base: SystemdRecord[],
	live: Record<string, LiveSystemData>,
	systemId?: string,
	now = Date.now()
): SystemdRecord[] {
	const { ids, snapshots } = liveSystemsWithField(live, "services", systemId, now)
	const liveItems = snapshots.flat()
	// Live snapshots use their receipt time for freshness, not the source
	// service-refresh timestamp shown to the user, so filter only persisted rows.
	const fallback = filterFreshSystemdRecords(
		base.filter((service) => !ids.has(service.system) && (!systemId || service.system === systemId))
	)
	return [...liveItems, ...fallback]
}

export function applyLivePayload(
	systemId: string,
	payload: RealtimeMetricsPayload,
	now = Date.now()
): { system?: LiveSystemState; data?: LiveSystemData } {
	if (!payload || typeof payload !== "object") return {}
	let system: LiveSystemState | undefined
	if (payload.info && typeof payload.info === "object") {
		system = { info: payload.info, receivedAt: now }
		$liveSystems.set({ ...$liveSystems.get(), [systemId]: system })
	}
	if (Array.isArray(payload.containers) || Array.isArray(payload.services)) {
		const previous = $liveSystemData.get()[systemId]
		const next: LiveSystemData = { ...(previous ?? { receivedAt: now }) }
		if (previous) {
			if (previous.containers !== undefined && previous.containersReceivedAt === undefined) {
				next.containersReceivedAt = previous.receivedAt
			}
			if (previous.services !== undefined && previous.servicesReceivedAt === undefined) {
				next.servicesReceivedAt = previous.receivedAt
			}
		}
		next.receivedAt = now
		if (Array.isArray(payload.containers)) {
			next.containers = payload.containers.map((container) => ({
				...container,
				system: container.system || systemId,
				updated: Number.isFinite(container.updated) ? container.updated : now,
			}))
			next.containersReceivedAt = now
		}
		if (Array.isArray(payload.services)) {
			next.services = payload.services.map((service) => ({
				...service,
				system: service.system || systemId,
				updated: Number.isFinite(service.updated) ? service.updated : now,
			}))
			next.servicesReceivedAt = now
		}
		$liveSystemData.set({ ...$liveSystemData.get(), [systemId]: next })
		return { system, data: next }
	}
	return { system }
}

interface LiveEntry {
	cancelled: boolean
	unsub?: () => void
}

const entries = new Map<string, LiveEntry>()
let active = false
let unsubscribeSystems: (() => void) | undefined
let unsubscribeRouter: (() => void) | undefined
let retryTimer: ReturnType<typeof setTimeout> | undefined
let pruneTimer: ReturnType<typeof setInterval> | undefined

/** Remove expired live overlays; exported with an explicit clock for tests. */
export function pruneStaleLiveData(now = Date.now()) {
	const systems = $liveSystems.get()
	let nextSystems: Record<string, LiveSystemState> | undefined
	for (const [id, entry] of Object.entries(systems)) {
		if (isFresh(entry, now)) continue
		nextSystems ??= { ...systems }
		delete nextSystems[id]
	}
	if (nextSystems) $liveSystems.set(nextSystems)

	const data = $liveSystemData.get()
	let nextData: Record<string, LiveSystemData> | undefined
	for (const [id, entry] of Object.entries(data)) {
		let cleaned = entry
		if (entry.containers !== undefined) {
			const receivedAt = entry.containersReceivedAt ?? entry.receivedAt
			if (!isFresh({ receivedAt }, now)) {
				cleaned = { ...cleaned }
				delete cleaned.containers
				delete cleaned.containersReceivedAt
			}
		}
		if (cleaned.services !== undefined) {
			const receivedAt = entry.servicesReceivedAt ?? entry.receivedAt
			if (!isFresh({ receivedAt }, now)) {
				cleaned = cleaned === entry ? { ...cleaned } : cleaned
				delete cleaned.services
				delete cleaned.servicesReceivedAt
			}
		}
		if (cleaned === entry) continue
		nextData ??= { ...data }
		if (cleaned.containers === undefined && cleaned.services === undefined) {
			delete nextData[id]
		} else {
			nextData[id] = cleaned
		}
	}
	if (nextData) $liveSystemData.set(nextData)
}

/** Live data is only needed on pages that render live views, and not while hidden. */
function routeScope(): Set<string> | null {
	if (typeof document !== "undefined" && document.hidden) return new Set()
	const page = $router.get()
	if (!page) {
		// Unmatched browser routes (for example 404s) should not stream every
		// system. Non-browser test environments without a location get full scope.
		if (typeof window === "undefined" || !window.location) return null
		return new Set()
	}
	if (page.route === "system") {
		const id = page.params?.id
		return id ? new Set([id]) : new Set()
	}
	if (page.route === "home" || page.route === "containers" || page.route === "map" || page.route === "diagrams") {
		return null
	}
	return new Set()
}

function handleVisibilityChange() {
	syncLiveStreams()
}

function scheduleResync() {
	if (!active || retryTimer) return
	retryTimer = setTimeout(() => {
		retryTimer = undefined
		syncLiveStreams()
	}, 3_000)
}

function removeLiveData(systemId: string) {
	const systems = $liveSystems.get()
	if (systems[systemId]) {
		const next = { ...systems }
		delete next[systemId]
		$liveSystems.set(next)
	}
	const data = $liveSystemData.get()
	if (data[systemId]) {
		const next = { ...data }
		delete next[systemId]
		$liveSystemData.set(next)
	}
}

function syncLiveStreams() {
	if (!active) return
	const systems = $allSystemsById.get()
	const scope = routeScope()
	const shouldStream = (id: string, system: (typeof systems)[string] | undefined) =>
		Boolean(system && system.status === "up" && (!scope || scope.has(id) || scope.has(system.name)))
	for (const [id, entry] of entries) {
		if (shouldStream(id, systems[id])) continue
		entry.cancelled = true
		entry.unsub?.()
		entries.delete(id)
		removeLiveData(id)
	}
	for (const [id, system] of Object.entries(systems)) {
		if (!shouldStream(id, system) || entries.has(id)) continue
		const entry: LiveEntry = { cancelled: false }
		entries.set(id, entry)
		pb.realtime
			.subscribe(
				"rt_metrics",
				(payload: RealtimeMetricsPayload) => {
					if (!entry.cancelled) applyLivePayload(id, payload)
				},
				{ query: { system: id } }
			)
			.then((unsub) => {
				if (entry.cancelled || entries.get(id) !== entry) {
					unsub()
					return
				}
				entry.unsub = unsub
			})
			.catch((error) => {
				if (entries.get(id) === entry) entries.delete(id)
				console.error("Failed to subscribe to live metrics:", id, error)
				scheduleResync()
			})
	}
}

/** Start streaming live metrics for every up, accessible system. */
export function startLiveStream() {
	if (active || typeof window === "undefined") return
	active = true
	unsubscribeSystems = $allSystemsById.listen(() => syncLiveStreams())
	unsubscribeRouter = $router.listen(() => syncLiveStreams())
	if (typeof document !== "undefined") {
		document.addEventListener("visibilitychange", handleVisibilityChange)
	}
	pruneTimer = setInterval(pruneStaleLiveData, 2_000)
	syncLiveStreams()
}

/** Stop all live metric subscriptions and clear overlays. */
export function stopLiveStream() {
	if (!active) return
	active = false
	unsubscribeSystems?.()
	unsubscribeSystems = undefined
	unsubscribeRouter?.()
	unsubscribeRouter = undefined
	if (typeof document !== "undefined") {
		document.removeEventListener("visibilitychange", handleVisibilityChange)
	}
	if (retryTimer) {
		clearTimeout(retryTimer)
		retryTimer = undefined
	}
	if (pruneTimer) {
		clearInterval(pruneTimer)
		pruneTimer = undefined
	}
	for (const entry of entries.values()) {
		entry.cancelled = true
		entry.unsub?.()
	}
	entries.clear()
	$liveSystems.set({})
	$liveSystemData.set({})
}
