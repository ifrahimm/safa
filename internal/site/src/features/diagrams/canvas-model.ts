import type { Edge, Node, Viewport } from "@xyflow/react"
import { resolveBinding } from "../live/bindings"
import type { LiveSnapshot, ResolvedLiveState } from "../live/bindings"
import { DIAGRAM_VERSION, createEmptyDocument, parseDiagramDocument } from "./document"
import type { DiagramCardNode, DiagramDocument, DiagramEdge, DiagramEdgeStyle, DiagramZoneNode } from "./document"

export interface DiagramCardFlowData extends Record<string, unknown> {
	diagramNode: DiagramCardNode
	live: ResolvedLiveState
}

export interface DiagramZoneFlowData extends Record<string, unknown> {
	diagramNode: DiagramZoneNode
}

export type DiagramFlowNode = Node<DiagramCardFlowData | DiagramZoneFlowData>

export type DiagramFlowEdge = Edge<{ style: DiagramEdgeStyle }>

export type DiagramSelection =
	| { kind: "node"; id: string }
	| { kind: "zone"; id: string }
	| { kind: "edge"; id: string }

const EMPTY_SNAPSHOT: LiveSnapshot = {
	systems: {},
	containers: [],
	services: [],
	monitors: [],
}

const EDGE_VISUAL_STYLES: Record<DiagramEdgeStyle, { stroke: string; strokeWidth: number; strokeDasharray?: string }> =
	{
		default: { stroke: "var(--muted-foreground)", strokeWidth: 1.5 },
		dashed: { stroke: "var(--muted-foreground)", strokeWidth: 1.5, strokeDasharray: "6 4" },
		emphasis: { stroke: "var(--foreground)", strokeWidth: 2.5 },
	}

const ARROW_MARKER = { type: "arrowclosed" as const }

function toZoneFlowNode(zone: DiagramZoneNode): DiagramFlowNode {
	const data: DiagramZoneFlowData = { diagramNode: zone }
	return {
		id: zone.id,
		type: "diagramZone",
		position: { ...zone.position },
		style: { width: zone.size.width, height: zone.size.height },
		data,
	}
}

function toCardFlowNode(card: DiagramCardNode, snapshot: LiveSnapshot): DiagramFlowNode {
	const data: DiagramCardFlowData = {
		diagramNode: card,
		live: resolveBinding(card.data.binding, snapshot),
	}
	const node: DiagramFlowNode = {
		id: card.id,
		type: "diagramCard",
		position: { ...card.position },
		data,
	}
	if (card.parentId) {
		node.parentId = card.parentId
	}
	return node
}

function toFlowEdge(edge: DiagramEdge): DiagramFlowEdge {
	const flowEdge: DiagramFlowEdge = {
		id: edge.id,
		source: edge.source,
		target: edge.target,
		type: "smoothstep",
		markerEnd: ARROW_MARKER,
		data: { style: edge.style },
		style: { ...EDGE_VISUAL_STYLES[edge.style] },
	}
	if (edge.label !== undefined) {
		flowEdge.label = edge.label
		flowEdge.labelShowBg = true
		flowEdge.labelBgPadding = [8, 4]
		flowEdge.labelBgBorderRadius = 6
		flowEdge.labelBgStyle = {
			fill: "var(--card)",
			stroke: "var(--border)",
			strokeWidth: 1,
		}
		flowEdge.labelStyle = {
			fill: "var(--foreground)",
			fontSize: 11,
			fontWeight: 600,
		}
	}
	return flowEdge
}

export function toReactFlow(
	document: DiagramDocument,
	snapshot?: LiveSnapshot
): { nodes: DiagramFlowNode[]; edges: DiagramFlowEdge[] } {
	const liveSnapshot = snapshot ?? EMPTY_SNAPSHOT
	const zones = document.nodes.filter((node): node is DiagramZoneNode => node.kind === "zone")
	const cards = document.nodes.filter((node): node is DiagramCardNode => node.kind === "node")

	// Zones must always appear before their child cards in React Flow's node array.
	const nodes: DiagramFlowNode[] = [
		...zones.map(toZoneFlowNode),
		...cards.map((card) => toCardFlowNode(card, liveSnapshot)),
	]

	return {
		nodes,
		edges: document.edges.map(toFlowEdge),
	}
}

function sameLiveState(a: ResolvedLiveState, b: ResolvedLiveState): boolean {
	return a.status === b.status && a.resolved === b.resolved && a.metric === b.metric && a.detail === b.detail
}

export function applyLiveStates(
	graph: { nodes: DiagramFlowNode[]; edges: DiagramFlowEdge[] },
	snapshot: LiveSnapshot
): { nodes: DiagramFlowNode[]; edges: DiagramFlowEdge[] } {
	const nodes = graph.nodes.map((node): DiagramFlowNode => {
		const diagramNode = node.data?.diagramNode
		if (!diagramNode || diagramNode.kind !== "node") return node
		const cardData = node.data as DiagramCardFlowData
		const nextLive = resolveBinding(diagramNode.data.binding, snapshot)
		if (cardData.live && sameLiveState(cardData.live, nextLive)) return node
		return { ...node, data: { ...cardData, live: nextLive } }
	})
	return { nodes, edges: graph.edges }
}

function readDimension(value: unknown): number | undefined {
	if (typeof value === "number") {
		return Number.isFinite(value) && value > 0 ? value : undefined
	}
	if (typeof value === "string") {
		const parsed = Number.parseFloat(value)
		return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
	}
	return undefined
}

function readZoneSize(node: DiagramFlowNode, zone: DiagramZoneNode): { width: number; height: number } {
	const style = node.style ?? {}
	const width = readDimension(style.width) ?? readDimension(node.width) ?? zone.size.width
	const height = readDimension(style.height) ?? readDimension(node.height) ?? zone.size.height
	return { width, height }
}

export function fromReactFlow(
	graph: { nodes: DiagramFlowNode[]; edges: DiagramFlowEdge[] },
	viewport: Viewport
): DiagramDocument {
	const rawNodes: unknown[] = graph.nodes.map((node) => {
		const source = node.data?.diagramNode
		if (!source) return null
		if (source.kind === "zone") {
			return {
				id: node.id,
				kind: "zone",
				position: node.position,
				size: readZoneSize(node, source),
				data: source.data,
			}
		}
		if (source.kind === "node") {
			return {
				id: node.id,
				kind: "node",
				parentId: node.parentId,
				position: node.position,
				data: source.data,
			}
		}
		return null
	})

	const rawEdges: unknown[] = graph.edges.map((edge) => ({
		id: edge.id,
		source: edge.source,
		target: edge.target,
		label: typeof edge.label === "string" ? edge.label : undefined,
		style: edge.data?.style,
	}))

	// Delegate all validation and normalization so invalid graph shapes cannot escape.
	const result = parseDiagramDocument({
		version: DIAGRAM_VERSION,
		viewport,
		nodes: rawNodes,
		edges: rawEdges,
	})
	if (result.ok) return result.document
	return createEmptyDocument()
}
