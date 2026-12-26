import type { ContainerRecord, NetworkMonitorRecord, SystemRecord, SystemdRecord } from "@/types"
import {
	containerLiveStatus,
	monitorLiveStatus,
	serviceLiveStatus,
	systemLiveStatus,
	type LiveStatus,
} from "@/features/live/status"

export interface MapModelInput {
	systems: Record<string, SystemRecord>
	containers: ContainerRecord[]
	services: SystemdRecord[]
	monitors: NetworkMonitorRecord[]
	query?: string
	systemId?: string
	problemsOnly?: boolean
}

export interface MapTotals {
	systems: number
	systemsUp: number
	systemsDown: number
	containers: number
	containersUnhealthy: number
	services: number
	servicesFailed: number
	monitors: number
	monitorsDown: number
}

export interface MapStackGroup {
	id: string
	name: string
	containers: ContainerRecord[]
}

export interface MapHostGroup {
	system: SystemRecord
	stacks: MapStackGroup[]
	services: SystemdRecord[]
	notableServices: SystemdRecord[]
	monitors: NetworkMonitorRecord[]
	problems: number
}

export interface MapModel {
	hosts: MapHostGroup[]
	totals: MapTotals
}

const NOTABLE_SERVICE_LIMIT = 6
const STANDALONE_STACK_NAME = "Standalone"

function safeNumber(value: number | undefined): number {
	return typeof value === "number" && Number.isFinite(value) ? value : 0
}

function isProblem(status: LiveStatus): boolean {
	return status === "bad" || status === "warn"
}

function compareStrings(a: string, b: string): number {
	return a.localeCompare(b)
}

function compareServices(a: SystemdRecord, b: SystemdRecord): number {
	const aFailed = serviceLiveStatus(a) === "bad"
	const bFailed = serviceLiveStatus(b) === "bad"
	if (aFailed !== bFailed) return aFailed ? -1 : 1
	const cpuDiff = safeNumber(b.cpu) - safeNumber(a.cpu)
	if (cpuDiff !== 0) return cpuDiff
	return compareStrings(a.name, b.name) || compareStrings(a.id ?? "", b.id ?? "")
}

function compareMonitors(a: NetworkMonitorRecord, b: NetworkMonitorRecord): number {
	const aLabel = a.name || a.target || a.id || ""
	const bLabel = b.name || b.target || b.id || ""
	return compareStrings(aLabel, bLabel) || compareStrings(a.id ?? "", b.id ?? "")
}

function groupBySystem<T extends { system: string }>(records: T[]): Map<string, T[]> {
	const groups = new Map<string, T[]>()
	for (const record of records) {
		const group = groups.get(record.system)
		if (group) {
			group.push(record)
		} else {
			groups.set(record.system, [record])
		}
	}
	return groups
}

function groupContainers(hostId: string, containers: ContainerRecord[]): MapStackGroup[] {
	const groups = new Map<string, { name: string; standalone: boolean; containers: ContainerRecord[] }>()
	for (const container of containers) {
		const rawStack = (container.stack ?? "").trim()
		const standalone = rawStack === ""
		const key = standalone ? "" : rawStack
		let group = groups.get(key)
		if (!group) {
			group = {
				name: standalone ? STANDALONE_STACK_NAME : rawStack,
				standalone,
				containers: [],
			}
			groups.set(key, group)
		}
		group.containers.push(container)
	}

	return [...groups.values()]
		.sort((a, b) => {
			if (a.standalone !== b.standalone) return a.standalone ? 1 : -1
			return compareStrings(a.name, b.name)
		})
		.map((group) => ({
			id: group.standalone ? `${hostId}:standalone` : `${hostId}:stack:${group.name}`,
			name: group.name,
			containers: [...group.containers].sort(
				(a, b) => compareStrings(a.name, b.name) || compareStrings(a.id ?? "", b.id ?? "")
			),
		}))
}

function computeTotals(input: MapModelInput, systems: SystemRecord[]): MapTotals {
	const containers = input.containers ?? []
	const services = input.services ?? []
	const monitors = input.monitors ?? []
	const systemsById = input.systems ?? {}
	const systemStatus = (systemId: string) => systemsById[systemId]?.status

	return {
		systems: systems.length,
		systemsUp: systems.filter((system) => system.status === "up").length,
		systemsDown: systems.filter((system) => system.status === "down").length,
		containers: containers.length,
		containersUnhealthy: containers.filter((container) => containerLiveStatus(container) === "bad").length,
		services: services.length,
		servicesFailed: services.filter((service) => serviceLiveStatus(service) === "bad").length,
		monitors: monitors.length,
		monitorsDown: monitors.filter((monitor) => monitorLiveStatus(monitor, systemStatus(monitor.system)) === "bad")
			.length,
	}
}

function matchesQuery(query: string, value: string | undefined): boolean {
	return Boolean(query && value && value.toLowerCase().includes(query))
}

export function buildMapModel(input: MapModelInput): MapModel {
	const systemsRecord = input.systems ?? {}
	const allSystems = Object.values(systemsRecord).filter(Boolean)
	const knownSystems = new Set<string>()
	for (const [key, system] of Object.entries(systemsRecord)) {
		if (!system) continue
		if (key) knownSystems.add(key)
		if (system.id) knownSystems.add(system.id)
	}
	const allContainers = (input.containers ?? []).filter((container) => knownSystems.has(container.system))
	const allServices = (input.services ?? []).filter((service) => knownSystems.has(service.system))
	const allMonitors = (input.monitors ?? []).filter((monitor) => knownSystems.has(monitor.system))

	const totals = computeTotals(
		{ ...input, containers: allContainers, services: allServices, monitors: allMonitors },
		allSystems
	)

	const containersBySystem = groupBySystem(allContainers)
	const servicesBySystem = groupBySystem(allServices)
	const monitorsBySystem = groupBySystem(allMonitors)

	const query = (input.query ?? "").trim().toLowerCase()
	const filterSystemId = input.systemId?.trim()
	const problemsOnly = Boolean(input.problemsOnly)

	const hosts: MapHostGroup[] = []
	const sortedSystems = Object.entries(systemsRecord)
		.filter((entry): entry is [string, SystemRecord] => Boolean(entry[1]))
		.sort(([, a], [, b]) => compareStrings(a.name ?? "", b.name ?? "") || compareStrings(a.id ?? "", b.id ?? ""))

	for (const [key, system] of sortedSystems) {
		const systemId = system.id || key
		if (filterSystemId && systemId !== filterSystemId && key !== filterSystemId) continue

		const allHostContainers = containersBySystem.get(systemId) ?? containersBySystem.get(key) ?? []
		const allHostServices = [...(servicesBySystem.get(systemId) ?? servicesBySystem.get(key) ?? [])].sort(
			compareServices
		)
		const allHostMonitors = [...(monitorsBySystem.get(systemId) ?? monitorsBySystem.get(key) ?? [])].sort(
			compareMonitors
		)

		let stacks = groupContainers(systemId, allHostContainers)
		let services = allHostServices
		let monitors = allHostMonitors

		if (query) {
			const hostMatches = matchesQuery(query, system.name)
			if (!hostMatches) {
				stacks = stacks.flatMap((stack) => {
					if (matchesQuery(query, stack.name)) return [stack]
					const containers = stack.containers.filter((container) => matchesQuery(query, container.name))
					return containers.length > 0 ? [{ ...stack, containers }] : []
				})
				services = services.filter((service) => matchesQuery(query, service.name))
				monitors = monitors.filter(
					(monitor) => matchesQuery(query, monitor.name) || matchesQuery(query, monitor.target)
				)
				if (stacks.length === 0 && services.length === 0 && monitors.length === 0) continue
			}
		}

		const systemProblem = isProblem(systemLiveStatus(system.status))

		if (problemsOnly) {
			stacks = stacks
				.map((stack) => ({
					...stack,
					containers: stack.containers.filter((container) => isProblem(containerLiveStatus(container))),
				}))
				.filter((stack) => stack.containers.length > 0)
			services = services.filter((service) => isProblem(serviceLiveStatus(service)))
			monitors = monitors.filter((monitor) => isProblem(monitorLiveStatus(monitor, system.status)))

			const childProblems =
				stacks.reduce((count, stack) => count + stack.containers.length, 0) + services.length + monitors.length
			if (!systemProblem && childProblems === 0) continue

			hosts.push({
				system,
				stacks,
				services,
				notableServices: services.slice(0, NOTABLE_SERVICE_LIMIT),
				monitors,
				problems: (systemProblem ? 1 : 0) + childProblems,
			})
			continue
		}

		const problems =
			(systemProblem ? 1 : 0) +
			stacks.reduce(
				(count, stack) =>
					count + stack.containers.filter((container) => isProblem(containerLiveStatus(container))).length,
				0
			) +
			services.filter((service) => isProblem(serviceLiveStatus(service))).length +
			monitors.filter((monitor) => isProblem(monitorLiveStatus(monitor, system.status))).length

		hosts.push({
			system,
			stacks,
			services,
			notableServices: services.slice(0, NOTABLE_SERVICE_LIMIT),
			monitors,
			problems,
		})
	}

	return { hosts, totals }
}
