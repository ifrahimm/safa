import { useStore } from "@nanostores/react"
import { getPagePath } from "@nanostores/router"
import { LoaderCircleIcon, RefreshCwIcon } from "lucide-react"
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { LogsDisplay, LogsTimestampToggle } from "@/components/logs-display"
import { $router, Link } from "@/components/router"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { HighlightedHtml } from "@/components/ui/highlighted-html"
import { IconButton } from "@/components/ui/icon-button"
import { Input } from "@/components/ui/input"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { StatusDot } from "@/features/canvas/status-dot"
import { $liveSystems, mergeLiveSystem } from "@/features/live/live-stream"
import {
	LIVE_STATUS_LABELS,
	containerLiveStatus,
	formatServiceMetric,
	monitorLiveStatus,
	serviceLiveStatus,
} from "@/features/live/status"
import { pb } from "@/lib/api"
import { ServiceStatus, ServiceStatusLabels, ServiceSubStateLabels } from "@/lib/enums"
import { getLogDecorations } from "@/lib/logs"
import {
	getCertDaysLeft,
	getCertExpiryLevel,
	getMonitorLabel,
	getMonitorProtocolLabel,
	getMonitorTarget,
} from "@/lib/network-monitor-utils"
import { $allSystemsById } from "@/lib/stores"
import { cn, decimalString, formatBytes, formatMicroseconds, formatShortDate } from "@/lib/utils"
import type { ContainerRecord, NetworkMonitorRecord, SystemdRecord, SystemdServiceDetails } from "@/types"

const syntaxTheme = "github-dark-dimmed"

type RequestStatus = "idle" | "loading" | "ready" | "empty" | "error"

function errorMessage(error: unknown): string {
	if (error instanceof Error && error.message) return error.message
	if (typeof error === "string" && error) return error
	return "Request failed"
}

async function getContainerLogsHtml(systemId: string, containerId: string): Promise<string> {
	const [{ highlighter }, response] = await Promise.all([
		import("@/lib/shiki"),
		pb.send<{ logs: string }>("/api/safa/containers/logs", {
			system: systemId,
			container: containerId,
		}),
	])
	return response.logs
		? highlighter.codeToHtml(response.logs, {
				lang: "log",
				theme: syntaxTheme,
				decorations: getLogDecorations(response.logs),
			})
		: ""
}

async function getContainerInfoHtml(systemId: string, containerId: string): Promise<string> {
	const [{ highlighter }, response] = await Promise.all([
		import("@/lib/shiki"),
		pb.send<{ info: string }>("/api/safa/containers/info", {
			system: systemId,
			container: containerId,
		}),
	])
	if (!response.info) return ""
	let info = response.info
	try {
		info = JSON.stringify(JSON.parse(info), null, 2)
	} catch (_) {}
	return highlighter.codeToHtml(info, { lang: "json", theme: syntaxTheme })
}

async function getServiceLogsHtml(systemId: string, serviceName: string): Promise<string> {
	const [{ highlighter }, { logs }] = await Promise.all([
		import("@/lib/shiki"),
		pb.send<{ logs: string }>("/api/safa/systemd/logs", {
			requestKey: null,
			query: { system: systemId, service: serviceName },
		}),
	])
	return logs
		? highlighter.codeToHtml(logs, {
				lang: "log",
				theme: syntaxTheme,
				decorations: getLogDecorations(logs),
			})
		: ""
}

async function getServiceDetails(systemId: string, serviceName: string): Promise<SystemdServiceDetails | null> {
	const { details } = await pb.send<{ details: SystemdServiceDetails }>("/api/safa/systemd/info", {
		query: { system: systemId, service: serviceName },
	})
	return details ?? null
}

function useScrollLogsToBottom(logsHtml: string, containerRef: RefObject<HTMLDivElement | null>) {
	useEffect(() => {
		if (!logsHtml) return
		const timeout = setTimeout(() => {
			const node = containerRef.current
			if (node) node.scrollTop = node.scrollHeight
		}, 20)
		return () => clearTimeout(timeout)
	}, [logsHtml, containerRef])
}

function LogsSection({
	title,
	logsHtml,
	status,
	error,
	isRefreshing,
	onRefresh,
	onRetry,
}: {
	title: string
	logsHtml: string
	status: RequestStatus
	error: string | null
	isRefreshing: boolean
	onRefresh: () => void
	onRetry: () => void
}) {
	const logsContainerRef = useRef<HTMLDivElement>(null)
	useScrollLogsToBottom(logsHtml, logsContainerRef)

	return (
		<section className="flex min-w-0 flex-col gap-2" aria-label={title}>
			<div className="flex items-center gap-1">
				<h3 className="text-sm font-medium">{title}</h3>
				<LogsTimestampToggle className="ms-auto" />
				<IconButton
					label={`Refresh ${title.toLowerCase()}`}
					onClick={onRefresh}
					disabled={isRefreshing || status === "loading"}
				>
					<RefreshCwIcon className={cn("size-4", isRefreshing && "animate-spin")} />
				</IconButton>
			</div>
			{status === "loading" ? (
				<div
					className="flex h-32 items-center justify-center rounded-md bg-muted/40 text-muted-foreground"
					aria-busy="true"
				>
					<LoaderCircleIcon className="size-5 animate-spin" />
					<span className="sr-only">Loading logs…</span>
				</div>
			) : status === "error" ? (
				<div
					role="alert"
					className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive"
				>
					<p>{error || "Failed to load logs."}</p>
					<Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={onRetry}>
						Retry
					</Button>
				</div>
			) : status === "empty" || !logsHtml ? (
				<p className="rounded-md bg-muted/40 p-3 text-sm text-muted-foreground">No logs found.</p>
			) : (
				<LogsDisplay logsDisplay={logsHtml} containerRef={logsContainerRef} />
			)}
		</section>
	)
}

function InfoHtmlSection({
	title,
	html,
	status,
	error,
	onRetry,
}: {
	title: string
	html: string
	status: RequestStatus
	error: string | null
	onRetry?: () => void
}) {
	return (
		<section className="flex min-w-0 flex-col gap-2" aria-label={title}>
			<h3 className="text-sm font-medium">{title}</h3>
			{status === "loading" ? (
				<div
					className="flex h-28 items-center justify-center rounded-md bg-muted/40 text-muted-foreground"
					aria-busy="true"
				>
					<LoaderCircleIcon className="size-5 animate-spin" />
					<span className="sr-only">Loading {title.toLowerCase()}…</span>
				</div>
			) : status === "error" ? (
				<div
					role="alert"
					className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive"
				>
					<p>{error || `Failed to load ${title.toLowerCase()}.`}</p>
					{onRetry && (
						<Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={onRetry}>
							Retry
						</Button>
					)}
				</div>
			) : status === "empty" || !html ? (
				<p className="rounded-md bg-muted/40 p-3 text-sm text-muted-foreground">No details found.</p>
			) : (
				<div className="max-h-[50dvh] overflow-auto rounded-md bg-gh-dark p-3 text-sm text-white">
					<HighlightedHtml html={html} />
				</div>
			)}
		</section>
	)
}

export interface ContainerDrawerProps {
	open: boolean
	onOpenChange: (open: boolean) => void
	container: ContainerRecord | null
}

export function ContainerDrawer({ open, onOpenChange, container }: ContainerDrawerProps) {
	const systems = useStore($allSystemsById)
	const [logsHtml, setLogsHtml] = useState("")
	const [logsStatus, setLogsStatus] = useState<RequestStatus>("idle")
	const [logsError, setLogsError] = useState<string | null>(null)
	const [infoHtml, setInfoHtml] = useState("")
	const [infoStatus, setInfoStatus] = useState<RequestStatus>("idle")
	const [infoError, setInfoError] = useState<string | null>(null)
	const [isRefreshingLogs, setIsRefreshingLogs] = useState(false)
	const logsRequestId = useRef(0)
	const infoRequestId = useRef(0)

	const containerId = container?.id
	const systemId = container?.system

	const loadLogs = useCallback(
		async (refresh = false) => {
			if (!systemId || !containerId) return
			const requestId = ++logsRequestId.current
			if (refresh) {
				setIsRefreshingLogs(true)
			} else {
				setLogsStatus("loading")
			}
			setLogsError(null)
			try {
				const html = await getContainerLogsHtml(systemId, containerId)
				if (requestId !== logsRequestId.current) return
				setLogsHtml(html)
				setLogsStatus(html ? "ready" : "empty")
			} catch (err) {
				if (requestId !== logsRequestId.current) return
				console.error(err)
				setLogsStatus("error")
				setLogsError(errorMessage(err))
			} finally {
				if (requestId === logsRequestId.current) setIsRefreshingLogs(false)
			}
		},
		[containerId, systemId]
	)

	const loadInfo = useCallback(async () => {
		if (!systemId || !containerId) return
		const requestId = ++infoRequestId.current
		setInfoStatus("loading")
		setInfoError(null)
		try {
			const html = await getContainerInfoHtml(systemId, containerId)
			if (requestId !== infoRequestId.current) return
			setInfoHtml(html)
			setInfoStatus(html ? "ready" : "empty")
		} catch (err) {
			if (requestId !== infoRequestId.current) return
			console.error(err)
			setInfoStatus("error")
			setInfoError(errorMessage(err))
		}
	}, [containerId, systemId])

	useEffect(() => {
		if (!open || !containerId || !systemId) return
		setLogsHtml("")
		setInfoHtml("")
		setLogsStatus("loading")
		setInfoStatus("loading")
		loadLogs()
		loadInfo()
		return () => {
			logsRequestId.current += 1
			infoRequestId.current += 1
		}
	}, [open, containerId, systemId, loadLogs, loadInfo])

	if (!container) return null

	const status = container.status || "Unknown"
	const liveStatus = containerLiveStatus(container)
	const systemName = systems[container.system]?.name ?? container.system
	const systemHref = getPagePath($router, "system", { id: container.system })
	const cpu = Number.isFinite(container.cpu) ? container.cpu : 0
	const memory = formatBytes(container.memory, false, undefined, true)
	const network = formatBytes(container.net, true, undefined, false)
	const stack = container.stack?.trim() || "Standalone"

	return (
		<Sheet open={open} onOpenChange={onOpenChange}>
			<SheetContent className="w-full sm:max-w-220 overflow-y-auto">
				<SheetHeader>
					<SheetTitle className="flex min-w-0 items-center gap-2">
						<StatusDot status={liveStatus} label={`${container.name}: ${LIVE_STATUS_LABELS[liveStatus]}`} />
						<span className="truncate">{container.name}</span>
					</SheetTitle>
					<SheetDescription className="flex flex-wrap items-center gap-x-2 gap-y-1">
						<Link className="hover:underline" href={systemHref}>
							{systemName}
						</Link>
						<span aria-hidden="true">·</span>
						<span>{container.image}</span>
						<span aria-hidden="true">·</span>
						<span>{stack}</span>
					</SheetDescription>
				</SheetHeader>
				<div className="flex min-w-0 flex-col gap-4 px-4 pb-4">
					<dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
						<div className="rounded-md border bg-muted/20 p-2">
							<dt className="text-[11px] text-muted-foreground">Status</dt>
							<dd className="truncate text-sm font-medium">{status}</dd>
						</div>
						<div className="rounded-md border bg-muted/20 p-2">
							<dt className="text-[11px] text-muted-foreground">CPU</dt>
							<dd className="text-sm font-medium tabular-nums">{`${decimalString(cpu, cpu >= 10 ? 1 : 2)}%`}</dd>
						</div>
						<div className="rounded-md border bg-muted/20 p-2">
							<dt className="text-[11px] text-muted-foreground">Memory</dt>
							<dd className="truncate text-sm font-medium tabular-nums">
								{`${decimalString(memory.value, memory.value >= 10 ? 1 : 2)} ${memory.unit}`}
							</dd>
						</div>
						<div className="rounded-md border bg-muted/20 p-2">
							<dt className="text-[11px] text-muted-foreground">Network</dt>
							<dd className="truncate text-sm font-medium tabular-nums">
								{`${decimalString(network.value, network.value >= 10 ? 1 : 2)} ${network.unit}`}
							</dd>
						</div>
					</dl>
					<LogsSection
						title="Logs"
						logsHtml={logsHtml}
						status={logsStatus}
						error={logsError}
						isRefreshing={isRefreshingLogs}
						onRefresh={() => loadLogs(true)}
						onRetry={() => loadLogs()}
					/>
					<InfoHtmlSection
						title="Info"
						html={infoHtml}
						status={infoStatus}
						error={infoError}
						onRetry={() => loadInfo()}
					/>
					<div>
						<Button type="button" variant="outline" size="sm" asChild>
							<Link href={systemHref}>Open system</Link>
						</Button>
					</div>
				</div>
			</SheetContent>
		</Sheet>
	)
}

export interface ServicesDrawerProps {
	open: boolean
	onOpenChange: (open: boolean) => void
	systemName: string
	services: SystemdRecord[]
	onSelectService: (service: SystemdRecord) => void
}

function compareServicesForList(a: SystemdRecord, b: SystemdRecord): number {
	const aFailed = serviceLiveStatus(a) === "bad"
	const bFailed = serviceLiveStatus(b) === "bad"
	if (aFailed !== bFailed) return aFailed ? -1 : 1
	const cpuDiff = (b.cpu || 0) - (a.cpu || 0)
	if (cpuDiff !== 0) return cpuDiff
	return a.name.localeCompare(b.name) || (a.id ?? "").localeCompare(b.id ?? "")
}

export function ServicesDrawer({ open, onOpenChange, systemName, services, onSelectService }: ServicesDrawerProps) {
	const [search, setSearch] = useState("")

	useEffect(() => {
		if (!open) setSearch("")
	}, [open])

	const orderedServices = useMemo(() => [...services].sort(compareServicesForList), [services])

	const counts = useMemo(() => {
		let active = 0
		let failed = 0
		for (const service of services) {
			if (service.state === ServiceStatus.Active) active += 1
			if (serviceLiveStatus(service) === "bad") failed += 1
		}
		return { total: services.length, active, failed }
	}, [services])

	const query = search.trim().toLowerCase()
	const filteredServices = useMemo(() => {
		if (!query) return orderedServices
		return orderedServices.filter((service) => {
			const state = ServiceStatusLabels[service.state] ?? ""
			const sub = ServiceSubStateLabels[service.sub] ?? ""
			return `${service.name} ${state} ${sub}`.toLowerCase().includes(query)
		})
	}, [orderedServices, query])

	return (
		<Sheet open={open} onOpenChange={onOpenChange}>
			<SheetContent className="w-full sm:max-w-120 overflow-hidden">
				<SheetHeader>
					<SheetTitle>Services</SheetTitle>
					<SheetDescription>
						{systemName ? `${systemName} · ` : ""}
						{counts.total} total · {counts.active} active · {counts.failed} failed
					</SheetDescription>
				</SheetHeader>
				<div className="px-4">
					<label htmlFor="map-services-search" className="sr-only">
						Search services
					</label>
					<Input
						id="map-services-search"
						type="search"
						value={search}
						onChange={(event) => setSearch(event.target.value)}
						placeholder="Search services"
						aria-label="Search services"
					/>
				</div>
				<div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
					{filteredServices.length === 0 ? (
						<p className="rounded-md bg-muted/40 p-3 text-sm text-muted-foreground">
							{services.length === 0 ? "No services reported for this system." : "No services match your search."}
						</p>
					) : (
						<ul className="flex flex-col gap-1">
							{filteredServices.map((service) => {
								const status = serviceLiveStatus(service)
								const stateLabel = ServiceStatusLabels[service.state] ?? "Unknown"
								const subStateLabel = ServiceSubStateLabels[service.sub] ?? "Unknown"
								return (
									<li key={service.id}>
										<button
											type="button"
											className="flex w-full items-center gap-2 rounded-md border bg-card px-2.5 py-2 text-left text-sm transition-colors hover:bg-accent/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
											onClick={() => onSelectService(service)}
											aria-label={`${service.name}, ${stateLabel} (${subStateLabel})`}
										>
											<StatusDot status={status} label={`${service.name}: ${LIVE_STATUS_LABELS[status]}`} />
											<span className="min-w-0 flex-1">
												<span className="block truncate font-medium">{service.name}</span>
												<span className="block truncate text-[11px] text-muted-foreground">
													{stateLabel} · {subStateLabel}
												</span>
											</span>
											<span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
												{formatServiceMetric(service)}
											</span>
										</button>
									</li>
								)
							})}
						</ul>
					)}
				</div>
			</SheetContent>
		</Sheet>
	)
}

export interface ServiceDetailDrawerProps {
	open: boolean
	onOpenChange: (open: boolean) => void
	service: SystemdRecord | null
}

function formatMemoryBytes(value: number | undefined): string | undefined {
	if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return undefined
	const formatted = formatBytes(value, false, undefined, false)
	return `${decimalString(formatted.value, formatted.value >= 10 ? 1 : 2)} ${formatted.unit}`
}

export function ServiceDetailDrawer({ open, onOpenChange, service }: ServiceDetailDrawerProps) {
	const systems = useStore($allSystemsById)
	const [details, setDetails] = useState<SystemdServiceDetails | null>(null)
	const [detailStatus, setDetailStatus] = useState<RequestStatus>("idle")
	const [detailError, setDetailError] = useState<string | null>(null)
	const [logsHtml, setLogsHtml] = useState("")
	const [logsStatus, setLogsStatus] = useState<RequestStatus>("idle")
	const [logsError, setLogsError] = useState<string | null>(null)
	const [isRefreshingLogs, setIsRefreshingLogs] = useState(false)
	const detailRequestId = useRef(0)
	const logsRequestId = useRef(0)

	const serviceId = service?.id
	const systemId = service?.system
	const serviceName = service?.name
	const canReadLogs = Boolean(systemId && systems[systemId]?.info?.jl)

	const loadDetails = useCallback(async () => {
		if (!systemId || !serviceName) return
		const requestId = ++detailRequestId.current
		setDetailStatus("loading")
		setDetailError(null)
		try {
			const nextDetails = await getServiceDetails(systemId, serviceName)
			if (requestId !== detailRequestId.current) return
			setDetails(nextDetails)
			setDetailStatus(nextDetails ? "ready" : "empty")
		} catch (err) {
			if (requestId !== detailRequestId.current) return
			console.error(err)
			setDetails(null)
			setDetailStatus("error")
			setDetailError(errorMessage(err))
		}
	}, [serviceName, systemId])

	const loadLogs = useCallback(
		async (refresh = false) => {
			if (!systemId || !serviceName || !canReadLogs) return
			const requestId = ++logsRequestId.current
			if (refresh) {
				setIsRefreshingLogs(true)
			} else {
				setLogsStatus("loading")
			}
			setLogsError(null)
			try {
				const html = await getServiceLogsHtml(systemId, serviceName)
				if (requestId !== logsRequestId.current) return
				setLogsHtml(html)
				setLogsStatus(html ? "ready" : "empty")
			} catch (err) {
				if (requestId !== logsRequestId.current) return
				console.error(err)
				setLogsStatus("error")
				setLogsError(errorMessage(err))
			} finally {
				if (requestId === logsRequestId.current) setIsRefreshingLogs(false)
			}
		},
		[canReadLogs, serviceName, systemId]
	)

	useEffect(() => {
		if (!open || !serviceId || !systemId || !serviceName) return
		setDetails(null)
		setDetailStatus("loading")
		setLogsHtml("")
		setLogsError(null)
		setLogsStatus(canReadLogs ? "loading" : "idle")
		loadDetails()
		if (canReadLogs) loadLogs()
		return () => {
			detailRequestId.current += 1
			logsRequestId.current += 1
		}
	}, [open, serviceId, systemId, serviceName, canReadLogs, loadDetails, loadLogs])

	if (!service) return null

	const status = serviceLiveStatus(service)
	const system = systems[service.system]
	const systemName = system?.name ?? service.system
	const systemHref = getPagePath($router, "system", { id: service.system })
	const stateLabel = ServiceStatusLabels[service.state] ?? "Unknown"
	const subStateLabel = ServiceSubStateLabels[service.sub] ?? "Unknown"
	const cpu = Number.isFinite(service.cpu) ? service.cpu : 0
	const memory = formatMemoryBytes(service.memory)
	const peakMemory = formatMemoryBytes(service.memPeak)

	const detailRows: { label: string; value: string }[] = []
	if (details) {
		if (details.Description) detailRows.push({ label: "Description", value: details.Description })
		if (details.LoadState) detailRows.push({ label: "Load state", value: details.LoadState })
		if (details.ActiveState) {
			detailRows.push({
				label: "Active state",
				value: details.SubState ? `${details.ActiveState} (${details.SubState})` : details.ActiveState,
			})
		}
		if (details.UnitFileState) detailRows.push({ label: "Unit file state", value: details.UnitFileState })
		if (details.FragmentPath) detailRows.push({ label: "Unit file", value: details.FragmentPath })
		if (typeof details.MainPID === "number" && details.MainPID > 0) {
			detailRows.push({ label: "Main PID", value: String(details.MainPID) })
		}
		if (typeof details.TasksCurrent === "number" && details.TasksCurrent >= 0) {
			detailRows.push({ label: "Tasks", value: String(details.TasksCurrent) })
		}
		const memoryCurrent = formatMemoryBytes(details.MemoryCurrent)
		if (memoryCurrent) detailRows.push({ label: "Memory current", value: memoryCurrent })
		const memoryLimit = formatMemoryBytes(details.MemoryLimit)
		if (memoryLimit) detailRows.push({ label: "Memory limit", value: memoryLimit })
		if (typeof details.NRestarts === "number") {
			detailRows.push({ label: "Restarts", value: String(details.NRestarts) })
		}
	}

	return (
		<Sheet open={open} onOpenChange={onOpenChange}>
			<SheetContent className="w-full sm:max-w-220 overflow-y-auto">
				<SheetHeader>
					<SheetTitle className="flex min-w-0 items-center gap-2">
						<StatusDot status={status} label={`${service.name}: ${LIVE_STATUS_LABELS[status]}`} />
						<span className="truncate">{service.name}</span>
					</SheetTitle>
					<SheetDescription className="flex flex-wrap items-center gap-x-2 gap-y-1">
						<Link className="hover:underline" href={systemHref}>
							{systemName}
						</Link>
						<span aria-hidden="true">·</span>
						<span>
							{stateLabel} · {subStateLabel}
						</span>
					</SheetDescription>
				</SheetHeader>
				<div className="flex min-w-0 flex-col gap-4 px-4 pb-4">
					<dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
						<div className="rounded-md border bg-muted/20 p-2">
							<dt className="text-[11px] text-muted-foreground">CPU</dt>
							<dd className="text-sm font-medium tabular-nums">{`${decimalString(cpu, cpu >= 10 ? 1 : 2)}%`}</dd>
						</div>
						<div className="rounded-md border bg-muted/20 p-2">
							<dt className="text-[11px] text-muted-foreground">Memory</dt>
							<dd className="truncate text-sm font-medium tabular-nums">{memory ?? "N/A"}</dd>
						</div>
						<div className="rounded-md border bg-muted/20 p-2">
							<dt className="text-[11px] text-muted-foreground">Peak memory</dt>
							<dd className="truncate text-sm font-medium tabular-nums">{peakMemory ?? "N/A"}</dd>
						</div>
					</dl>
					{detailStatus === "error" && (
						<Alert variant="destructive">
							<AlertTitle>Failed to load service details</AlertTitle>
							<AlertDescription>{detailError || "The service details request failed."}</AlertDescription>
						</Alert>
					)}
					{detailStatus === "loading" ? (
						<div
							className="flex items-center gap-2 rounded-md bg-muted/40 p-3 text-sm text-muted-foreground"
							aria-busy="true"
						>
							<LoaderCircleIcon className="size-4 animate-spin" />
							Loading details…
						</div>
					) : detailStatus === "empty" ? (
						<p className="rounded-md bg-muted/40 p-3 text-sm text-muted-foreground">No details found.</p>
					) : detailRows.length > 0 ? (
						<dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 rounded-md border p-3 text-sm">
							{detailRows.map((row) => (
								<div key={row.label} className="contents">
									<dt className="text-muted-foreground">{row.label}</dt>
									<dd className="min-w-0 break-words">{row.value}</dd>
								</div>
							))}
						</dl>
					) : null}
					{canReadLogs ? (
						<LogsSection
							title="Logs"
							logsHtml={logsHtml}
							status={logsStatus}
							error={logsError}
							isRefreshing={isRefreshingLogs}
							onRefresh={() => loadLogs(true)}
							onRetry={() => loadLogs()}
						/>
					) : (
						<section className="flex min-w-0 flex-col gap-2" aria-label="Logs">
							<h3 className="text-sm font-medium">Logs</h3>
							<p className="rounded-md bg-muted/40 p-3 text-sm text-muted-foreground">
								Journal logs are unavailable for this system.
							</p>
						</section>
					)}
					<div className="flex flex-wrap gap-2">
						<Button type="button" variant="outline" size="sm" onClick={() => loadDetails()}>
							Refresh details
						</Button>
						<Button type="button" variant="outline" size="sm" asChild>
							<Link href={systemHref}>Open system</Link>
						</Button>
					</div>
				</div>
			</SheetContent>
		</Sheet>
	)
}

export interface MonitorDrawerProps {
	open: boolean
	onOpenChange: (open: boolean) => void
	monitor: NetworkMonitorRecord | null
}

function formatLatency(microseconds: number | undefined): string {
	if (typeof microseconds !== "number" || !Number.isFinite(microseconds)) return "—"
	return formatMicroseconds(microseconds)
}

function formatPercent(value: number | undefined): string {
	if (typeof value !== "number" || !Number.isFinite(value)) return "—"
	return `${decimalString(value, Number.isInteger(value) ? 0 : 1)}%`
}

export function MonitorDrawer({ open, onOpenChange, monitor }: MonitorDrawerProps) {
	const systems = useStore($allSystemsById)
	const liveSystems = useStore($liveSystems)
	if (!monitor) return null

	const baseSystem = systems[monitor.system]
	const system = baseSystem ? mergeLiveSystem(baseSystem, liveSystems[baseSystem.id]) : undefined
	const systemName = system?.name ?? monitor.system
	const status = monitorLiveStatus(monitor, system?.status)
	const label = getMonitorLabel(monitor)
	const target = getMonitorTarget(monitor)
	const protocol = getMonitorProtocolLabel(monitor)
	const cert = monitor.certInfo
	const certDays = cert?.expires ? getCertDaysLeft(cert) : undefined
	const certLevel = certDays !== undefined ? getCertExpiryLevel(certDays) : undefined
	const certColor =
		certLevel === "critical" ? "text-red-500" : certLevel === "warning" ? "text-yellow-600 dark:text-yellow-500" : ""
	const monitorsHref = getPagePath($router, "monitors")

	const rows: { label: string; value: string }[] = [
		{ label: "Target", value: target },
		{ label: "Protocol", value: protocol.toUpperCase() },
		{ label: "System", value: systemName },
		{ label: "Status", value: monitor.enabled ? LIVE_STATUS_LABELS[status] : "Disabled" },
		{ label: "Latency", value: formatLatency(monitor.res) },
		{ label: "Loss", value: formatPercent(monitor.loss1h) },
	]
	if (monitor.port && monitor.protocol !== "http") rows.push({ label: "Port", value: String(monitor.port) })
	if (monitor.server) rows.push({ label: "DNS server", value: monitor.server })
	if (typeof monitor.interval === "number" && Number.isFinite(monitor.interval)) {
		rows.push({ label: "Interval", value: `${monitor.interval}s` })
	}
	if (monitor.certInfo?.expires) {
		const expires = formatShortDate(new Date(monitor.certInfo.expires).toISOString())
		const daysText =
			certDays !== undefined
				? certDays < 0
					? `Expired ${Math.abs(certDays)} day${Math.abs(certDays) === 1 ? "" : "s"} ago`
					: certDays === 0
						? "Expires today"
						: `Expires in ${certDays} day${certDays === 1 ? "" : "s"}`
				: ""
		rows.push({ label: "Certificate", value: `${daysText} (${expires})` })
		if (monitor.certInfo.issuer) rows.push({ label: "Issuer", value: monitor.certInfo.issuer })
	}

	return (
		<Sheet open={open} onOpenChange={onOpenChange}>
			<SheetContent className="w-full sm:max-w-120 overflow-y-auto">
				<SheetHeader>
					<SheetTitle className="flex min-w-0 items-center gap-2">
						<StatusDot status={status} label={`${label}: ${LIVE_STATUS_LABELS[status]}`} />
						<span className="truncate">{label}</span>
					</SheetTitle>
					<SheetDescription className="flex flex-wrap items-center gap-x-2 gap-y-1">
						<span>{protocol}</span>
						<span aria-hidden="true">·</span>
						<span className="truncate">{target}</span>
					</SheetDescription>
				</SheetHeader>
				<div className="flex min-w-0 flex-col gap-4 px-4 pb-4">
					<dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 rounded-md border p-3 text-sm">
						{rows.map((row) => (
							<div key={row.label} className="contents">
								<dt className="text-muted-foreground">{row.label}</dt>
								<dd className="min-w-0 break-words tabular-nums">{row.value}</dd>
							</div>
						))}
					</dl>
					{monitor.certInfo?.expires && (
						<p className={cn("text-sm", certColor)}>
							{certDays !== undefined && certDays < 0
								? `Certificate expired ${Math.abs(certDays)} day${Math.abs(certDays) === 1 ? "" : "s"} ago.`
								: certDays !== undefined
									? `Certificate expires in ${certDays} day${certDays === 1 ? "" : "s"}.`
									: "Certificate expiry is available."}
						</p>
					)}
					<div>
						<Button type="button" variant="outline" size="sm" asChild>
							<Link href={monitorsHref}>Open network monitors</Link>
						</Button>
					</div>
				</div>
			</SheetContent>
		</Sheet>
	)
}
