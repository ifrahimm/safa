import type { NodeBinding } from "../live/bindings"

export const DIAGRAM_VERSION = 1 as const

export const DIAGRAM_NODE_TYPES = [
	"external",
	"frontend",
	"backend",
	"database",
	"security",
	"cloud",
	"system",
	"service",
	"container",
	"storage",
	"generic",
] as const

export type DiagramNodeType = (typeof DIAGRAM_NODE_TYPES)[number]

export const DIAGRAM_ICONS = [
	"user",
	"monitor",
	"terminal",
	"globe",
	"server",
	"database",
	"shield",
	"cloud",
	"box",
	"container",
	"network",
	"lock",
	"cpu",
	"hard-drive",
	"folder",
	"workflow",
	"plug",
	"radio",
	"eye",
	"layers",
] as const

export type DiagramIcon = (typeof DIAGRAM_ICONS)[number]

export const DIAGRAM_ZONE_COLORS = ["default", "blue", "green", "amber", "violet", "rose"] as const

export type DiagramZoneColor = (typeof DIAGRAM_ZONE_COLORS)[number]

export const DIAGRAM_EDGE_STYLES = ["default", "dashed", "emphasis"] as const

export type DiagramEdgeStyle = (typeof DIAGRAM_EDGE_STYLES)[number]

export interface DiagramCardNode {
	id: string
	kind: "node"
	parentId?: string
	position: { x: number; y: number }
	data: {
		label: string
		sublabel?: string
		type: DiagramNodeType
		icon?: DiagramIcon
		showLiveValues?: boolean
		binding?: NodeBinding
	}
}

export interface DiagramZoneNode {
	id: string
	kind: "zone"
	position: { x: number; y: number }
	size: { width: number; height: number }
	data: { label: string; color: DiagramZoneColor }
}

export type DiagramNode = DiagramCardNode | DiagramZoneNode

export interface DiagramEdge {
	id: string
	source: string
	target: string
	label?: string
	style: DiagramEdgeStyle
}

export interface DiagramDocument {
	version: typeof DIAGRAM_VERSION
	viewport: { x: number; y: number; zoom: number }
	nodes: DiagramNode[]
	edges: DiagramEdge[]
}

export type ParseDiagramResult = { ok: true; document: DiagramDocument } | { ok: false; error: string }

const DEFAULT_ZONE_SIZE = { width: 360, height: 260 }
const DEFAULT_NODE_PREFIX = "node"

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
	return typeof value === "string" && (values as readonly string[]).includes(value)
}

function nonEmptyString(value: unknown): value is string {
	return typeof value === "string" && value.trim().length > 0
}

function finiteOr(value: unknown, fallback: number): number {
	return typeof value === "number" && Number.isFinite(value) ? value : fallback
}

function positiveFiniteOr(value: unknown, fallback: number): number {
	return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback
}

function trimmed(value: unknown): string {
	return typeof value === "string" ? value.trim() : ""
}

export function isNodeBinding(value: unknown): value is NodeBinding {
	if (!isRecord(value)) return false
	switch (value.kind) {
		case "system":
			return nonEmptyString(value.systemId)
		case "container":
			return nonEmptyString(value.systemId) && nonEmptyString(value.containerName)
		case "service":
			return nonEmptyString(value.systemId) && nonEmptyString(value.serviceName)
		case "monitor":
			return nonEmptyString(value.monitorId)
		default:
			return false
	}
}

function normalizeBinding(value: unknown): NodeBinding | undefined {
	if (!isNodeBinding(value)) return undefined
	switch (value.kind) {
		case "system": {
			const systemId = trimmed(value.systemId)
			return systemId ? { kind: "system", systemId } : undefined
		}
		case "container": {
			const systemId = trimmed(value.systemId)
			const containerName = trimmed(value.containerName)
			return systemId && containerName ? { kind: "container", systemId, containerName } : undefined
		}
		case "service": {
			const systemId = trimmed(value.systemId)
			const serviceName = trimmed(value.serviceName)
			return systemId && serviceName ? { kind: "service", systemId, serviceName } : undefined
		}
		case "monitor": {
			const monitorId = trimmed(value.monitorId)
			return monitorId ? { kind: "monitor", monitorId } : undefined
		}
	}
}

function normalizePosition(value: unknown): { x: number; y: number } {
	const record = isRecord(value) ? value : {}
	return { x: finiteOr(record.x, 0), y: finiteOr(record.y, 0) }
}

function normalizeZoneSize(value: unknown): { width: number; height: number } {
	const record = isRecord(value) ? value : {}
	return {
		width: positiveFiniteOr(record.width, DEFAULT_ZONE_SIZE.width),
		height: positiveFiniteOr(record.height, DEFAULT_ZONE_SIZE.height),
	}
}

function normalizeCardData(value: unknown): DiagramCardNode["data"] {
	const record = isRecord(value) ? value : {}
	const data: DiagramCardNode["data"] = {
		label: trimmed(record.label),
		type: isOneOf(DIAGRAM_NODE_TYPES, record.type) ? record.type : "generic",
	}
	const sublabel = trimmed(record.sublabel)
	if (sublabel) data.sublabel = sublabel
	if (isOneOf(DIAGRAM_ICONS, record.icon)) data.icon = record.icon
	if (typeof record.showLiveValues === "boolean") data.showLiveValues = record.showLiveValues
	const binding = normalizeBinding(record.binding)
	if (binding) data.binding = binding
	return data
}

function normalizeViewport(value: unknown): DiagramDocument["viewport"] {
	const record = isRecord(value) ? value : {}
	return {
		x: finiteOr(record.x, 0),
		y: finiteOr(record.y, 0),
		zoom: finiteOr(record.zoom, 1),
	}
}

function normalizeNodes(rawNodes: unknown[]): DiagramNode[] {
	const seenIds = new Set<string>()
	const zoneIds = new Set<string>()
	const zones: DiagramZoneNode[] = []
	const pendingCards: { node: DiagramCardNode; rawParentId?: unknown }[] = []

	for (const raw of rawNodes) {
		if (!isRecord(raw)) continue
		const id = trimmed(raw.id)
		if (!id || seenIds.has(id)) continue
		if (raw.kind === "zone") {
			seenIds.add(id)
			zoneIds.add(id)
			const data = isRecord(raw.data) ? raw.data : {}
			zones.push({
				id,
				kind: "zone",
				position: normalizePosition(raw.position),
				size: normalizeZoneSize(raw.size),
				data: {
					label: trimmed(data.label),
					color: isOneOf(DIAGRAM_ZONE_COLORS, data.color) ? data.color : "default",
				},
			})
		} else if (raw.kind === "node") {
			seenIds.add(id)
			pendingCards.push({
				node: {
					id,
					kind: "node",
					position: normalizePosition(raw.position),
					data: normalizeCardData(raw.data),
				},
				rawParentId: raw.parentId,
			})
		}
	}

	const cards = pendingCards.map(({ node, rawParentId }) => {
		// parentId must be a non-empty string referencing a surviving zone id
		const parentId = trimmed(rawParentId)
		if (parentId && zoneIds.has(parentId)) node.parentId = parentId
		return node
	})

	return [...zones, ...cards]
}

function normalizeEdges(rawEdges: unknown[], nodes: DiagramNode[]): DiagramEdge[] {
	// Cards are valid edge endpoints; zones are visual grouping containers.
	const endpointIds = new Set(nodes.filter((node) => node.kind === "node").map((node) => node.id))
	// Edge ids share selection/deletion ids with all nodes, including zones.
	const allNodeIds = new Set(nodes.map((node) => node.id))
	const edges: DiagramEdge[] = []
	const seenIds = new Set<string>()
	for (const raw of rawEdges) {
		if (!isRecord(raw)) continue
		const id = trimmed(raw.id)
		if (!id || seenIds.has(id) || allNodeIds.has(id)) continue
		const source = trimmed(raw.source)
		const target = trimmed(raw.target)
		if (!source || !target || !endpointIds.has(source) || !endpointIds.has(target)) continue
		seenIds.add(id)
		const edge: DiagramEdge = {
			id,
			source,
			target,
			style: isOneOf(DIAGRAM_EDGE_STYLES, raw.style) ? raw.style : "default",
		}
		const label = trimmed(raw.label)
		if (label) edge.label = label
		edges.push(edge)
	}
	return edges
}

export function createEmptyDocument(): DiagramDocument {
	return {
		version: DIAGRAM_VERSION,
		viewport: { x: 0, y: 0, zoom: 1 },
		nodes: [],
		edges: [],
	}
}

export function parseDiagramDocument(input: unknown): ParseDiagramResult {
	if (!isRecord(input)) {
		return { ok: false, error: "Diagram document must be a JSON object" }
	}
	if (input.version !== DIAGRAM_VERSION) {
		return { ok: false, error: `Unsupported diagram document version: ${String(input.version)}` }
	}
	const rawNodes = input.nodes === undefined ? [] : input.nodes
	const rawEdges = input.edges === undefined ? [] : input.edges
	if (!Array.isArray(rawNodes)) {
		return { ok: false, error: "Diagram document nodes must be an array" }
	}
	if (!Array.isArray(rawEdges)) {
		return { ok: false, error: "Diagram document edges must be an array" }
	}
	const nodes = normalizeNodes(rawNodes)
	const edges = normalizeEdges(rawEdges, nodes)
	return {
		ok: true,
		document: {
			version: DIAGRAM_VERSION,
			viewport: normalizeViewport(input.viewport),
			nodes,
			edges,
		},
	}
}

export function parseDiagramJson(text: string): ParseDiagramResult {
	let parsed: unknown
	try {
		parsed = JSON.parse(text)
	} catch (error) {
		const message = error instanceof Error ? error.message : "invalid JSON"
		return { ok: false, error: `Invalid diagram JSON: ${message}` }
	}
	return parseDiagramDocument(parsed)
}

export function serializeDiagramDocument(document: DiagramDocument): string {
	return JSON.stringify(document, null, 2)
}

export function createNodeId(prefix?: string): string {
	const cleanPrefix = typeof prefix === "string" && prefix.trim() ? prefix.trim() : DEFAULT_NODE_PREFIX
	return `${cleanPrefix}-${crypto.randomUUID()}`
}
