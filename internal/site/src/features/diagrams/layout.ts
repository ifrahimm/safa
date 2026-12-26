import dagre from "@dagrejs/dagre"
import type { DiagramCardNode, DiagramDocument, DiagramEdge, DiagramNode, DiagramZoneNode } from "./document"

const CARD_WIDTH = 200
const CARD_HEIGHT = 84
const ZONE_PADDING = 40
const NODE_SEP = 56
const RANK_SEP = 160
const EDGE_SEP = 24
const DEFAULT_ZONE_SIZE = { width: 360, height: 260 }

interface Point {
	x: number
	y: number
}

interface Size {
	width: number
	height: number
}

interface LayoutItem {
	id: string
	width: number
	height: number
}

interface LayoutEdge {
	source: string
	target: string
}

function finitePositive(value: number, fallback: number): number {
	return Number.isFinite(value) && value > 0 ? value : fallback
}

function layoutItems(items: LayoutItem[], edges: LayoutEdge[]): Map<string, Point> {
	const graph = new dagre.graphlib.Graph()
	graph.setGraph({
		rankdir: "LR",
		nodesep: NODE_SEP,
		ranksep: RANK_SEP,
		edgesep: EDGE_SEP,
		marginx: 0,
		marginy: 0,
	})
	graph.setDefaultEdgeLabel(() => ({}))

	const ids = new Set(items.map((item) => item.id))
	for (const item of items) {
		graph.setNode(item.id, { width: item.width, height: item.height })
	}
	for (const edge of edges) {
		if (edge.source === edge.target) continue
		if (!ids.has(edge.source) || !ids.has(edge.target)) continue
		graph.setEdge(edge.source, edge.target)
	}

	dagre.layout(graph)

	const positions = new Map<string, Point>()
	for (const item of items) {
		const node = graph.node(item.id) as { x?: number; y?: number } | undefined
		const centerX = typeof node?.x === "number" && Number.isFinite(node.x) ? node.x : item.width / 2
		const centerY = typeof node?.y === "number" && Number.isFinite(node.y) ? node.y : item.height / 2
		positions.set(item.id, { x: centerX - item.width / 2, y: centerY - item.height / 2 })
	}
	return positions
}

function layoutZoneChildren(
	children: DiagramCardNode[],
	edges: DiagramEdge[]
): { positions: Map<string, Point>; size: Size } {
	const childIds = new Set(children.map((child) => child.id))
	const innerEdges = edges
		.filter((edge) => childIds.has(edge.source) && childIds.has(edge.target))
		.map((edge) => ({ source: edge.source, target: edge.target }))

	const raw = layoutItems(
		children.map((child) => ({ id: child.id, width: CARD_WIDTH, height: CARD_HEIGHT })),
		innerEdges
	)

	let minX = Number.POSITIVE_INFINITY
	let minY = Number.POSITIVE_INFINITY
	let maxX = Number.NEGATIVE_INFINITY
	let maxY = Number.NEGATIVE_INFINITY
	for (const child of children) {
		const position = raw.get(child.id) ?? { x: 0, y: 0 }
		minX = Math.min(minX, position.x)
		minY = Math.min(minY, position.y)
		maxX = Math.max(maxX, position.x + CARD_WIDTH)
		maxY = Math.max(maxY, position.y + CARD_HEIGHT)
	}

	const positions = new Map<string, Point>()
	for (const child of children) {
		const position = raw.get(child.id) ?? { x: 0, y: 0 }
		positions.set(child.id, {
			x: Math.floor(position.x - minX + ZONE_PADDING),
			y: Math.floor(position.y - minY + ZONE_PADDING),
		})
	}

	return {
		positions,
		size: {
			width: Math.max(1, Math.ceil(maxX - minX + ZONE_PADDING * 2)),
			height: Math.max(1, Math.ceil(maxY - minY + ZONE_PADDING * 2)),
		},
	}
}

export function autoLayoutDocument(document: DiagramDocument): DiagramDocument {
	if (document.nodes.length === 0) {
		return { ...document, nodes: [], edges: document.edges.map((edge) => ({ ...edge })) }
	}

	const zoneNodes = document.nodes.filter((node): node is DiagramZoneNode => node.kind === "zone")
	const cardNodes = document.nodes.filter((node): node is DiagramCardNode => node.kind === "node")
	const zoneIds = new Set(zoneNodes.map((zone) => zone.id))

	const childrenByZone = new Map<string, DiagramCardNode[]>()
	for (const zone of zoneNodes) childrenByZone.set(zone.id, [])

	const ungroupedCards: DiagramCardNode[] = []
	for (const card of cardNodes) {
		if (card.parentId && zoneIds.has(card.parentId)) {
			childrenByZone.get(card.parentId)?.push(card)
		} else {
			ungroupedCards.push(card)
		}
	}

	const zoneChildPositions = new Map<string, Map<string, Point>>()
	const zoneSizes = new Map<string, Size>()
	const topLevelItems: LayoutItem[] = []
	const topLevelEntityByCard = new Map<string, string>()

	for (const zone of zoneNodes) {
		const children = childrenByZone.get(zone.id) ?? []
		let size: Size
		if (children.length > 0) {
			const layout = layoutZoneChildren(children, document.edges)
			zoneChildPositions.set(zone.id, layout.positions)
			size = layout.size
		} else {
			size = {
				width: finitePositive(zone.size.width, DEFAULT_ZONE_SIZE.width),
				height: finitePositive(zone.size.height, DEFAULT_ZONE_SIZE.height),
			}
		}
		zoneSizes.set(zone.id, size)
		topLevelItems.push({ id: zone.id, width: size.width, height: size.height })
		for (const child of children) topLevelEntityByCard.set(child.id, zone.id)
	}

	for (const card of ungroupedCards) {
		topLevelItems.push({ id: card.id, width: CARD_WIDTH, height: CARD_HEIGHT })
		topLevelEntityByCard.set(card.id, card.id)
	}

	const seenTopEdges = new Set<string>()
	const topLevelEdges: LayoutEdge[] = []
	for (const edge of document.edges) {
		const sourceEntity = topLevelEntityByCard.get(edge.source)
		const targetEntity = topLevelEntityByCard.get(edge.target)
		if (!sourceEntity || !targetEntity || sourceEntity === targetEntity) continue
		const key = `${sourceEntity}\u0000${targetEntity}`
		if (seenTopEdges.has(key)) continue
		seenTopEdges.add(key)
		topLevelEdges.push({ source: sourceEntity, target: targetEntity })
	}

	const rawTopPositions = layoutItems(topLevelItems, topLevelEdges)
	let minTopX = Number.POSITIVE_INFINITY
	let minTopY = Number.POSITIVE_INFINITY
	for (const item of topLevelItems) {
		const position = rawTopPositions.get(item.id) ?? { x: 0, y: 0 }
		minTopX = Math.min(minTopX, position.x)
		minTopY = Math.min(minTopY, position.y)
	}

	const topLevelPositions = new Map<string, Point>()
	for (const item of topLevelItems) {
		const position = rawTopPositions.get(item.id) ?? { x: 0, y: 0 }
		topLevelPositions.set(item.id, {
			x: Math.round(position.x - minTopX),
			y: Math.round(position.y - minTopY),
		})
	}

	const nodes = document.nodes.map((node): DiagramNode => {
		if (node.kind === "zone") {
			const size = zoneSizes.get(node.id) ?? {
				width: finitePositive(node.size.width, DEFAULT_ZONE_SIZE.width),
				height: finitePositive(node.size.height, DEFAULT_ZONE_SIZE.height),
			}
			return {
				...node,
				position: topLevelPositions.get(node.id) ?? { x: 0, y: 0 },
				size,
			}
		}

		if (node.parentId) {
			const childPosition = zoneChildPositions.get(node.parentId)?.get(node.id)
			if (childPosition) {
				return { ...node, position: childPosition }
			}
		}

		return { ...node, position: topLevelPositions.get(node.id) ?? { x: 0, y: 0 } }
	})

	return { ...document, nodes, edges: document.edges.map((edge) => ({ ...edge })) }
}
