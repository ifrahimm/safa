import { Trash2Icon } from "lucide-react"
import { type JSX, useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { StatusDot } from "@/features/canvas/status-dot"
import { type LiveSnapshot, resolveBinding } from "@/features/live/bindings"
import { LIVE_STATUS_LABELS } from "@/features/live/status"
import { BindingPicker } from "./binding-picker"
import type { DiagramSelection } from "./canvas-model"
import {
	DIAGRAM_EDGE_STYLES,
	DIAGRAM_ICONS,
	DIAGRAM_NODE_TYPES,
	DIAGRAM_ZONE_COLORS,
	type DiagramCardNode,
	type DiagramDocument,
	type DiagramEdge,
	type DiagramEdgeStyle,
	type DiagramIcon,
	type DiagramNodeType,
	type DiagramZoneColor,
	type DiagramZoneNode,
} from "./document"

export interface DiagramInspectorProps {
	document: DiagramDocument
	selection: DiagramSelection | null
	snapshot: LiveSnapshot
	onPatchNode: (id: string, patch: Partial<DiagramCardNode["data"]>) => void
	onPatchZone: (id: string, patch: Partial<DiagramZoneNode["data"]>) => void
	onPatchEdge: (id: string, patch: Partial<Pick<DiagramEdge, "label" | "style">>) => void
	onDeleteSelection: () => void
}

interface CommitTextInputProps {
	id: string
	label: string
	value: string
	onCommit: (value: string) => void
	required?: boolean
	requiredMessage?: string
	placeholder?: string
}

function CommitTextInput({
	id,
	label,
	value,
	onCommit,
	required = false,
	requiredMessage = "This field is required",
	placeholder,
}: CommitTextInputProps) {
	const [draft, setDraft] = useState(value)
	const [error, setError] = useState<string | null>(null)
	const valueRef = useRef(value)

	useEffect(() => {
		if (valueRef.current === value) return
		valueRef.current = value
		setDraft(value)
		setError(null)
	}, [value])

	const commit = () => {
		const trimmed = draft.trim()
		if (required && !trimmed) {
			setError(requiredMessage)
			return
		}
		if (trimmed === value.trim()) {
			setDraft(value)
			setError(null)
			return
		}
		setError(null)
		onCommit(trimmed)
	}

	return (
		<div className="flex flex-col gap-1.5">
			<Label htmlFor={id}>{label}</Label>
			<Input
				id={id}
				value={draft}
				placeholder={placeholder}
				onChange={(event) => {
					setDraft(event.target.value)
					if (error) setError(null)
				}}
				onBlur={commit}
				onKeyDown={(event) => {
					if (event.key === "Enter") {
						event.preventDefault()
						commit()
					} else if (event.key === "Escape") {
						setDraft(value)
						setError(null)
					}
				}}
				aria-invalid={error ? true : undefined}
				aria-describedby={error ? `${id}-error` : undefined}
			/>
			{error && (
				<p id={`${id}-error`} role="alert" className="text-xs text-destructive">
					{error}
				</p>
			)}
		</div>
	)
}

function NodeInspector({
	node,
	snapshot,
	onPatchNode,
	onDeleteSelection,
}: {
	node: DiagramCardNode
	snapshot: LiveSnapshot
	onPatchNode: DiagramInspectorProps["onPatchNode"]
	onDeleteSelection: () => void
}) {
	const idPrefix = `node-${node.id}`
	const live = resolveBinding(node.data.binding, snapshot)
	const status = live.status
	const statusLabel = LIVE_STATUS_LABELS[status]

	return (
		<div className="flex flex-col gap-4">
			<div>
				<h2 className="text-sm font-semibold">Node</h2>
				<p className="truncate text-xs text-muted-foreground" title={node.id}>
					{node.id}
				</p>
			</div>

			<CommitTextInput
				id={`${idPrefix}-label`}
				label="Label"
				value={node.data.label}
				required
				requiredMessage="Label is required"
				placeholder="Node label"
				onCommit={(value) => onPatchNode(node.id, { label: value })}
			/>

			<CommitTextInput
				id={`${idPrefix}-sublabel`}
				label="Sublabel"
				value={node.data.sublabel ?? ""}
				placeholder="Optional sublabel"
				onCommit={(value) => onPatchNode(node.id, { sublabel: value || undefined })}
			/>

			<div className="flex flex-col gap-1.5">
				<Label htmlFor={`${idPrefix}-type`}>Type</Label>
				<Select
					value={node.data.type}
					onValueChange={(value) => onPatchNode(node.id, { type: value as DiagramNodeType })}
				>
					<SelectTrigger id={`${idPrefix}-type`}>
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						{DIAGRAM_NODE_TYPES.map((type) => (
							<SelectItem key={type} value={type}>
								{type}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</div>

			<div className="flex flex-col gap-1.5">
				<Label htmlFor={`${idPrefix}-icon`}>Icon</Label>
				<Select
					value={node.data.icon ?? "none"}
					onValueChange={(value) =>
						onPatchNode(node.id, {
							icon: value === "none" ? undefined : (value as DiagramIcon),
						})
					}
				>
					<SelectTrigger id={`${idPrefix}-icon`}>
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value="none">None</SelectItem>
						{DIAGRAM_ICONS.map((icon) => (
							<SelectItem key={icon} value={icon}>
								{icon}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</div>

			<div className="flex items-center gap-2">
				<Checkbox
					id={`${idPrefix}-show-live-values`}
					checked={node.data.showLiveValues !== false}
					onCheckedChange={(checked) => onPatchNode(node.id, { showLiveValues: checked === true })}
				/>
				<Label htmlFor={`${idPrefix}-show-live-values`}>Show live values</Label>
			</div>

			<div className="flex flex-col gap-1.5">
				<h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Live binding</h3>
				<BindingPicker
					idPrefix={`${idPrefix}-binding`}
					binding={node.data.binding}
					snapshot={snapshot}
					onChange={(binding) => onPatchNode(node.id, { binding })}
				/>
			</div>

			<div className="flex flex-col gap-1.5 rounded-md border bg-muted/30 p-2.5">
				<h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Live preview</h3>
				<div className="flex items-center gap-2">
					<StatusDot status={status} label={`Live status: ${statusLabel}`} />
					<span className="text-sm font-medium">{statusLabel}</span>
				</div>
				{live.metric && <p className="text-xs tabular-nums text-muted-foreground">{live.metric}</p>}
				{!live.resolved && (
					<p role="alert" className="text-xs font-medium text-amber-700 dark:text-amber-400">
						Not found in Safa data
					</p>
				)}
			</div>

			<div className="flex flex-col gap-1 border-t pt-3">
				<Button type="button" variant="destructive" size="sm" onClick={onDeleteSelection}>
					<Trash2Icon className="me-2 size-4" />
					Delete node
				</Button>
				<p className="text-xs text-muted-foreground">Deleting a node also removes its connected edges.</p>
			</div>
		</div>
	)
}

function ZoneInspector({
	zone,
	onPatchZone,
	onDeleteSelection,
}: {
	zone: DiagramZoneNode
	onPatchZone: DiagramInspectorProps["onPatchZone"]
	onDeleteSelection: () => void
}) {
	const idPrefix = `zone-${zone.id}`

	return (
		<div className="flex flex-col gap-4">
			<div>
				<h2 className="text-sm font-semibold">Zone</h2>
				<p className="truncate text-xs text-muted-foreground" title={zone.id}>
					{zone.id}
				</p>
			</div>

			<CommitTextInput
				id={`${idPrefix}-label`}
				label="Label"
				value={zone.data.label}
				placeholder="Zone label"
				onCommit={(value) => onPatchZone(zone.id, { label: value })}
			/>

			<div className="flex flex-col gap-1.5">
				<Label htmlFor={`${idPrefix}-color`}>Color</Label>
				<Select
					value={zone.data.color}
					onValueChange={(value) => onPatchZone(zone.id, { color: value as DiagramZoneColor })}
				>
					<SelectTrigger id={`${idPrefix}-color`}>
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						{DIAGRAM_ZONE_COLORS.map((color) => (
							<SelectItem key={color} value={color}>
								{color}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</div>

			<div className="flex flex-col gap-1 border-t pt-3">
				<Button type="button" variant="destructive" size="sm" onClick={onDeleteSelection}>
					<Trash2Icon className="me-2 size-4" />
					Delete zone
				</Button>
				<p className="text-xs text-muted-foreground">
					Deleting a zone also removes its child nodes and connected edges.
				</p>
			</div>
		</div>
	)
}

function EdgeInspector({
	edge,
	onPatchEdge,
	onDeleteSelection,
}: {
	edge: DiagramEdge
	onPatchEdge: DiagramInspectorProps["onPatchEdge"]
	onDeleteSelection: () => void
}) {
	const idPrefix = `edge-${edge.id}`

	return (
		<div className="flex flex-col gap-4">
			<div>
				<h2 className="text-sm font-semibold">Edge</h2>
				<p className="truncate text-xs text-muted-foreground" title={edge.id}>
					{edge.id}
				</p>
			</div>

			<CommitTextInput
				id={`${idPrefix}-label`}
				label="Label"
				value={edge.label ?? ""}
				placeholder="Optional edge label"
				onCommit={(value) => onPatchEdge(edge.id, { label: value || undefined })}
			/>

			<div className="flex flex-col gap-1.5">
				<Label htmlFor={`${idPrefix}-style`}>Style</Label>
				<Select
					value={edge.style}
					onValueChange={(value) => onPatchEdge(edge.id, { style: value as DiagramEdgeStyle })}
				>
					<SelectTrigger id={`${idPrefix}-style`}>
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						{DIAGRAM_EDGE_STYLES.map((style) => (
							<SelectItem key={style} value={style}>
								{style}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</div>

			<div className="flex flex-col gap-1 border-t pt-3">
				<Button type="button" variant="destructive" size="sm" onClick={onDeleteSelection}>
					<Trash2Icon className="me-2 size-4" />
					Delete edge
				</Button>
			</div>
		</div>
	)
}

export function DiagramInspector({
	document,
	selection,
	snapshot,
	onPatchNode,
	onPatchZone,
	onPatchEdge,
	onDeleteSelection,
}: DiagramInspectorProps): JSX.Element | null {
	if (!selection) {
		return (
			<div className="rounded-lg border bg-card p-3 text-sm">
				<p className="text-muted-foreground">Select a node, zone, or edge to edit</p>
			</div>
		)
	}

	if (selection.kind === "node") {
		const node = document.nodes.find(
			(entry): entry is DiagramCardNode => entry.id === selection.id && entry.kind === "node"
		)
		if (!node) return null
		return (
			<div className="rounded-lg border bg-card p-3 text-sm">
				<NodeInspector
					key={node.id}
					node={node}
					snapshot={snapshot}
					onPatchNode={onPatchNode}
					onDeleteSelection={onDeleteSelection}
				/>
			</div>
		)
	}

	if (selection.kind === "zone") {
		const zone = document.nodes.find(
			(entry): entry is DiagramZoneNode => entry.id === selection.id && entry.kind === "zone"
		)
		if (!zone) return null
		return (
			<div className="rounded-lg border bg-card p-3 text-sm">
				<ZoneInspector key={zone.id} zone={zone} onPatchZone={onPatchZone} onDeleteSelection={onDeleteSelection} />
			</div>
		)
	}

	const edge = document.edges.find((entry) => entry.id === selection.id)
	if (!edge) return null
	return (
		<div className="rounded-lg border bg-card p-3 text-sm">
			<EdgeInspector key={edge.id} edge={edge} onPatchEdge={onPatchEdge} onDeleteSelection={onDeleteSelection} />
		</div>
	)
}
