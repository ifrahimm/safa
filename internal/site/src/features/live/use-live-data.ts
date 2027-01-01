import { useStore } from "@nanostores/react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { pb } from "@/lib/api"
import { mergeContainerRecords } from "@/lib/containers"
import { $allSystemsById, $systemsLoaded } from "@/lib/stores"
import type { ContainerRecord, NetworkMonitorRecord, SystemdRecord } from "@/types"
import type { LiveSnapshot } from "./bindings"
import { $liveSystemData, $liveSystems, mergeLiveContainers, mergeLiveServices, mergeLiveSystem } from "./live-stream"
import { filterFreshSystemdRecords, removeById, upsertById } from "./record-sync"

const CONTAINER_FIELDS =
	"id,name,image,updatable,ports,stack,cpu,memory,net,diskIo,diskRead,diskWrite,health,status,system,updated"
const SYSTEMD_FIELDS = "id,system,name,state,sub,cpu,cpuPeak,memory,memPeak,updated"
const MONITOR_FIELDS =
	"id,system,name,target,protocol,port,server,interval,skipTlsVerify,ipVersion,statusCodes,res,resMin1h,resMax1h,resAvg1h,loss1h,enabled,certInfo,updated"

type InitialSource = "containers" | "services" | "monitors"

export interface LiveDataResult extends LiveSnapshot {
	loading: boolean
	/** First load error, when a collection or subscription could not be reached. */
	error: string | null
}

function errorMessage(error: unknown): string {
	if (error instanceof Error && error.message) return error.message
	if (typeof error === "string" && error) return error
	return "Failed to load live data"
}

export function useLiveData(): LiveDataResult {
	const baseSystems = useStore($allSystemsById)
	const liveSystems = useStore($liveSystems)
	const liveSystemData = useStore($liveSystemData)
	const [containers, setContainers] = useState<ContainerRecord[]>([])
	const [services, setServices] = useState<SystemdRecord[]>([])
	const [monitors, setMonitors] = useState<NetworkMonitorRecord[]>([])
	const [loading, setLoading] = useState(true)
	const [error, setError] = useState<string | null>(null)
	const systems = useMemo(() => {
		const merged: Record<string, (typeof baseSystems)[string]> = {}
		for (const [id, system] of Object.entries(baseSystems)) {
			merged[id] = mergeLiveSystem(system, liveSystems[id])
		}
		return merged
	}, [baseSystems, liveSystems])
	const initialDone = useRef<Record<InitialSource, boolean>>({
		containers: false,
		services: false,
		monitors: false,
	})
	const sourceErrors = useRef<Record<string, string>>({})

	const markInitialDone = useCallback((source: InitialSource) => {
		if (initialDone.current[source]) return
		initialDone.current[source] = true
		if (Object.values(initialDone.current).every(Boolean)) {
			setLoading(false)
		}
	}, [])

	const setSourceError = useCallback((source: string, message: string | null) => {
		if (message) {
			sourceErrors.current[source] = message
		} else {
			delete sourceErrors.current[source]
		}
		const messages = Object.values(sourceErrors.current)
		setError(messages.length ? messages[0] : null)
	}, [])

	// Containers and services: initial persisted load plus fallback refetch on
	// system updates for older agents or systems without a live stream.
	useEffect(() => {
		let disposed = false
		let requestId = 0
		let markedInitial = false

		const load = async () => {
			const id = ++requestId
			try {
				const [containersResult, servicesResult] = await Promise.allSettled([
					pb.collection<ContainerRecord>("containers").getList(0, 2000, {
						fields: CONTAINER_FIELDS,
					}),
					pb.collection<SystemdRecord>("systemd_services").getFullList({
						fields: SYSTEMD_FIELDS,
					}),
				])
				if (disposed || id !== requestId) return

				if (containersResult.status === "fulfilled") {
					const items = containersResult.value.items
					setContainers((current) => (items.length ? mergeContainerRecords(items, current) : []))
					setSourceError("containers", null)
				} else {
					console.error("Failed to fetch containers:", containersResult.reason)
					setSourceError("containers", errorMessage(containersResult.reason))
				}

				if (servicesResult.status === "fulfilled") {
					setServices(filterFreshSystemdRecords(servicesResult.value))
					setSourceError("services", null)
				} else {
					console.error("Failed to fetch systemd services:", servicesResult.reason)
					setSourceError("services", errorMessage(servicesResult.reason))
				}
			} catch (err) {
				if (disposed || id !== requestId) return
				console.error("Failed to fetch containers and services:", err)
				setSourceError("containers", errorMessage(err))
			} finally {
				// Loading is tracked by the first request that completes. If a
				// refetch superseded it, the newest request marks the collections done.
				if (!disposed && !markedInitial && id === requestId) {
					markedInitial = true
					markInitialDone("containers")
					markInitialDone("services")
				}
			}
		}

		load()

		const unlisten = $allSystemsById.listen((_value, oldValue, changedKey) => {
			// Skip the initial population of the systems store; the initial load
			// above already fetches every system's containers and services.
			if (!$systemsLoaded.get() && !oldValue?.[changedKey]) return
			load()
		})

		return () => {
			disposed = true
			unlisten()
		}
	}, [markInitialDone, setSourceError])

	// Network monitors: initial list plus realtime create/update/delete events.
	useEffect(() => {
		let disposed = false
		let unsubscribe: (() => void) | undefined

		const load = async () => {
			try {
				const items = await pb.collection<NetworkMonitorRecord>("network_monitors").getFullList({
					fields: MONITOR_FIELDS,
				})
				if (disposed) return
				setMonitors(items)
				setSourceError("monitors", null)
			} catch (err) {
				console.error("Failed to fetch network monitors:", err)
				if (!disposed) setSourceError("monitors", errorMessage(err))
			} finally {
				if (!disposed) markInitialDone("monitors")
			}
		}

		const subscribe = async () => {
			try {
				const unsub = await pb.collection<NetworkMonitorRecord>("network_monitors").subscribe(
					"*",
					(event) => {
						if (disposed) return
						if (event.action === "delete") {
							setMonitors((current) => removeById(current, event.record.id))
						} else if (event.action === "create" || event.action === "update") {
							setMonitors((current) => upsertById(current, event.record))
						}
					},
					{ fields: MONITOR_FIELDS }
				)
				if (disposed) {
					unsub()
				} else {
					unsubscribe = unsub
				}
			} catch (err) {
				console.error("Failed to subscribe to network monitors:", err)
				if (!disposed) setSourceError("monitors-subscribe", errorMessage(err))
			}
		}

		// Load before subscribing so an older list response can't overwrite a
		// realtime update that arrived while the initial request was in flight.
		load().then(() => {
			if (!disposed) subscribe()
		})

		return () => {
			disposed = true
			unsubscribe?.()
		}
	}, [markInitialDone, setSourceError])

	const liveContainers = useMemo(() => mergeLiveContainers(containers, liveSystemData), [containers, liveSystemData])
	const liveServices = useMemo(() => mergeLiveServices(services, liveSystemData), [services, liveSystemData])

	return useMemo(
		() => ({ systems, containers: liveContainers, services: liveServices, monitors, loading, error }),
		[systems, liveContainers, liveServices, monitors, loading, error]
	)
}
