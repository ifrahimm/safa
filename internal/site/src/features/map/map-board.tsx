import { ArrowUpRightIcon, ChevronRightIcon, LayersIcon, NetworkIcon } from "lucide-react"
import { StatusDot } from "@/features/canvas/status-dot"
import {
	LIVE_STATUS_LABELS,
	formatContainerMetric,
	formatMonitorMetric,
	formatSystemMetric,
	serviceLiveStatus,
} from "@/features/live/status"
import { ServiceStatus, ServiceStatusLabels, ServiceSubStateLabels } from "@/lib/enums"
import { getMonitorLabel, getMonitorProtocolLabel, getMonitorTarget } from "@/lib/network-monitor-utils"
import { cn } from "@/lib/utils"
import type { ContainerRecord, NetworkMonitorRecord } from "@/types"
import type { MapHostGroup } from "./map-model"
import type { MapContainerView, MapHostView, MapMonitorView, MapStackView } from "./map-view"
import {
	mapContainerAriaLabel,
	mapHostActionAriaLabel,
	mapHostAriaLabel,
	mapMonitorAriaLabel,
	mapServiceRowAriaLabel,
	mapServicesFooterAriaLabel,
	mapServicesHeaderAriaLabel,
} from "./map-view"

export interface MapBoardProps {
	hosts: MapHostView[]
	onHostClick: (host: MapHostGroup) => void
	onContainerClick: (container: ContainerRecord) => void
	onServicesClick: (host: MapHostGroup) => void
	onMonitorClick: (monitor: NetworkMonitorRecord) => void
}

function problemsLabel(count: number): string {
	return `${count} issue${count === 1 ? "" : "s"}`
}

function HeaderCount({ children }: { children: string }) {
	return (
		<span className="inline-flex items-center rounded-full border border-border/60 bg-background/70 px-2 py-0.5 text-[11px] tabular-nums text-muted-foreground">
			{children}
		</span>
	)
}

function ContainerRow({ entry, onClick }: { entry: MapContainerView; onClick: (container: ContainerRecord) => void }) {
	const { container, live } = entry
	const status = live.status
	const statusLabel = LIVE_STATUS_LABELS[status]
	const problemDetail = (status === "bad" || status === "warn") && (container.status?.trim() || statusLabel)

	return (
		<button
			type="button"
			onClick={() => onClick(container)}
			aria-label={mapContainerAriaLabel(entry)}
			className="group flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-muted/45 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
		>
			<StatusDot status={status} label={`${container.name}: ${statusLabel}`} />
			<span className="flex min-w-0 flex-1 flex-col gap-0.5">
				<span className="flex min-w-0 items-baseline gap-2">
					<span className="truncate text-xs font-medium">{container.name}</span>
					{problemDetail && (
						<span
							className={cn(
								"max-w-32 shrink-0 truncate rounded-sm px-1.5 py-px text-[10px] font-medium",
								status === "bad"
									? "bg-red-500/10 text-red-600 dark:text-red-400"
									: "bg-yellow-500/10 text-yellow-700 dark:text-yellow-400"
							)}
							title={problemDetail}
						>
							{problemDetail}
						</span>
					)}
					<span className="ms-auto shrink-0 text-[11px] tabular-nums text-muted-foreground">
						{live.metric ?? formatContainerMetric(container)}
					</span>
				</span>
				<span className="truncate text-[10px] text-muted-foreground/80" title={container.image}>
					{container.image}
				</span>
			</span>
			<ChevronRightIcon
				className="size-3.5 shrink-0 text-muted-foreground/40 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
				aria-hidden="true"
			/>
		</button>
	)
}

function StackCard({
	stack,
	onContainerClick,
}: {
	stack: MapStackView
	onContainerClick: (container: ContainerRecord) => void
}) {
	return (
		<article className="overflow-hidden rounded-lg border border-border/60 bg-background/40">
			<header className="flex h-9 items-center gap-2 border-b border-border/50 bg-muted/25 px-3">
				<LayersIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
				<h3 className="truncate text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
					{stack.name}
				</h3>
				<span className="ms-auto inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full border border-border/60 bg-background px-1.5 text-[10px] font-medium tabular-nums text-muted-foreground">
					{stack.containers.length}
				</span>
			</header>
			<div className="divide-y divide-border/40">
				{stack.containers.map((entry) => (
					<ContainerRow key={entry.container.id} entry={entry} onClick={onContainerClick} />
				))}
			</div>
		</article>
	)
}

function ServicesCard({ host, onClick }: { host: MapHostView; onClick: (host: MapHostGroup) => void }) {
	const services = host.group.services
	const notable = host.group.notableServices
	const active = services.filter((service) => service.state === ServiceStatus.Active).length
	const failed = services.filter((service) => serviceLiveStatus(service) === "bad").length
	const summary = `${services.length} total · ${active} active · ${failed} failed`

	return (
		<article className="overflow-hidden rounded-lg border border-border/60 bg-background/40">
			{services.length > 0 ? (
				<button
					type="button"
					onClick={() => onClick(host.group)}
					aria-label={mapServicesHeaderAriaLabel(host)}
					className="group flex w-full items-center gap-2 border-b border-border/50 bg-muted/25 px-3 py-2 text-left transition-colors hover:bg-muted/50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
				>
					<span className="shrink-0 text-xs font-semibold">Services</span>
					<span className="min-w-0 flex-1 truncate text-[11px] tabular-nums text-muted-foreground">{summary}</span>
					<ChevronRightIcon
						className="size-3.5 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5"
						aria-hidden="true"
					/>
				</button>
			) : (
				<header className="flex items-center gap-2 border-b border-border/50 bg-muted/25 px-3 py-2">
					<span className="text-xs font-semibold">Services</span>
					<span className="text-[11px] text-muted-foreground">0 total</span>
				</header>
			)}
			{notable.length > 0 ? (
				<div className="divide-y divide-border/40">
					{notable.map((service) => {
						const status = serviceLiveStatus(service)
						const stateLabel = ServiceStatusLabels[service.state] ?? ""
						const subStateLabel = ServiceSubStateLabels[service.sub] ?? ""
						return (
							<button
								key={service.id}
								type="button"
								onClick={() => onClick(host.group)}
								aria-label={mapServiceRowAriaLabel(host, service)}
								className="flex w-full items-center gap-2 px-3 py-1.5 text-left transition-colors hover:bg-muted/45 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
							>
								<StatusDot status={status} label={`${service.name}: ${LIVE_STATUS_LABELS[status]}`} />
								<span className="min-w-0 flex-1 truncate text-xs">{service.name}</span>
								<span className="shrink-0 text-[10px] text-muted-foreground">
									{stateLabel}
									{subStateLabel ? ` · ${subStateLabel}` : ""}
								</span>
							</button>
						)
					})}
				</div>
			) : (
				<p className="px-3 py-3 text-xs text-muted-foreground">No services reported.</p>
			)}
			{services.length > notable.length && (
				<button
					type="button"
					onClick={() => onClick(host.group)}
					aria-label={mapServicesFooterAriaLabel(host)}
					className="flex w-full items-center justify-center gap-1 border-t border-border/40 px-3 py-1.5 text-[11px] font-medium text-primary transition-colors hover:bg-muted/40 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
				>
					View all {services.length} services
					<ChevronRightIcon className="size-3" aria-hidden="true" />
				</button>
			)}
		</article>
	)
}

function MonitorRow({ entry, onClick }: { entry: MapMonitorView; onClick: (monitor: NetworkMonitorRecord) => void }) {
	const { monitor, live } = entry
	const label = getMonitorLabel(monitor)
	const target = getMonitorTarget(monitor)
	const status = live.status
	const statusLabel = LIVE_STATUS_LABELS[status]

	return (
		<button
			type="button"
			onClick={() => onClick(monitor)}
			aria-label={mapMonitorAriaLabel(entry)}
			className="flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-muted/45 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
		>
			<StatusDot status={status} label={`${label}: ${statusLabel}`} />
			<span className="flex min-w-0 flex-1 flex-col gap-0.5">
				<span className="flex min-w-0 items-baseline gap-2">
					<span className="truncate text-xs font-medium">{label}</span>
					<span className="ms-auto shrink-0 text-[11px] tabular-nums text-muted-foreground">
						{live.metric ?? formatMonitorMetric(monitor)}
					</span>
				</span>
				<span className="flex min-w-0 items-center gap-1.5 text-[10px] text-muted-foreground">
					<span className="shrink-0 rounded bg-muted px-1 uppercase tracking-wide">
						{getMonitorProtocolLabel(monitor)}
					</span>
					{monitor.name && <span className="truncate">{target}</span>}
					{!monitor.enabled && <span className="shrink-0">· disabled</span>}
				</span>
			</span>
		</button>
	)
}

function MonitorsCard({
	host,
	onMonitorClick,
}: {
	host: MapHostView
	onMonitorClick: (monitor: NetworkMonitorRecord) => void
}) {
	return (
		<article className="overflow-hidden rounded-lg border border-border/60 bg-background/40">
			<header className="flex h-9 items-center gap-2 border-b border-border/50 bg-muted/25 px-3">
				<NetworkIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
				<h3 className="text-xs font-semibold">Monitors</h3>
				<span className="ms-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-border/60 bg-background px-1.5 text-[10px] font-medium tabular-nums text-muted-foreground">
					{host.monitors.length}
				</span>
			</header>
			<div className="divide-y divide-border/40">
				{host.monitors.map((entry) => (
					<MonitorRow key={entry.monitor.id} entry={entry} onClick={onMonitorClick} />
				))}
			</div>
		</article>
	)
}

function HostBoard({
	host,
	onHostClick,
	onContainerClick,
	onServicesClick,
	onMonitorClick,
}: {
	host: MapHostView
	onHostClick: (host: MapHostGroup) => void
	onContainerClick: (container: ContainerRecord) => void
	onServicesClick: (host: MapHostGroup) => void
	onMonitorClick: (monitor: NetworkMonitorRecord) => void
}) {
	const { system } = host.group
	const systemName = system.name || system.id
	const statusLabel = LIVE_STATUS_LABELS[host.live.status]
	const containerCount = host.group.stacks.reduce((count, stack) => count + stack.containers.length, 0)
	const activeServices = host.group.services.filter((service) => service.state === ServiceStatus.Active).length
	const summary = [system.host, host.live.metric ?? formatSystemMetric(system.info)].filter(Boolean).join(" · ")

	return (
		<section
			aria-label={`${systemName} map`}
			className="overflow-hidden rounded-xl border border-border/70 bg-card shadow-xs"
		>
			<header className="flex flex-wrap items-start gap-x-4 gap-y-2 border-b border-border/60 bg-muted/15 px-4 py-3">
				<button
					type="button"
					onClick={() => onHostClick(host.group)}
					aria-label={mapHostAriaLabel(host)}
					className="group flex min-w-0 flex-1 basis-64 items-start gap-2.5 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
				>
					<StatusDot status={host.live.status} label={`${systemName}: ${statusLabel}`} className="mt-1.5" />
					<span className="min-w-0">
						<span className="flex min-w-0 flex-wrap items-center gap-2">
							<span className="truncate text-base font-semibold leading-tight tracking-tight">{systemName}</span>
							{host.group.problems > 0 && (
								<span className="shrink-0 rounded-full bg-yellow-500/15 px-2 py-0.5 text-[10px] font-medium text-yellow-700 dark:text-yellow-400">
									{problemsLabel(host.group.problems)}
								</span>
							)}
						</span>
						{summary && <span className="mt-1 block truncate text-xs text-muted-foreground">{summary}</span>}
					</span>
				</button>
				<div className="flex flex-wrap items-center gap-1.5">
					<HeaderCount>{`${host.group.stacks.length} stacks`}</HeaderCount>
					<HeaderCount>{`${containerCount} containers`}</HeaderCount>
					<HeaderCount>{`${activeServices}/${host.group.services.length} services`}</HeaderCount>
					{host.monitors.length > 0 && <HeaderCount>{`${host.monitors.length} monitors`}</HeaderCount>}
					<button
						type="button"
						onClick={() => onHostClick(host.group)}
						aria-label={mapHostActionAriaLabel(host)}
						className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
					>
						Open host
						<ArrowUpRightIcon className="size-3.5" aria-hidden="true" />
					</button>
				</div>
			</header>
			<div className="grid items-start gap-3 p-3 xl:grid-cols-[minmax(0,1fr)_20rem]">
				<div className="min-w-0">
					{host.stacks.length > 0 ? (
						<div className="grid items-start gap-3 md:grid-cols-2 2xl:grid-cols-3">
							{host.stacks.map((stack) => (
								<StackCard key={stack.id} stack={stack} onContainerClick={onContainerClick} />
							))}
						</div>
					) : (
						<div className="flex min-h-24 items-center justify-center rounded-lg border border-dashed border-border/70 px-4 py-6 text-xs text-muted-foreground">
							No containers reported for this host.
						</div>
					)}
				</div>
				<div className="flex min-w-0 flex-col gap-3">
					<ServicesCard host={host} onClick={onServicesClick} />
					{host.monitors.length > 0 && <MonitorsCard host={host} onMonitorClick={onMonitorClick} />}
				</div>
			</div>
		</section>
	)
}

export function MapBoard({ hosts, onHostClick, onContainerClick, onServicesClick, onMonitorClick }: MapBoardProps) {
	return (
		<div className="flex flex-col gap-3">
			{hosts.map((host) => (
				<HostBoard
					key={host.group.system.id}
					host={host}
					onHostClick={onHostClick}
					onContainerClick={onContainerClick}
					onServicesClick={onServicesClick}
					onMonitorClick={onMonitorClick}
				/>
			))}
		</div>
	)
}
