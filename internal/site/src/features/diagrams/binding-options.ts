import type { LiveSnapshot, NodeBinding } from "@/features/live/bindings"

export interface BindingOption {
	value: NodeBinding
	label: string
}

function compareLabels(a: BindingOption, b: BindingOption): number {
	return a.label.localeCompare(b.label)
}

function trimmed(value: string | undefined): string {
	return typeof value === "string" ? value.trim() : ""
}

export function systemBindingOptions(snapshot: LiveSnapshot): BindingOption[] {
	const systems = Object.values(snapshot.systems ?? {})
	return systems
		.map((system): BindingOption => {
			const label = trimmed(system.name) || trimmed(system.id)
			return { value: { kind: "system", systemId: system.id }, label }
		})
		.sort(compareLabels)
}

export function containerBindingOptions(snapshot: LiveSnapshot, systemId: string): BindingOption[] {
	const seen = new Set<string>()
	const options: BindingOption[] = []
	for (const container of snapshot.containers ?? []) {
		if (container.system !== systemId) continue
		const name = trimmed(container.name)
		if (!name || seen.has(name)) continue
		seen.add(name)
		options.push({
			value: { kind: "container", systemId, containerName: name },
			label: name,
		})
	}
	return options.sort(compareLabels)
}

export function serviceBindingOptions(snapshot: LiveSnapshot, systemId: string): BindingOption[] {
	const seen = new Set<string>()
	const options: BindingOption[] = []
	for (const service of snapshot.services ?? []) {
		if (service.system !== systemId) continue
		const name = trimmed(service.name)
		if (!name || seen.has(name)) continue
		seen.add(name)
		options.push({
			value: { kind: "service", systemId, serviceName: name },
			label: name,
		})
	}
	return options.sort(compareLabels)
}

export function monitorBindingOptions(snapshot: LiveSnapshot): BindingOption[] {
	const seen = new Set<string>()
	const options: BindingOption[] = []
	for (const monitor of snapshot.monitors ?? []) {
		if (!monitor.id || seen.has(monitor.id)) continue
		seen.add(monitor.id)
		const name = trimmed(monitor.name)
		const target = trimmed(monitor.target)
		let label = target
		if (name) label = target ? `${name} (${target})` : name
		if (!label) label = monitor.id
		options.push({
			value: { kind: "monitor", monitorId: monitor.id },
			label,
		})
	}
	return options.sort(compareLabels)
}
