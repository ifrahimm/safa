import { ServiceStatusLabels, ServiceSubStateLabels } from "@/lib/enums"
import type { ContainerRecord, NetworkMonitorRecord, SystemRecord, SystemdRecord } from "@/types"
import {
	type LiveStatus,
	containerLiveStatus,
	formatContainerMetric,
	formatMonitorMetric,
	formatServiceMetric,
	formatSystemMetric,
	monitorLiveStatus,
	serviceLiveStatus,
	systemLiveStatus,
} from "./status"

export type NodeBinding =
	| { kind: "system"; systemId: string }
	| { kind: "container"; systemId: string; containerName: string }
	| { kind: "service"; systemId: string; serviceName: string }
	| { kind: "monitor"; monitorId: string }

export interface LiveSnapshot {
	systems: Record<string, SystemRecord>
	containers: ContainerRecord[]
	services: SystemdRecord[]
	monitors: NetworkMonitorRecord[]
}

export interface ResolvedLiveState {
	status: LiveStatus
	resolved: boolean
	metric?: string
	detail?: string
}

function unresolved(): ResolvedLiveState {
	return { status: "unknown", resolved: false }
}

function ownSystem(systems: Record<string, SystemRecord>, systemId: string): SystemRecord | undefined {
	return systems && Object.hasOwn(systems, systemId) ? systems[systemId] : undefined
}

export function resolveBinding(binding: NodeBinding | undefined, snapshot: LiveSnapshot): ResolvedLiveState {
	if (!binding) return { status: "static", resolved: true }

	switch (binding.kind) {
		case "system": {
			const system = ownSystem(snapshot.systems, binding.systemId)
			if (!system) return unresolved()
			return {
				status: systemLiveStatus(system.status),
				resolved: true,
				metric: formatSystemMetric(system.info),
				detail: system.name || system.id,
			}
		}
		case "container": {
			const record = (snapshot.containers ?? []).find(
				(c) => c.system === binding.systemId && c.name === binding.containerName
			)
			if (!record) return unresolved()
			return {
				status: containerLiveStatus(record),
				resolved: true,
				metric: formatContainerMetric(record),
				detail: record.status || record.name,
			}
		}
		case "service": {
			const record = (snapshot.services ?? []).find(
				(s) => s.system === binding.systemId && s.name === binding.serviceName
			)
			if (!record) return unresolved()
			const stateLabel = ServiceStatusLabels[record.state] ?? "Unknown"
			const subStateLabel = ServiceSubStateLabels[record.sub] ?? "Unknown"
			return {
				status: serviceLiveStatus(record),
				resolved: true,
				metric: formatServiceMetric(record),
				detail: `${stateLabel} / ${subStateLabel}`,
			}
		}
		case "monitor": {
			const record = (snapshot.monitors ?? []).find((m) => m.id === binding.monitorId)
			if (!record) return unresolved()
			const system = ownSystem(snapshot.systems, record.system)
			if (!system) return unresolved()
			return {
				status: monitorLiveStatus(record, system.status),
				resolved: true,
				metric: formatMonitorMetric(record),
				detail: record.name || record.target,
			}
		}
		default:
			return unresolved()
	}
}
