import type { DiagramCardNode, DiagramDocument, DiagramEdge, DiagramNode, DiagramZoneNode } from "./document"

function mergeData<T extends Record<string, unknown>>(data: T, patch: Partial<T>): T {
	const next: Record<string, unknown> = { ...data }
	for (const [key, value] of Object.entries(patch)) {
		if (value === undefined) {
			delete next[key]
		} else {
			next[key] = value
		}
	}
	return next as T
}

/**
 * Removes selected elements by id. Node and edge ids are separate namespaces:
 * the document parser drops edges whose ids collide with any node or zone id.
 * Removing a zone cascades to its child cards, and removed nodes drop incident edges.
 */
export function removeDiagramElements(document: DiagramDocument, ids: string[]): DiagramDocument {
	const requested = new Set(ids)
	const removedNodeIds = new Set<string>()
	for (const node of document.nodes) {
		if (requested.has(node.id)) removedNodeIds.add(node.id)
	}

	// Deleting a zone cascades to its child cards (and supports repeated nesting defensively).
	let expanded = true
	while (expanded) {
		expanded = false
		for (const node of document.nodes) {
			if (node.kind === "node" && node.parentId && removedNodeIds.has(node.parentId) && !removedNodeIds.has(node.id)) {
				removedNodeIds.add(node.id)
				expanded = true
			}
		}
	}

	const nodes = document.nodes.filter((node) => !removedNodeIds.has(node.id))
	const edges = document.edges.filter(
		(edge) => !requested.has(edge.id) && !removedNodeIds.has(edge.source) && !removedNodeIds.has(edge.target)
	)
	return { ...document, nodes, edges }
}

export function updateCardData(
	document: DiagramDocument,
	id: string,
	patch: Partial<DiagramCardNode["data"]>
): DiagramDocument {
	const nodes = document.nodes.map((node): DiagramNode => {
		if (node.kind !== "node" || node.id !== id) return node
		return { ...node, data: mergeData(node.data, patch) }
	})
	return { ...document, nodes }
}

export function updateZoneData(
	document: DiagramDocument,
	id: string,
	patch: Partial<DiagramZoneNode["data"]>
): DiagramDocument {
	const nodes = document.nodes.map((node): DiagramNode => {
		if (node.kind !== "zone" || node.id !== id) return node
		return { ...node, data: mergeData(node.data, patch) }
	})
	return { ...document, nodes }
}

export function updateEdgeData(
	document: DiagramDocument,
	id: string,
	patch: Partial<Pick<DiagramEdge, "label" | "style">>
): DiagramDocument {
	const edges = document.edges.map((edge): DiagramEdge => {
		if (edge.id !== id) return edge
		const next: DiagramEdge = { ...edge }
		if ("label" in patch) {
			if (patch.label === undefined) {
				delete next.label
			} else {
				next.label = patch.label
			}
		}
		if (patch.style !== undefined) {
			next.style = patch.style
		}
		return next
	})
	return { ...document, edges }
}

export function addDiagramNode(document: DiagramDocument, node: DiagramNode): DiagramDocument {
	const remaining = document.nodes.filter((existing) => existing.id !== node.id)
	const combined = [...remaining, node]
	const zones = combined.filter((entry): entry is DiagramZoneNode => entry.kind === "zone")
	const cards = combined.filter((entry): entry is DiagramCardNode => entry.kind === "node")
	// Keep zones before cards so parents always precede their children.
	return { ...document, nodes: [...zones, ...cards] }
}

export function addDiagramEdge(document: DiagramDocument, edge: DiagramEdge): DiagramDocument {
	const remaining = document.edges.filter((existing) => existing.id !== edge.id)
	return { ...document, edges: [...remaining, edge] }
}
