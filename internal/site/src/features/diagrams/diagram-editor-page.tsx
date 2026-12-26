import "@xyflow/react/dist/style.css"
import { getPagePath } from "@nanostores/router"
import {
	Background,
	BackgroundVariant,
	ConnectionMode,
	Controls,
	ReactFlow,
	ReactFlowProvider,
	useEdgesState,
	useNodesState,
	useReactFlow,
	type OnEdgesChange,
	type OnMove,
	type OnNodesChange,
	type OnSelectionChangeFunc,
	type Viewport,
} from "@xyflow/react"
import {
	ArrowLeftIcon,
	LoaderCircleIcon,
	MonitorPlayIcon,
	PlusIcon,
	RefreshCwIcon,
	SquareDashedIcon,
} from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { $router, Link, navigate, registerNavigationGuard, syncCurrentNavigationUrl } from "@/components/router"
import { useTheme } from "@/components/theme-provider"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/use-toast"
import { KioskShell, clearKioskSearch, isKioskSearch } from "@/features/canvas/kiosk"
import { useIsNarrowViewport } from "@/features/canvas/use-narrow-viewport"
import { useLiveData } from "@/features/live/use-live-data"
import type { LiveSnapshot } from "@/features/live/bindings"
import {
	type DiagramFlowEdge,
	type DiagramFlowNode,
	type DiagramSelection,
	applyLiveStates,
	fromReactFlow,
	toReactFlow,
} from "./canvas-model"
import {
	type DiagramDocument,
	type DiagramCardNode,
	type DiagramEdge,
	type DiagramZoneNode,
	createNodeId,
	serializeDiagramDocument,
} from "./document"
import {
	DIAGRAM_CARD_HEIGHT,
	DIAGRAM_CARD_WIDTH,
	DiagramCardNode as DiagramCardFlowNode,
	DiagramZoneNode as DiagramZoneFlowNode,
} from "./diagram-flow-nodes"
import { DiagramToolbar } from "./diagram-toolbar"
import { type DiagramHistory, initHistory, isDiagramDirty, recordHistory, redoHistory, undoHistory } from "./history"
import { DiagramInspector } from "./inspector"
import { autoLayoutDocument } from "./layout"
import {
	addDiagramEdge,
	addDiagramNode,
	removeDiagramElements,
	updateCardData,
	updateEdgeData,
	updateZoneData,
} from "./mutations"
import { createPbDiagramClient } from "./pb-diagram-client"
import { DEFAULT_DIAGRAM_NAME, getDiagram, saveDiagram } from "./repository"

const nodeTypes = {
	diagramCard: DiagramCardFlowNode,
	diagramZone: DiagramZoneFlowNode,
}

const SNAP_GRID: [number, number] = [10, 10]
const FIT_VIEW_OPTIONS = { padding: 0.2 }
const DEFAULT_VIEWPORT: Viewport = { x: 0, y: 0, zoom: 1 }
const DEFAULT_ZONE_SIZE = { width: 360, height: 260 }

type LoadPhase = { status: "loading" } | { status: "ready" } | { status: "error"; message: string; notFound: boolean }

interface FlowRect {
	x: number
	y: number
	width: number
	height: number
}

function getErrorMessage(error: unknown): string {
	if (error instanceof Error && error.message) return error.message
	if (typeof error === "string" && error) return error
	return "Something went wrong. Please try again."
}

function isNotFoundError(error: unknown): boolean {
	if (typeof error === "object" && error !== null && "status" in error) {
		if ((error as { status?: unknown }).status === 404) return true
	}
	const message = getErrorMessage(error).toLowerCase()
	return message.includes("404") || message.includes("not found") || message.includes("wasn't found")
}

function positiveNumber(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined
}

function readStyleDimension(value: unknown): number | undefined {
	if (typeof value === "number") return positiveNumber(value)
	if (typeof value === "string") {
		const parsed = Number.parseFloat(value)
		return positiveNumber(parsed)
	}
	return undefined
}

const DIAGRAM_EDITOR_BLOCKING_SELECTOR = [
	"input",
	"textarea",
	"select",
	"button",
	"a[href]",
	"[contenteditable]:not([contenteditable='false'])",
	"[role='button']",
	"[role='combobox']",
	"[role='listbox']",
	"[role='option']",
	"[role='checkbox']",
	"[role='textbox']",
	"[role='dialog']",
	"[role='menu']",
	"[role='menuitem']",
	"[data-slot='command']",
	"[cmdk-root]",
	"[cmdk-input]",
	"[cmdk-list]",
	"[cmdk-item]",
	"[data-radix-popper-content-wrapper]",
	"aside[aria-label='Diagram inspector']",
].join(", ")

function isEditableTarget(target: EventTarget | null, canvas: HTMLElement | null): boolean {
	const element = target instanceof Element ? target : target instanceof Node ? target.parentElement : null
	if (!element) return false
	if (element instanceof HTMLElement && element.isContentEditable) return true
	if (element.closest(DIAGRAM_EDITOR_BLOCKING_SELECTOR)) return true
	if (element === document.body || element === document.documentElement) return false
	if (canvas && (element === canvas || canvas.contains(element))) return false
	// Delete/Backspace should only act when focus is on the canvas or the page body.
	return true
}

function diagramFileSlug(name: string): string {
	const slug = name
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
	return slug || "diagram"
}

function selectedIdsFromGraph(nodes: DiagramFlowNode[], edges: DiagramFlowEdge[]): Set<string> {
	const ids = new Set<string>()
	for (const node of nodes) {
		if (node.selected) ids.add(node.id)
	}
	for (const edge of edges) {
		if (edge.selected) ids.add(edge.id)
	}
	return ids
}

function selectionExistsInDocument(document: DiagramDocument, selection: DiagramSelection): boolean {
	if (selection.kind === "edge") {
		return document.edges.some((edge) => edge.id === selection.id)
	}
	return document.nodes.some(
		(node) => node.id === selection.id && (selection.kind === "zone" ? node.kind === "zone" : node.kind === "node")
	)
}

function selectionFromDocument(document: DiagramDocument, selectedIds: Set<string>): DiagramSelection | null {
	for (const node of document.nodes) {
		if (!selectedIds.has(node.id)) continue
		return { kind: node.kind === "zone" ? "zone" : "node", id: node.id }
	}
	for (const edge of document.edges) {
		if (selectedIds.has(edge.id)) return { kind: "edge", id: edge.id }
	}
	return null
}

function nodeDimensions(node: DiagramFlowNode): { width: number; height: number } {
	const diagramNode = node.data.diagramNode
	if (node.type === "diagramZone" && diagramNode.kind === "zone") return diagramNode.size
	return { width: DIAGRAM_CARD_WIDTH, height: DIAGRAM_CARD_HEIGHT }
}

function buildFlowGraph(
	document: DiagramDocument,
	snapshot: LiveSnapshot,
	selectedIds?: Set<string>
): { nodes: DiagramFlowNode[]; edges: DiagramFlowEdge[] } {
	const graph = toReactFlow(document, snapshot)
	const nodes = graph.nodes.map((node): DiagramFlowNode => {
		let next: DiagramFlowNode = node
		if (node.type === "diagramCard") {
			next = {
				...node,
				width: DIAGRAM_CARD_WIDTH,
				height: DIAGRAM_CARD_HEIGHT,
				style: { ...node.style, width: DIAGRAM_CARD_WIDTH, height: DIAGRAM_CARD_HEIGHT },
			}
		} else if (node.type === "diagramZone") {
			const size = nodeDimensions(node)
			next = {
				...node,
				width: size.width,
				height: size.height,
				style: { ...node.style, width: size.width, height: size.height },
			}
		}
		if (selectedIds?.has(next.id)) next = { ...next, selected: true }
		return next
	})
	const edges = graph.edges.map(
		(edge): DiagramFlowEdge => (selectedIds?.has(edge.id) ? { ...edge, selected: true } : edge)
	)
	return { nodes, edges }
}

function syncZoneNodeStyles(nodes: DiagramFlowNode[]): DiagramFlowNode[] {
	let changed = false
	const next = nodes.map((node): DiagramFlowNode => {
		if (node.type !== "diagramZone") return node
		const width = positiveNumber(node.width)
		const height = positiveNumber(node.height)
		if (width === undefined && height === undefined) return node
		const style = { ...node.style }
		let styleChanged = false
		if (width !== undefined && style.width !== width) {
			style.width = width
			styleChanged = true
		}
		if (height !== undefined && style.height !== height) {
			style.height = height
			styleChanged = true
		}
		if (!styleChanged) return node
		changed = true
		return { ...node, style }
	})
	return changed ? next : nodes
}

function overlapArea(a: FlowRect, b: FlowRect): number {
	const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
	const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
	return width > 0 && height > 0 ? width * height : 0
}

function flowNodeRect(node: DiagramFlowNode, nodes: DiagramFlowNode[]): FlowRect {
	const size = nodeDimensions(node)
	const width = positiveNumber(node.width) ?? readStyleDimension(node.style?.width) ?? size.width
	const height = positiveNumber(node.height) ?? readStyleDimension(node.style?.height) ?? size.height
	let x = node.position.x
	let y = node.position.y
	if (node.parentId) {
		const parent = nodes.find((entry) => entry.id === node.parentId)
		if (parent) {
			x += parent.position.x
			y += parent.position.y
		}
	}
	return { x, y, width, height }
}

function DiagramEditor({ id }: { id: string }) {
	const client = useMemo(() => createPbDiagramClient(), [])
	const { resolvedTheme } = useTheme()
	const live = useLiveData()
	const isNarrowViewport = useIsNarrowViewport()
	const [kiosk, setKiosk] = useState(() => typeof window !== "undefined" && isKioskSearch(window.location.search))
	const readOnly = kiosk || isNarrowViewport
	const reactFlow = useReactFlow<DiagramFlowNode, DiagramFlowEdge>()
	const [nodes, setNodes] = useNodesState<DiagramFlowNode>([])
	const [edges, setEdges] = useEdgesState<DiagramFlowEdge>([])
	const [phase, setPhase] = useState<LoadPhase>({ status: "loading" })
	const [retryToken, setRetryToken] = useState(0)
	const [name, setName] = useState("")
	const [savedName, setSavedName] = useState("")
	const [savedDoc, setSavedDoc] = useState<DiagramDocument | null>(null)
	const [history, setHistory] = useState<DiagramHistory | null>(null)
	const [selection, setSelection] = useState<DiagramSelection | null>(null)
	const [saving, setSaving] = useState(false)
	const [saveError, setSaveError] = useState<string | null>(null)

	const canvasRef = useRef<HTMLDivElement>(null)
	const nodesRef = useRef<DiagramFlowNode[]>([])
	const edgesRef = useRef<DiagramFlowEdge[]>([])
	const historyRef = useRef<DiagramHistory | null>(null)
	const viewportRef = useRef<Viewport>(DEFAULT_VIEWPORT)
	const flowReadyRef = useRef(false)
	const savingRef = useRef(false)
	const nameRef = useRef(name)
	nameRef.current = name

	const liveSnapshot = useMemo<LiveSnapshot>(
		() => ({
			systems: live.systems,
			containers: live.containers,
			services: live.services,
			monitors: live.monitors,
		}),
		[live.systems, live.containers, live.services, live.monitors]
	)
	const snapshotRef = useRef<LiveSnapshot>(liveSnapshot)
	snapshotRef.current = liveSnapshot

	useEffect(() => {
		document.title = "Diagram / Safa"
	}, [])

	const syncGraphFromDocument = useCallback(
		(document: DiagramDocument, options?: { selectedIds?: Set<string>; clearSelection?: boolean }) => {
			const selectedIds = options?.clearSelection
				? new Set<string>()
				: (options?.selectedIds ?? selectedIdsFromGraph(nodesRef.current, edgesRef.current))
			const graph = buildFlowGraph(document, snapshotRef.current, selectedIds)
			nodesRef.current = graph.nodes
			edgesRef.current = graph.edges
			setNodes(graph.nodes)
			setEdges(graph.edges)
			if (options?.clearSelection) {
				setSelection(null)
				return
			}
			setSelection((current) => {
				if (current && selectedIds.has(current.id) && selectionExistsInDocument(document, current)) {
					return current
				}
				return selectionFromDocument(document, selectedIds)
			})
		},
		[setEdges, setNodes]
	)

	const commit = useCallback((nextDoc: DiagramDocument): boolean => {
		const previous = historyRef.current
		if (!previous) return false
		if (!isDiagramDirty(nextDoc, previous.present)) return false
		const next = recordHistory(previous, nextDoc)
		if (next === previous) return false
		historyRef.current = next
		setHistory(next)
		return true
	}, [])

	const readViewport = useCallback((): Viewport => {
		if (flowReadyRef.current) {
			const current = reactFlow.getViewport()
			if (
				current &&
				Number.isFinite(current.x) &&
				Number.isFinite(current.y) &&
				Number.isFinite(current.zoom) &&
				current.zoom > 0
			) {
				viewportRef.current = current
				return current
			}
		}
		return viewportRef.current
	}, [reactFlow])

	const commitFlowGraph = useCallback(
		(nextNodes: DiagramFlowNode[], nextEdges: DiagramFlowEdge[]) => {
			const nextDoc = fromReactFlow({ nodes: nextNodes, edges: nextEdges }, readViewport())
			const selectedIds = selectedIdsFromGraph(nextNodes, nextEdges)
			if (!commit(nextDoc)) return
			syncGraphFromDocument(nextDoc, { selectedIds })
		},
		[commit, readViewport, syncGraphFromDocument]
	)

	useEffect(() => {
		let cancelled = false
		setPhase({ status: "loading" })
		historyRef.current = null
		setHistory(null)
		setSavedDoc(null)
		setSavedName("")
		setSelection(null)
		setSaveError(null)
		savingRef.current = false
		setSaving(false)

		getDiagram(id, client)
			.then((summary) => {
				if (cancelled) return
				const document = summary.document
				const loadedName = summary.name || DEFAULT_DIAGRAM_NAME
				const nextHistory = initHistory(document)
				historyRef.current = nextHistory
				setHistory(nextHistory)
				setName(loadedName)
				setSavedName(loadedName)
				setSavedDoc(document)
				viewportRef.current = document.viewport ?? DEFAULT_VIEWPORT
				flowReadyRef.current = false
				syncGraphFromDocument(document, { clearSelection: true })
				setPhase({ status: "ready" })
			})
			.catch((error) => {
				if (cancelled) return
				setPhase({ status: "error", message: getErrorMessage(error), notFound: isNotFoundError(error) })
			})

		return () => {
			cancelled = true
		}
	}, [client, id, retryToken, syncGraphFromDocument])

	useEffect(() => {
		if (phase.status !== "ready") return
		const current = nodesRef.current
		const applied = applyLiveStates({ nodes: current, edges: edgesRef.current }, liveSnapshot)
		const nextNodes = applied.nodes
		let changed = nextNodes.length !== current.length
		if (!changed) {
			for (let index = 0; index < nextNodes.length; index += 1) {
				if (nextNodes[index] !== current[index]) {
					changed = true
					break
				}
			}
		}
		if (!changed) return
		nodesRef.current = nextNodes
		setNodes(nextNodes)
	}, [liveSnapshot, phase.status, setNodes])

	const handleNodesChange = useCallback<OnNodesChange<DiagramFlowNode>>(
		(changes) => {
			const applied = changes.applyTo(nodesRef.current)
			let next = syncZoneNodeStyles(applied)
			let resizeEnded = false
			const finalDimensions = new Map<string, { width: number; height: number }>()
			for (const change of changes.getByType("dimensions")) {
				if (change.resizing !== false) continue
				resizeEnded = true
				if (change.dimensions) finalDimensions.set(change.id, change.dimensions)
			}
			if (finalDimensions.size > 0) {
				next = next.map((node) => {
					if (node.type !== "diagramZone") return node
					const dimensions = finalDimensions.get(node.id)
					if (!dimensions) return node
					return {
						...node,
						width: dimensions.width,
						height: dimensions.height,
						style: { ...node.style, width: dimensions.width, height: dimensions.height },
					}
				})
			}
			nodesRef.current = next
			setNodes(next)
			if (resizeEnded) {
				commitFlowGraph(next, edgesRef.current)
			}
		},
		[commitFlowGraph, setNodes]
	)

	const handleEdgesChange = useCallback<OnEdgesChange<DiagramFlowEdge>>(
		(changes) => {
			const next = changes.applyTo(edgesRef.current)
			edgesRef.current = next
			setEdges(next)
		},
		[setEdges]
	)

	const handleSelectionChange = useCallback<OnSelectionChangeFunc<DiagramFlowNode, DiagramFlowEdge>>(
		({ nodes: selectedNodes, edges: selectedEdges }) => {
			const firstNode = selectedNodes[0]
			if (firstNode) {
				setSelection({
					kind: firstNode.type === "diagramZone" ? "zone" : "node",
					id: firstNode.id,
				})
				return
			}
			const firstEdge = selectedEdges[0]
			if (firstEdge) {
				setSelection({ kind: "edge", id: firstEdge.id })
				return
			}
			setSelection(null)
		},
		[]
	)

	const handleConnect = useCallback(
		(connection: { source: string | null; target: string | null }) => {
			const source = connection.source
			const target = connection.target
			if (!source || !target) return
			const currentNodes = nodesRef.current
			const sourceNode = currentNodes.find((node) => node.id === source)
			const targetNode = currentNodes.find((node) => node.id === target)
			if (!sourceNode || !targetNode) return
			if (sourceNode.type !== "diagramCard" || targetNode.type !== "diagramCard") return
			const baseDoc = fromReactFlow({ nodes: currentNodes, edges: edgesRef.current }, readViewport())
			const nextDoc = addDiagramEdge(baseDoc, {
				id: createNodeId("edge"),
				source,
				target,
				style: "default",
			})
			if (!commit(nextDoc)) return
			syncGraphFromDocument(nextDoc, { selectedIds: selectedIdsFromGraph(currentNodes, edgesRef.current) })
		},
		[commit, readViewport, syncGraphFromDocument]
	)

	const handleNodeDragStop = useCallback(
		(_event: MouseEvent | TouchEvent, _node: DiagramFlowNode, draggedNodes: DiagramFlowNode[]) => {
			if (draggedNodes.length === 0) return
			const currentNodes = nodesRef.current
			const draggedIds = new Set(draggedNodes.map((entry) => entry.id))
			const zoneRects = new Map<string, FlowRect>()
			for (const zone of currentNodes) {
				if (zone.type !== "diagramZone" || draggedIds.has(zone.id)) continue
				zoneRects.set(zone.id, flowNodeRect(zone, currentNodes))
			}
			const nextNodes = currentNodes.map((current) => {
				if (!draggedIds.has(current.id)) return current
				if (current.type !== "diagramCard") return current
				if (current.parentId && draggedIds.has(current.parentId)) return current
				const rect = flowNodeRect(current, currentNodes)

				let targetZoneId: string | null = null
				let bestOverlap = 0
				let bestArea = Number.POSITIVE_INFINITY
				for (const [zoneId, zoneRect] of zoneRects) {
					const overlap = overlapArea(rect, zoneRect)
					if (overlap <= 0) continue
					const zoneArea = zoneRect.width * zoneRect.height
					if (overlap > bestOverlap || (overlap === bestOverlap && zoneArea < bestArea)) {
						targetZoneId = zoneId
						bestOverlap = overlap
						bestArea = zoneArea
					}
				}

				if (targetZoneId) {
					const zoneRect = zoneRects.get(targetZoneId)
					if (!zoneRect) return current
					const position = { x: rect.x - zoneRect.x, y: rect.y - zoneRect.y }
					if (
						current.parentId === targetZoneId &&
						current.position.x === position.x &&
						current.position.y === position.y
					) {
						return current
					}
					return { ...current, parentId: targetZoneId, position }
				}

				if (current.parentId) {
					const nextCard = { ...current, position: { x: rect.x, y: rect.y } }
					delete nextCard.parentId
					return nextCard
				}
				return current
			})
			commitFlowGraph(nextNodes, edgesRef.current)
		},
		[commitFlowGraph]
	)

	const handleUndo = useCallback(() => {
		const current = historyRef.current
		if (!current || current.past.length === 0) return
		const next = undoHistory(current)
		historyRef.current = next
		setHistory(next)
		syncGraphFromDocument(next.present)
	}, [syncGraphFromDocument])

	const handleRedo = useCallback(() => {
		const current = historyRef.current
		if (!current || current.future.length === 0) return
		const next = redoHistory(current)
		historyRef.current = next
		setHistory(next)
		syncGraphFromDocument(next.present)
	}, [syncGraphFromDocument])

	const handleDeleteSelection = useCallback(() => {
		const current = historyRef.current?.present
		if (!current) return
		const selectedIds = selectedIdsFromGraph(nodesRef.current, edgesRef.current)
		if (selection) selectedIds.add(selection.id)
		if (selectedIds.size === 0) return
		const nextDoc = removeDiagramElements(current, [...selectedIds])
		if (nextDoc.nodes.length === current.nodes.length && nextDoc.edges.length === current.edges.length) return
		commit(nextDoc)
		syncGraphFromDocument(nextDoc, { clearSelection: true })
	}, [commit, selection, syncGraphFromDocument])

	const handlePatchNode = useCallback(
		(id: string, patch: Partial<DiagramCardNode["data"]>) => {
			const current = historyRef.current?.present
			if (!current) return
			const nextDoc = updateCardData(current, id, patch)
			if (!commit(nextDoc)) return
			syncGraphFromDocument(nextDoc)
		},
		[commit, syncGraphFromDocument]
	)

	const handlePatchZone = useCallback(
		(id: string, patch: Partial<DiagramZoneNode["data"]>) => {
			const current = historyRef.current?.present
			if (!current) return
			const nextDoc = updateZoneData(current, id, patch)
			if (!commit(nextDoc)) return
			syncGraphFromDocument(nextDoc)
		},
		[commit, syncGraphFromDocument]
	)

	const handlePatchEdge = useCallback(
		(id: string, patch: Partial<Pick<DiagramEdge, "label" | "style">>) => {
			const current = historyRef.current?.present
			if (!current) return
			const nextDoc = updateEdgeData(current, id, patch)
			if (!commit(nextDoc)) return
			syncGraphFromDocument(nextDoc)
		},
		[commit, syncGraphFromDocument]
	)

	useEffect(() => {
		if (phase.status !== "ready" || readOnly) return
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.defaultPrevented) return
			if (isEditableTarget(event.target, canvasRef.current)) return
			const key = event.key.toLowerCase()
			const modifier = event.metaKey || event.ctrlKey
			if (modifier && !event.altKey) {
				if (key === "z") {
					event.preventDefault()
					if (event.shiftKey) handleRedo()
					else handleUndo()
					return
				}
				if (key === "y" && !event.shiftKey) {
					event.preventDefault()
					handleRedo()
					return
				}
			}
			if ((event.key === "Delete" || event.key === "Backspace") && !modifier && !event.altKey) {
				event.preventDefault()
				handleDeleteSelection()
			}
		}
		window.addEventListener("keydown", handleKeyDown)
		return () => window.removeEventListener("keydown", handleKeyDown)
	}, [handleDeleteSelection, handleRedo, handleUndo, phase.status, readOnly])

	const dirty =
		phase.status === "ready" &&
		history !== null &&
		savedDoc !== null &&
		(isDiagramDirty(history.present, savedDoc) || name !== savedName)

	useEffect(() => {
		if (!dirty) return
		const handleBeforeUnload = (event: BeforeUnloadEvent) => {
			event.preventDefault()
			event.returnValue = ""
		}
		window.addEventListener("beforeunload", handleBeforeUnload)
		return () => window.removeEventListener("beforeunload", handleBeforeUnload)
	}, [dirty])

	useEffect(() => {
		if (!dirty) return
		return registerNavigationGuard(() => window.confirm("You have unsaved changes. Leave without saving?"))
	}, [dirty])

	const viewportCenterPosition = useCallback(
		(width: number, height: number): { x: number; y: number } => {
			const canvas = canvasRef.current
			if (!canvas) return { x: 0, y: 0 }
			const rect = canvas.getBoundingClientRect()
			if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 }
			try {
				const point = reactFlow.screenToFlowPosition({
					x: rect.left + rect.width / 2,
					y: rect.top + rect.height / 2,
				})
				if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return { x: 0, y: 0 }
				return {
					x: Math.round((point.x - width / 2) / 10) * 10,
					y: Math.round((point.y - height / 2) / 10) * 10,
				}
			} catch {
				return { x: 0, y: 0 }
			}
		},
		[reactFlow]
	)

	const handleAddNode = useCallback(() => {
		const current = historyRef.current?.present
		if (!current) return
		const node: DiagramCardNode = {
			id: createNodeId("node"),
			kind: "node",
			position: viewportCenterPosition(DIAGRAM_CARD_WIDTH, DIAGRAM_CARD_HEIGHT),
			data: { label: "New node", type: "generic" },
		}
		const nextDoc = addDiagramNode(current, node)
		commit(nextDoc)
		syncGraphFromDocument(nextDoc, { selectedIds: new Set([node.id]) })
	}, [commit, syncGraphFromDocument, viewportCenterPosition])

	const handleAddZone = useCallback(() => {
		const current = historyRef.current?.present
		if (!current) return
		const zone: DiagramZoneNode = {
			id: createNodeId("zone"),
			kind: "zone",
			position: viewportCenterPosition(DEFAULT_ZONE_SIZE.width, DEFAULT_ZONE_SIZE.height),
			size: { ...DEFAULT_ZONE_SIZE },
			data: { label: "New zone", color: "default" },
		}
		const nextDoc = addDiagramNode(current, zone)
		commit(nextDoc)
		syncGraphFromDocument(nextDoc, { selectedIds: new Set([zone.id]) })
	}, [commit, syncGraphFromDocument, viewportCenterPosition])

	const handleSave = useCallback(async () => {
		const current = historyRef.current?.present
		if (!current || savingRef.current) return
		savingRef.current = true
		setSaving(true)
		setSaveError(null)
		try {
			const document = { ...current, viewport: readViewport() }
			const saved = await saveDiagram(id, { name, document }, client)
			setSavedDoc(saved.document)
			setSavedName(saved.name)
			if (nameRef.current === name && saved.name !== name) setName(saved.name)
			toast({ title: "Diagram saved", description: `Saved "${saved.name}".` })
		} catch (error) {
			const message = getErrorMessage(error)
			setSaveError(message)
			toast({ title: "Save failed", description: message, variant: "destructive" })
		} finally {
			savingRef.current = false
			setSaving(false)
		}
	}, [client, id, name, readViewport])

	const handleAutoLayout = useCallback(() => {
		const current = historyRef.current?.present
		if (!current) return
		const nextDoc = autoLayoutDocument(current)
		commit(nextDoc)
		syncGraphFromDocument(nextDoc)
	}, [commit, syncGraphFromDocument])

	const handleImportDocument = useCallback(
		(document: DiagramDocument) => {
			setSaveError(null)
			commit(document)
			syncGraphFromDocument(document, { clearSelection: true })
			toast({ title: "Diagram imported", description: "Imported JSON is loaded. Save to keep the changes." })
		},
		[commit, syncGraphFromDocument]
	)

	const handleExport = useCallback(() => {
		const current = historyRef.current?.present
		if (!current) return
		const blob = new Blob([serializeDiagramDocument(current)], { type: "application/json" })
		const url = URL.createObjectURL(blob)
		const anchor = document.createElement("a")
		anchor.href = url
		anchor.download = `${diagramFileSlug(name)}.diagram.json`
		document.body.appendChild(anchor)
		anchor.click()
		anchor.remove()
		setTimeout(() => URL.revokeObjectURL(url), 0)
	}, [name])

	const handleFitView = useCallback(() => {
		reactFlow.fitView({ padding: 0.2 })
	}, [reactFlow])

	const handleMove = useCallback<OnMove>((_event, viewport) => {
		viewportRef.current = viewport
	}, [])

	const currentDoc = history?.present ?? null
	const diagramsPath = getPagePath($router, "diagrams")

	const handlePresent = () => {
		setKiosk(true)
		if (typeof window === "undefined") return
		const params = new URLSearchParams(window.location.search)
		params.set("kiosk", "1")
		window.history.replaceState(null, "", `${window.location.pathname}?${params.toString()}`)
		syncCurrentNavigationUrl()
	}

	const handleExitPresentation = () => {
		if (kiosk) {
			setKiosk(false)
			if (typeof window !== "undefined") {
				window.history.replaceState(null, "", window.location.pathname + clearKioskSearch(window.location.search))
				syncCurrentNavigationUrl()
			}
			return
		}
		navigate(diagramsPath)
	}

	const readOnlyGraph = useMemo<{ nodes: DiagramFlowNode[]; edges: DiagramFlowEdge[] }>(() => {
		if (!readOnly || currentDoc === null) return { nodes: [], edges: [] }
		return applyLiveStates(buildFlowGraph(currentDoc, liveSnapshot), liveSnapshot)
	}, [currentDoc, liveSnapshot, readOnly])

	const liveErrorBanner = live.error ? (
		<div
			role="alert"
			className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive"
		>
			Some live data could not be loaded: {live.error}
		</div>
	) : null

	if (phase.status === "loading") {
		return (
			<div className="flex flex-col gap-4 py-2">
				<div className="flex items-center">
					<Button asChild variant="ghost" size="sm" className="-ms-2">
						<Link href={diagramsPath}>
							<ArrowLeftIcon className="me-2 size-4" />
							Back to diagrams
						</Link>
					</Button>
				</div>
				<output
					aria-live="polite"
					className="flex min-h-[320px] flex-col items-center justify-center gap-3 rounded-lg border border-dashed p-6 text-center"
				>
					<LoaderCircleIcon className="size-8 animate-spin text-muted-foreground" />
					<p className="text-sm text-muted-foreground">Loading diagram...</p>
				</output>
			</div>
		)
	}

	if (phase.status === "error") {
		return (
			<div className="flex flex-col gap-4 py-2">
				<div className="flex items-center">
					<Button asChild variant="ghost" size="sm" className="-ms-2">
						<Link href={diagramsPath}>
							<ArrowLeftIcon className="me-2 size-4" />
							Back to diagrams
						</Link>
					</Button>
				</div>
				<div
					role="alert"
					className="flex min-h-[320px] flex-col items-center justify-center gap-3 rounded-lg border border-dashed p-6 text-center"
				>
					<p className="text-base font-medium">{phase.notFound ? "Diagram not found" : "Couldn't load diagram"}</p>
					<p className="max-w-md break-words text-sm text-muted-foreground">
						{phase.notFound ? "This diagram doesn't exist or isn't available to your account." : phase.message}
					</p>
					<div className="flex flex-wrap items-center justify-center gap-2">
						<Button type="button" variant="outline" onClick={() => setRetryToken((token) => token + 1)}>
							<RefreshCwIcon className="me-2 size-4" />
							Retry
						</Button>
						<Button asChild variant="ghost">
							<Link href={diagramsPath}>Back to diagrams</Link>
						</Button>
					</div>
				</div>
			</div>
		)
	}

	if (readOnly) {
		return (
			<KioskShell onExit={handleExitPresentation}>
				{isNarrowViewport && !kiosk && (
					<header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border/60 bg-card/60 px-3 py-2 pe-24">
						<p className="min-w-0 max-w-full truncate text-sm font-medium">{name || DEFAULT_DIAGRAM_NAME}</p>
						<p className="text-xs text-muted-foreground">Editing is available on desktop</p>
						<Link href={diagramsPath} className="text-xs font-medium text-primary underline-offset-4 hover:underline">
							Back to diagrams
						</Link>
						<Button type="button" variant="outline" size="sm" className="ms-auto" onClick={handlePresent}>
							<MonitorPlayIcon className="me-1.5 size-4" />
							Present
						</Button>
					</header>
				)}
				{liveErrorBanner && <div className="shrink-0 px-3 pt-2 pe-24">{liveErrorBanner}</div>}
				<div className="relative min-h-0 flex-1 overflow-hidden">
					<div className="h-full w-full [&_[data-handleid]]:pointer-events-none [&_[data-handleid]]:opacity-0">
						<ReactFlow
							nodes={readOnlyGraph.nodes}
							edges={readOnlyGraph.edges}
							nodeTypes={nodeTypes}
							fitView
							fitViewOptions={FIT_VIEW_OPTIONS}
							onlyRenderVisibleElements
							minZoom={0.2}
							maxZoom={2}
							nodesDraggable={false}
							nodesConnectable={false}
							elementsSelectable={false}
							deleteKeyCode={null}
							panOnDrag
							zoomOnScroll
							zoomOnPinch
							forceColorMode={resolvedTheme}
							className="h-full w-full"
						>
							<Background variant={BackgroundVariant.Dots} gap={20} size={1} />
							<Controls showInteractive={false} />
						</ReactFlow>
					</div>
				</div>
			</KioskShell>
		)
	}

	return (
		<div className="flex flex-col gap-3 py-2">
			<DiagramToolbar
				name={name}
				onNameChange={setName}
				dirty={dirty}
				saving={saving}
				canUndo={(history?.past.length ?? 0) > 0}
				canRedo={(history?.future.length ?? 0) > 0}
				onSave={handleSave}
				onUndo={handleUndo}
				onRedo={handleRedo}
				onAutoLayout={handleAutoLayout}
				onImportDocument={handleImportDocument}
				onExport={handleExport}
				onAddNode={handleAddNode}
				onAddZone={handleAddZone}
				onFitView={handleFitView}
				onPresent={handlePresent}
			/>

			{liveErrorBanner}

			{saveError && (
				<div
					role="alert"
					className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive"
				>
					<p className="flex-1 break-words">{saveError}</p>
					<Button
						type="button"
						variant="ghost"
						size="sm"
						className="h-auto shrink-0 px-2 py-0.5 text-xs hover:bg-destructive/10 hover:text-destructive"
						onClick={() => setSaveError(null)}
					>
						Dismiss
					</Button>
				</div>
			)}

			<div className="flex flex-col gap-3 xl:flex-row">
				<div className="relative h-[72dvh] min-h-[420px] min-w-0 flex-1 overflow-hidden rounded-lg border bg-card">
					<div ref={canvasRef} className="h-full w-full">
						<ReactFlow
							nodes={nodes}
							edges={edges}
							nodeTypes={nodeTypes}
							onNodesChange={handleNodesChange}
							onEdgesChange={handleEdgesChange}
							onConnect={handleConnect}
							onNodeDragStop={handleNodeDragStop}
							onSelectionChange={handleSelectionChange}
							onMove={handleMove}
							onInit={() => {
								flowReadyRef.current = true
							}}
							connectionMode={ConnectionMode.Loose}
							snapToGrid
							snapGrid={SNAP_GRID}
							fitView
							fitViewOptions={FIT_VIEW_OPTIONS}
							onlyRenderVisibleElements
							deleteKeyCode={null}
							minZoom={0.2}
							maxZoom={2}
							forceColorMode={resolvedTheme}
							className="h-full w-full"
						>
							<Background variant={BackgroundVariant.Dots} gap={20} size={1} />
							<Controls showInteractive={false} />
						</ReactFlow>
					</div>

					{currentDoc !== null && nodes.length === 0 && (
						<div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
							<div className="pointer-events-auto max-w-sm rounded-lg border bg-card/95 p-5 text-center shadow-sm">
								<p className="text-sm font-medium">This diagram is empty</p>
								<p className="mt-1 text-xs text-muted-foreground">
									Add a node or zone to start mapping your architecture.
								</p>
								<div className="mt-3 flex flex-wrap justify-center gap-2">
									<Button type="button" size="sm" onClick={handleAddNode}>
										<PlusIcon className="me-2 size-4" />
										Add node
									</Button>
									<Button type="button" size="sm" variant="outline" onClick={handleAddZone}>
										<SquareDashedIcon className="me-2 size-4" />
										Add zone
									</Button>
								</div>
							</div>
						</div>
					)}
				</div>

				<aside className="w-full shrink-0 xl:h-[72dvh] xl:w-[300px] xl:overflow-y-auto" aria-label="Diagram inspector">
					{currentDoc !== null && (
						<DiagramInspector
							document={currentDoc}
							selection={selection}
							snapshot={liveSnapshot}
							onPatchNode={handlePatchNode}
							onPatchZone={handlePatchZone}
							onPatchEdge={handlePatchEdge}
							onDeleteSelection={handleDeleteSelection}
						/>
					)}
				</aside>
			</div>
		</div>
	)
}

export default function DiagramEditorPage({ id }: { id: string }) {
	return (
		<ReactFlowProvider>
			<DiagramEditor id={id} />
		</ReactFlowProvider>
	)
}
