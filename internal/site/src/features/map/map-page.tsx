import { useStore } from "@nanostores/react"
import { getPagePath } from "@nanostores/router"
import { ReactFlowProvider } from "@xyflow/react"
import { LoaderCircleIcon, MonitorPlayIcon } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { $router, navigate } from "@/components/router"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { KioskShell, clearKioskSearch, isKioskSearch } from "@/features/canvas/kiosk"
import { useLiveData } from "@/features/live/use-live-data"
import { $systemsLoaded } from "@/lib/stores"
import { cn } from "@/lib/utils"
import { MapCanvas } from "./map-canvas"
import { ContainerDrawer, MonitorDrawer, ServiceDetailDrawer, ServicesDrawer } from "./map-drawer"
import { buildMapLayout } from "./map-layout"
import { type MapTotals, buildMapModel } from "./map-model"

function useDebouncedValue<T>(value: T, delayMs: number): T {
	const [debounced, setDebounced] = useState(value)
	useEffect(() => {
		const timeout = setTimeout(() => setDebounced(value), delayMs)
		return () => clearTimeout(timeout)
	}, [value, delayMs])
	return debounced
}

function SummaryItem({ label, value, tone }: { label: string; value: string; tone?: "bad" | "warn" }) {
	return (
		<div className="flex max-w-full flex-wrap items-baseline gap-1.5 rounded-md border bg-card px-2.5 py-1.5 text-sm">
			<span className="text-xs text-muted-foreground">{label}</span>
			<span
				className={cn(
					"font-medium tabular-nums",
					tone === "bad" && "text-red-600 dark:text-red-400",
					tone === "warn" && "text-yellow-600 dark:text-yellow-500"
				)}
			>
				{value}
			</span>
		</div>
	)
}

function SummaryStrip({ totals, pausedSystems }: { totals: MapTotals; pausedSystems: number }) {
	return (
		<section className="flex flex-wrap gap-2" aria-label="Live summary">
			<SummaryItem
				label="Systems"
				value={`${totals.systemsUp} up · ${totals.systemsDown} down${pausedSystems > 0 ? ` · ${pausedSystems} paused` : ""}`}
				tone={totals.systemsDown > 0 ? "bad" : undefined}
			/>
			<SummaryItem
				label="Containers"
				value={`${totals.containers} total · ${totals.containersUnhealthy} unhealthy`}
				tone={totals.containersUnhealthy > 0 ? "bad" : undefined}
			/>
			<SummaryItem
				label="Services"
				value={`${totals.servicesFailed} failed · ${totals.services} total`}
				tone={totals.servicesFailed > 0 ? "bad" : undefined}
			/>
			<SummaryItem
				label="Monitors"
				value={`${totals.monitorsDown} down · ${totals.monitors} total`}
				tone={totals.monitorsDown > 0 ? "bad" : undefined}
			/>
		</section>
	)
}

function MapState({
	title,
	description,
	loading = false,
	error = false,
}: {
	title: string
	description?: string
	loading?: boolean
	error?: boolean
}) {
	return (
		<div
			role={error ? "alert" : loading ? "status" : undefined}
			className="flex min-h-[280px] flex-1 flex-col items-center justify-center gap-2 p-6 text-center"
		>
			{loading && <LoaderCircleIcon className="size-8 animate-spin text-muted-foreground" />}
			<p className="text-sm font-medium">{title}</p>
			{description && <p className="max-w-md text-sm text-muted-foreground">{description}</p>}
		</div>
	)
}

export default function MapPage() {
	const live = useLiveData()
	const systemsLoaded = useStore($systemsLoaded)
	const [query, setQuery] = useState("")
	const [systemId, setSystemId] = useState("all")
	const [problemsOnly, setProblemsOnly] = useState(false)
	const [activeContainerId, setActiveContainerId] = useState<string | null>(null)
	const [servicesSystemId, setServicesSystemId] = useState<string | null>(null)
	const [activeServiceId, setActiveServiceId] = useState<string | null>(null)
	const [activeMonitorId, setActiveMonitorId] = useState<string | null>(null)
	const [kiosk, setKiosk] = useState(() => typeof window !== "undefined" && isKioskSearch(window.location.search))

	const handlePresent = () => {
		setKiosk(true)
		if (typeof window === "undefined") return
		const params = new URLSearchParams(window.location.search)
		params.set("kiosk", "1")
		window.history.replaceState(null, "", `${window.location.pathname}?${params.toString()}`)
	}

	const handleExitKiosk = () => {
		setKiosk(false)
		if (typeof window === "undefined") return
		window.history.replaceState(null, "", window.location.pathname + clearKioskSearch(window.location.search))
	}

	useEffect(() => {
		document.title = "Map / Safa"
	}, [])

	const sortedSystems = useMemo(
		() =>
			Object.values(live.systems).sort(
				(a, b) => (a.name || a.id).localeCompare(b.name || b.id) || a.id.localeCompare(b.id)
			),
		[live.systems]
	)

	useEffect(() => {
		if (systemId !== "all" && !live.systems[systemId]) setSystemId("all")
	}, [systemId, live.systems])

	const model = useMemo(
		() =>
			buildMapModel({
				systems: live.systems,
				containers: live.containers,
				services: live.services,
				monitors: live.monitors,
				query,
				systemId: systemId === "all" ? undefined : systemId,
				problemsOnly,
			}),
		[live.systems, live.containers, live.services, live.monitors, query, systemId, problemsOnly]
	)

	const layout = useMemo(
		() =>
			buildMapLayout(model, {
				systems: live.systems,
				containers: live.containers,
				services: live.services,
				monitors: live.monitors,
			}),
		[model, live.systems, live.containers, live.services, live.monitors]
	)

	const debouncedQuery = useDebouncedValue(query.trim().toLowerCase(), 250)
	const fitSignature = `${systemId}|${problemsOnly ? "problems" : "all"}|${debouncedQuery}|${kiosk ? "kiosk" : "normal"}`

	const activeContainer = useMemo(
		() =>
			activeContainerId ? (live.containers.find((container) => container.id === activeContainerId) ?? null) : null,
		[activeContainerId, live.containers]
	)
	const activeService = useMemo(
		() => (activeServiceId ? (live.services.find((service) => service.id === activeServiceId) ?? null) : null),
		[activeServiceId, live.services]
	)
	const activeMonitor = useMemo(
		() => (activeMonitorId ? (live.monitors.find((monitor) => monitor.id === activeMonitorId) ?? null) : null),
		[activeMonitorId, live.monitors]
	)
	const servicesForDrawer = useMemo(
		() => (servicesSystemId ? live.services.filter((service) => service.system === servicesSystemId) : []),
		[live.services, servicesSystemId]
	)

	const loading = live.loading || !systemsLoaded
	const hasSystems = sortedSystems.length > 0
	const pausedSystems = sortedSystems.filter((system) => system.status === "paused").length
	const hasActiveFilters = query.trim() !== "" || systemId !== "all" || problemsOnly
	const showCanvas = !loading && !(live.error && !hasSystems) && model.hosts.length > 0

	const errorBanner = live.error && hasSystems && (
		<div
			role="alert"
			className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive"
		>
			Some live data could not be loaded: {live.error}
		</div>
	)

	const canvasElement = (
		<ReactFlowProvider key={fitSignature}>
			<MapCanvas
				nodes={layout.nodes}
				edges={layout.edges}
				onHostClick={(host) => navigate(getPagePath($router, "system", { id: host.system.id }))}
				onContainerClick={(container) => setActiveContainerId(container.id)}
				onServicesClick={(host) => setServicesSystemId(host.system.id)}
				onMonitorClick={(monitor) => setActiveMonitorId(monitor.id)}
			/>
		</ReactFlowProvider>
	)

	const canvasContent = showCanvas ? (
		kiosk ? (
			<div className="relative min-h-0 w-full flex-1 overflow-hidden rounded-lg border bg-card">
				<div className="absolute inset-0">{canvasElement}</div>
			</div>
		) : (
			<div className="h-[70dvh] min-h-[420px] w-full overflow-hidden rounded-lg border bg-card">{canvasElement}</div>
		)
	) : loading ? (
		<div className="flex flex-1 rounded-lg border bg-card">
			<MapState title="Loading map…" loading />
		</div>
	) : live.error && !hasSystems ? (
		<div className="flex flex-1 rounded-lg border bg-card">
			<MapState title="Unable to load live data" description={live.error} error />
		</div>
	) : (
		<div className="flex flex-1 rounded-lg border bg-card">
			<MapState
				title={hasSystems && hasActiveFilters ? "No hosts match the current filters." : "No systems yet."}
				description={
					hasSystems && hasActiveFilters
						? "Try clearing the search or turning off Problems only."
						: "Add a system in Safa to see it on the map."
				}
			/>
		</div>
	)

	return (
		<div className="flex min-w-0 flex-col gap-4 py-2">
			{kiosk ? (
				<KioskShell onExit={handleExitKiosk}>
					<div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-3">
						<div className="shrink-0 pe-24">
							<SummaryStrip totals={model.totals} pausedSystems={pausedSystems} />
						</div>
						{errorBanner}
						<div className="flex min-h-0 flex-1 flex-col overflow-hidden">{canvasContent}</div>
					</div>
				</KioskShell>
			) : (
				<>
					<header className="flex min-w-0 flex-col gap-3">
						<div className="flex flex-wrap items-center gap-2">
							<h1 className="text-2xl font-semibold tracking-tight">Map</h1>
							<Button type="button" variant="outline" size="sm" className="ms-auto" onClick={handlePresent}>
								<MonitorPlayIcon className="me-2 size-4" />
								Present
							</Button>
						</div>
						<SummaryStrip totals={model.totals} pausedSystems={pausedSystems} />
						<div className="flex min-w-0 flex-wrap items-center gap-2">
							<div className="min-w-52 flex-1 sm:max-w-72">
								<label htmlFor="map-search" className="sr-only">
									Search map
								</label>
								<Input
									id="map-search"
									type="search"
									value={query}
									onChange={(event) => setQuery(event.target.value)}
									placeholder="Search hosts, stacks, containers, services, monitors"
									aria-label="Search map"
								/>
							</div>
							<div className="flex items-center gap-2">
								<label htmlFor="map-system-filter" className="text-sm text-muted-foreground">
									System
								</label>
								<Select value={systemId} onValueChange={setSystemId}>
									<SelectTrigger id="map-system-filter" className="w-36 sm:w-44" aria-label="System filter">
										<SelectValue placeholder="All systems" />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="all">All systems</SelectItem>
										{sortedSystems.map((system) => (
											<SelectItem key={system.id} value={system.id}>
												{system.name || system.id}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
							<div className="flex items-center gap-2">
								<Switch
									id="map-problems-only"
									checked={problemsOnly}
									onCheckedChange={setProblemsOnly}
									aria-label="Problems only"
								/>
								<label htmlFor="map-problems-only" className="cursor-pointer text-sm">
									Problems only
								</label>
							</div>
						</div>
					</header>

					{errorBanner}
					{canvasContent}
				</>
			)}

			<ContainerDrawer
				open={activeContainer !== null}
				onOpenChange={(open) => {
					if (!open) setActiveContainerId(null)
				}}
				container={activeContainer}
			/>
			<ServicesDrawer
				open={servicesSystemId !== null}
				onOpenChange={(open) => {
					if (!open) setServicesSystemId(null)
				}}
				systemName={servicesSystemId ? (live.systems[servicesSystemId]?.name ?? servicesSystemId) : ""}
				services={servicesForDrawer}
				onSelectService={(service) => {
					setServicesSystemId(null)
					setActiveServiceId(service.id)
				}}
			/>
			<ServiceDetailDrawer
				open={activeService !== null}
				onOpenChange={(open) => {
					if (!open) setActiveServiceId(null)
				}}
				service={activeService}
			/>
			<MonitorDrawer
				open={activeMonitor !== null}
				onOpenChange={(open) => {
					if (!open) setActiveMonitorId(null)
				}}
				monitor={activeMonitor}
			/>
		</div>
	)
}
