import type { Node, NodeProps } from "@xyflow/react"
import { StatusDot } from "@/features/canvas/status-dot"
import {
	LIVE_STATUS_LABELS,
	containerLiveStatus,
	formatContainerMetric,
	formatMonitorMetric,
	formatSystemMetric,
	monitorLiveStatus,
	serviceLiveStatus,
} from "@/features/live/status"
import { ServiceStatus, ServiceStatusLabels, ServiceSubStateLabels } from "@/lib/enums"
import { getMonitorLabel, getMonitorProtocolLabel, getMonitorTarget } from "@/lib/network-monitor-utils"
import { cn } from "@/lib/utils"
import type { MapFlowData } from "./map-layout"

type MapNodeProps = NodeProps<Node<MapFlowData>>

function problemsLabel(count: number): string {
	return `${count} issue${count === 1 ? "" : "s"}`
}

export function MapHostNode({ data, selected }: MapNodeProps) {
	const host = data.host
	if (!host) return null
	const { system } = host
	const status = data.live?.status ?? "unknown"
	const statusLabel = LIVE_STATUS_LABELS[status]
	const containerCount = host.stacks.reduce((count, stack) => count + stack.containers.length, 0)
	const activeServices = host.services.filter((service) => service.state === ServiceStatus.Active).length
	const systemName = system.name || system.id

	return (
		<button
			type="button"
			className={cn(
				"flex h-full w-full flex-col overflow-hidden rounded-xl border-2 bg-card text-left text-card-foreground shadow-sm transition-colors hover:border-primary/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
				selected ? "border-primary/70" : "border-border/70"
			)}
			aria-label={`Open ${systemName} details`}
		>
			<span className="flex h-[72px] shrink-0 flex-col justify-center gap-0.5 px-4">
				<span className="flex min-w-0 items-center gap-2">
					<StatusDot status={status} label={`${systemName}: ${statusLabel}`} />
					<span className="truncate text-sm font-semibold">{systemName}</span>
					{host.problems > 0 && (
						<span className="ms-auto shrink-0 rounded-full bg-yellow-500/15 px-1.5 py-0.5 text-[10px] font-medium text-yellow-700 dark:text-yellow-400">
							{problemsLabel(host.problems)}
						</span>
					)}
				</span>
				<span className="flex min-w-0 items-center justify-between gap-2 text-[11px] text-muted-foreground">
					<span className="truncate">{system.host}</span>
					<span className="shrink-0 tabular-nums">{data.live?.metric ?? formatSystemMetric(system.info)}</span>
				</span>
				<span className="truncate text-[11px] text-muted-foreground">
					{host.stacks.length} stacks · {containerCount} containers · {activeServices}/{host.services.length} services ·{" "}
					{host.monitors.length} monitors
				</span>
			</span>
		</button>
	)
}

export function MapStackNode({ data }: MapNodeProps) {
	const stack = data.stack
	if (!stack) return null
	return (
		<div className="h-full w-full overflow-hidden rounded-lg border border-border/70 bg-muted/20">
			<div className="flex h-9 items-center gap-2 px-3">
				<span className="truncate text-xs font-medium uppercase tracking-wide text-muted-foreground">{stack.name}</span>
				<span className="ms-auto shrink-0 rounded-full bg-background/70 px-1.5 text-[10px] tabular-nums text-muted-foreground">
					{stack.containers.length}
				</span>
			</div>
		</div>
	)
}

export function MapContainerNode({ data, selected }: MapNodeProps) {
	const container = data.container
	if (!container) return null
	const status = data.live?.status ?? containerLiveStatus(container)
	const statusLabel = LIVE_STATUS_LABELS[status]
	return (
		<button
			type="button"
			className={cn(
				"flex h-full w-full flex-col justify-center gap-0.5 overflow-hidden rounded-md border bg-card px-3 text-left text-card-foreground shadow-xs transition-colors hover:border-primary/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
				selected ? "border-primary/70" : "border-border/60"
			)}
			aria-label={`Open container ${container.name}`}
		>
			<span className="flex min-w-0 items-center gap-2">
				<StatusDot status={status} label={`${container.name}: ${statusLabel}`} />
				<span className="truncate text-xs font-medium">{container.name}</span>
			</span>
			<span className="truncate text-[11px] tabular-nums text-muted-foreground">
				{data.live?.metric ?? formatContainerMetric(container)}
			</span>
			<span className="truncate text-[10px] text-muted-foreground/80">{container.image}</span>
		</button>
	)
}

export function MapServicesNode({ data, selected }: MapNodeProps) {
	const host = data.host
	if (!host) return null
	const services = host.services
	const notable = host.notableServices ?? services.slice(0, 6)
	const active = services.filter((service) => service.state === ServiceStatus.Active).length
	const failed = services.filter((service) => serviceLiveStatus(service) === "bad").length
	const systemName = host.system.name || host.system.id

	return (
		<button
			type="button"
			className={cn(
				"flex h-full w-full flex-col overflow-hidden rounded-md border bg-card px-3 text-left text-card-foreground shadow-xs transition-colors hover:border-primary/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
				selected ? "border-primary/70" : "border-border/60"
			)}
			aria-label={`Open services for ${systemName}`}
		>
			<span className="flex h-11 shrink-0 items-center gap-2">
				<span className="shrink-0 text-xs font-semibold">Services</span>
				<span className="truncate text-[11px] text-muted-foreground">
					{services.length} total · {active} active · {failed} failed
				</span>
				<span className="ms-auto shrink-0 text-[11px] text-primary">View all</span>
			</span>
			<span className="flex min-h-0 flex-1 flex-col">
				{notable.length > 0 ? (
					notable.map((service) => {
						const status = serviceLiveStatus(service)
						const stateLabel = ServiceStatusLabels[service.state] ?? ""
						const subStateLabel = ServiceSubStateLabels[service.sub] ?? ""
						return (
							<span key={service.id} className="flex h-7 shrink-0 items-center gap-2">
								<StatusDot status={status} label={`${service.name}: ${LIVE_STATUS_LABELS[status]}`} />
								<span className="truncate text-xs">{service.name}</span>
								<span className="ms-auto shrink-0 truncate text-[10px] tabular-nums text-muted-foreground">
									{stateLabel}
									{subStateLabel ? ` · ${subStateLabel}` : ""}
								</span>
							</span>
						)
					})
				) : (
					<span className="flex flex-1 items-center text-[10px] leading-none text-muted-foreground">
						No services reported.
					</span>
				)}
			</span>
		</button>
	)
}

export function MapMonitorNode({ data, selected }: MapNodeProps) {
	const monitor = data.monitor
	if (!monitor) return null
	const status = data.live?.status ?? monitorLiveStatus(monitor)
	const statusLabel = LIVE_STATUS_LABELS[status]
	const label = getMonitorLabel(monitor)
	const target = getMonitorTarget(monitor)
	return (
		<button
			type="button"
			className={cn(
				"flex h-full w-full flex-col justify-center gap-0.5 overflow-hidden rounded-md border bg-card px-3 text-left text-card-foreground shadow-xs transition-colors hover:border-primary/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
				selected ? "border-primary/70" : "border-border/60"
			)}
			aria-label={`Open monitor ${label}`}
		>
			<span className="flex min-w-0 items-center gap-2">
				<StatusDot status={status} label={`${label}: ${statusLabel}`} />
				<span className="truncate text-xs font-medium">{label}</span>
				<span className="ms-auto shrink-0 rounded bg-muted px-1.5 text-[10px] uppercase text-muted-foreground">
					{getMonitorProtocolLabel(monitor)}
				</span>
			</span>
			<span className="truncate text-[11px] tabular-nums text-muted-foreground">
				{monitor.name ? `${target} · ` : ""}
				{data.live?.metric ?? formatMonitorMetric(monitor)}
				{monitor.enabled ? "" : " · disabled"}
			</span>
		</button>
	)
}

export const MAP_NODE_TYPES = {
	mapHost: MapHostNode,
	mapStack: MapStackNode,
	mapContainer: MapContainerNode,
	mapServices: MapServicesNode,
	mapMonitor: MapMonitorNode,
}
