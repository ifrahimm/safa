import { CheckIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { type LiveSnapshot, type NodeBinding, resolveBinding } from "@/features/live/bindings"
import {
	type BindingOption,
	containerBindingOptions,
	monitorBindingOptions,
	serviceBindingOptions,
	systemBindingOptions,
} from "./binding-options"

type BindingKind = "none" | NodeBinding["kind"]

const KIND_OPTIONS: { value: BindingKind; label: string }[] = [
	{ value: "none", label: "None" },
	{ value: "system", label: "System" },
	{ value: "container", label: "Container" },
	{ value: "service", label: "Systemd service" },
	{ value: "monitor", label: "Network monitor" },
]

const KIND_LABELS: Record<BindingKind, string> = {
	none: "None",
	system: "System",
	container: "Container",
	service: "Systemd service",
	monitor: "Network monitor",
}

export interface BindingPickerProps {
	idPrefix: string
	binding: NodeBinding | undefined
	snapshot: LiveSnapshot
	onChange: (binding: NodeBinding | undefined) => void
}

function bindingSystemId(binding: NodeBinding | undefined): string {
	if (!binding) return ""
	if (binding.kind === "system" || binding.kind === "container" || binding.kind === "service") {
		return binding.systemId
	}
	return ""
}

function bindingKey(binding: NodeBinding): string {
	switch (binding.kind) {
		case "system":
			return `system:${binding.systemId}`
		case "container":
			return `container:${binding.systemId}:${binding.containerName}`
		case "service":
			return `service:${binding.systemId}:${binding.serviceName}`
		case "monitor":
			return `monitor:${binding.monitorId}`
	}
}

function sameBinding(a: NodeBinding | undefined, b: NodeBinding | undefined): boolean {
	if (!a || !b) return a === b
	return bindingKey(a) === bindingKey(b)
}

function firstSystemId(snapshot: LiveSnapshot): string {
	const option = systemBindingOptions(snapshot)[0]
	return option?.value.kind === "system" ? option.value.systemId : ""
}

function labelForBinding(binding: NodeBinding, snapshot: LiveSnapshot, systemOptions: BindingOption[]): string {
	switch (binding.kind) {
		case "system":
			return (
				systemOptions.find((option) => option.value.kind === "system" && option.value.systemId === binding.systemId)
					?.label ?? binding.systemId
			)
		case "container":
			return (
				containerBindingOptions(snapshot, binding.systemId).find(
					(option) =>
						option.value.kind === "container" &&
						option.value.systemId === binding.systemId &&
						option.value.containerName === binding.containerName
				)?.label ?? binding.containerName
			)
		case "service":
			return (
				serviceBindingOptions(snapshot, binding.systemId).find(
					(option) =>
						option.value.kind === "service" &&
						option.value.systemId === binding.systemId &&
						option.value.serviceName === binding.serviceName
				)?.label ?? binding.serviceName
			)
		case "monitor":
			return (
				monitorBindingOptions(snapshot).find(
					(option) => option.value.kind === "monitor" && option.value.monitorId === binding.monitorId
				)?.label ?? binding.monitorId
			)
	}
}

export function BindingPicker({ idPrefix, binding, snapshot, onChange }: BindingPickerProps) {
	const [kind, setKind] = useState<BindingKind>(binding?.kind ?? "none")
	const [systemId, setSystemId] = useState<string>(() => bindingSystemId(binding) || firstSystemId(snapshot))
	const lastEmittedRef = useRef<NodeBinding | undefined>(binding)

	useEffect(() => {
		const lastEmitted = lastEmittedRef.current
		if (binding === lastEmitted || sameBinding(binding, lastEmitted)) {
			lastEmittedRef.current = binding
			return
		}
		lastEmittedRef.current = binding
		setKind(binding?.kind ?? "none")
		if (binding && "systemId" in binding) setSystemId(binding.systemId)
	}, [binding])

	const systemOptions = systemBindingOptions(snapshot)
	const monitorOptions = monitorBindingOptions(snapshot)
	const defaultSystemId = systemId || firstSystemId(snapshot)
	const hasSystem = systemOptions.some(
		(option) => option.value.kind === "system" && option.value.systemId === defaultSystemId
	)

	let entityOptions: BindingOption[] = []
	if (kind === "system") {
		entityOptions = systemOptions
	} else if (kind === "container") {
		entityOptions = containerBindingOptions(snapshot, defaultSystemId)
	} else if (kind === "service") {
		entityOptions = serviceBindingOptions(snapshot, defaultSystemId)
	} else if (kind === "monitor") {
		entityOptions = monitorOptions
	}

	const emit = (next: NodeBinding | undefined) => {
		if (sameBinding(next, binding)) {
			lastEmittedRef.current = binding
			return
		}
		lastEmittedRef.current = next
		onChange(next)
	}

	const handleKindChange = (value: string) => {
		const nextKind = value as BindingKind
		setKind(nextKind)
		if (nextKind === "none") {
			emit(undefined)
			return
		}
		if (nextKind === "system") {
			emit(systemOptions[0]?.value)
			return
		}
		if (nextKind === "monitor") {
			emit(monitorOptions[0]?.value)
			return
		}
		const nextSystemId = defaultSystemId
		if (nextSystemId !== systemId) setSystemId(nextSystemId)
		if (!nextSystemId) {
			emit(undefined)
			return
		}
		const nextOptions =
			nextKind === "container"
				? containerBindingOptions(snapshot, nextSystemId)
				: serviceBindingOptions(snapshot, nextSystemId)
		emit(nextOptions[0]?.value)
	}

	const handleSystemChange = (nextSystemId: string) => {
		setSystemId(nextSystemId)
		if (kind === "container") {
			emit(containerBindingOptions(snapshot, nextSystemId)[0]?.value)
		} else if (kind === "service") {
			emit(serviceBindingOptions(snapshot, nextSystemId)[0]?.value)
		}
	}

	const currentKey = binding ? bindingKey(binding) : ""
	const matchingOption = entityOptions.find((option) => bindingKey(option.value) === currentKey)

	const handleEntityChange = (value: string) => {
		const option = entityOptions.find((entry) => bindingKey(entry.value) === value)
		if (!option) return
		if (option.value.kind === "system") setSystemId(option.value.systemId)
		emit(option.value)
	}

	const selectedLabel = binding ? labelForBinding(binding, snapshot, systemOptions) : ""
	const unresolved = binding !== undefined && resolveBinding(binding, snapshot).resolved === false

	const entityLabel = KIND_LABELS[kind === "none" ? "system" : kind]
	const emptyEntityMessage =
		kind === "system"
			? "No systems available."
			: kind === "container"
				? "No containers on this system."
				: kind === "service"
					? "No systemd services on this system."
					: kind === "monitor"
						? "No network monitors available."
						: ""

	return (
		<div className="flex flex-col gap-3">
			<div className="flex flex-col gap-1.5">
				<Label htmlFor={`${idPrefix}-kind`}>Binding</Label>
				<Select value={kind} onValueChange={handleKindChange}>
					<SelectTrigger id={`${idPrefix}-kind`}>
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						{KIND_OPTIONS.map((option) => (
							<SelectItem key={option.value} value={option.value}>
								{option.label}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</div>

			{(kind === "container" || kind === "service") && (
				<div className="flex flex-col gap-1.5">
					<Label htmlFor={`${idPrefix}-system`}>System</Label>
					<Select value={hasSystem ? defaultSystemId : ""} onValueChange={handleSystemChange}>
						<SelectTrigger id={`${idPrefix}-system`}>
							<SelectValue placeholder={systemOptions.length ? "Select a system" : "No systems available"} />
						</SelectTrigger>
						<SelectContent>
							{systemOptions.map((option) =>
								option.value.kind === "system" ? (
									<SelectItem key={bindingKey(option.value)} value={option.value.systemId}>
										{option.label}
									</SelectItem>
								) : null
							)}
						</SelectContent>
					</Select>
				</div>
			)}

			{kind !== "none" && (
				<div className="flex flex-col gap-1.5">
					<Label>{entityLabel}</Label>
					<div className="overflow-hidden rounded-md border">
						<Command key={`${kind}:${defaultSystemId}`} label={entityLabel} className="bg-transparent">
							<CommandInput
								autoComplete="off"
								disabled={entityOptions.length === 0}
								placeholder={
									entityOptions.length === 0
										? emptyEntityMessage
										: binding && !matchingOption
											? "Not found in Safa data"
											: `Search ${entityLabel.toLowerCase()}...`
								}
							/>
							<CommandList className="max-h-48">
								<CommandEmpty>{entityOptions.length === 0 ? emptyEntityMessage : "No matching options."}</CommandEmpty>
								{entityOptions.map((option) => {
									const key = bindingKey(option.value)
									const isSelected = key === currentKey
									return (
										<CommandItem
											key={key}
											value={key}
											keywords={[option.label]}
											onSelect={() => handleEntityChange(key)}
											data-bound={isSelected ? "true" : undefined}
											className="justify-between"
										>
											<span className="truncate">{option.label}</span>
											{isSelected && <CheckIcon className="size-4 shrink-0 text-primary" aria-hidden="true" />}
										</CommandItem>
									)
								})}
							</CommandList>
						</Command>
					</div>
				</div>
			)}

			{binding && selectedLabel && (
				<p className="text-xs text-muted-foreground">
					Selected: <span className="font-medium text-foreground">{selectedLabel}</span>
				</p>
			)}

			{unresolved && (
				<p role="alert" className="text-xs font-medium text-amber-700 dark:text-amber-400">
					Not found in Safa data
				</p>
			)}
		</div>
	)
}
