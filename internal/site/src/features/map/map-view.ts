import { type LiveSnapshot, type ResolvedLiveState, resolveBinding } from "@/features/live/bindings"
import {
	LIVE_STATUS_LABELS,
	formatContainerMetric,
	formatMonitorMetric,
	formatSystemMetric,
	serviceLiveStatus,
} from "@/features/live/status"
import { ServiceStatusLabels, ServiceSubStateLabels } from "@/lib/enums"
import { getMonitorLabel } from "@/lib/network-monitor-utils"
import type { ContainerRecord, NetworkMonitorRecord, SystemdRecord } from "@/types"
import type { MapHostGroup, MapModel } from "./map-model"

export interface MapContainerView {
	container: ContainerRecord
	live: ResolvedLiveState
}

export interface MapStackView {
	id: string
	name: string
	containers: MapContainerView[]
}

export interface MapMonitorView {
	monitor: NetworkMonitorRecord
	live: ResolvedLiveState
}

export interface MapHostView {
	group: MapHostGroup
	live: ResolvedLiveState
	stacks: MapStackView[]
	monitors: MapMonitorView[]
}

export function buildMapView(model: MapModel, snapshot: LiveSnapshot): MapHostView[] {
	return model.hosts.map((group) => {
		const systemId = group.system.id
		return {
			group,
			live: resolveBinding({ kind: "system", systemId }, snapshot),
			stacks: group.stacks.map((stack) => ({
				id: stack.id,
				name: stack.name,
				containers: stack.containers.map((container) => ({
					container,
					live: resolveBinding({ kind: "container", systemId, containerName: container.name }, snapshot),
				})),
			})),
			monitors: group.monitors.map((monitor) => ({
				monitor,
				live: resolveBinding({ kind: "monitor", monitorId: monitor.id }, snapshot),
			})),
		}
	})
}

function systemName(host: MapHostView): string {
	return host.group.system.name || host.group.system.id
}

function problemsText(count: number): string {
	return `${count} issue${count === 1 ? "" : "s"}`
}

export function mapHostAriaLabel(host: MapHostView): string {
	const system = host.group.system
	const summary = [system.host, host.live.metric ?? formatSystemMetric(system.info)].filter(Boolean).join(" · ")
	const issues = host.group.problems > 0 ? problemsText(host.group.problems) : ""
	return [`Open ${systemName(host)} host details`, LIVE_STATUS_LABELS[host.live.status], summary, issues]
		.filter(Boolean)
		.join(", ")
}

export function mapHostActionAriaLabel(host: MapHostView): string {
	return `Open ${systemName(host)} metrics`
}

export function mapContainerAriaLabel(entry: MapContainerView): string {
	const metric = entry.live.metric ?? formatContainerMetric(entry.container)
	return `Open container ${entry.container.name}, ${LIVE_STATUS_LABELS[entry.live.status]}, ${metric}`
}

export function mapMonitorAriaLabel(entry: MapMonitorView): string {
	const metric = entry.live.metric ?? formatMonitorMetric(entry.monitor)
	const disabled = entry.monitor.enabled ? "" : ", disabled"
	return `Open monitor ${getMonitorLabel(entry.monitor)}, ${LIVE_STATUS_LABELS[entry.live.status]}, ${metric}${disabled}`
}

export function mapServicesHeaderAriaLabel(host: MapHostView): string {
	return `Open all ${host.group.services.length} services for ${systemName(host)}`
}

export function mapServiceRowAriaLabel(host: MapHostView, service: SystemdRecord): string {
	const state = ServiceStatusLabels[service.state] ?? ""
	const subState = ServiceSubStateLabels[service.sub] ?? ""
	const stateText = [state, subState].filter(Boolean).join(" ")
	const status = LIVE_STATUS_LABELS[serviceLiveStatus(service)]
	return `Open services for ${systemName(host)}: ${service.name}${stateText ? `, ${stateText}` : ""}, ${status}`
}

export function mapServicesFooterAriaLabel(host: MapHostView): string {
	return `View all ${host.group.services.length} services for ${systemName(host)}`
}
