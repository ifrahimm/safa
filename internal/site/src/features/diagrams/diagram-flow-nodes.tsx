import { Handle, NodeResizer, Position, type Node, type NodeProps } from "@xyflow/react"
import {
	BoxIcon,
	CloudIcon,
	ContainerIcon,
	CpuIcon,
	DatabaseIcon,
	EyeIcon,
	FolderIcon,
	GlobeIcon,
	HardDriveIcon,
	LayersIcon,
	LockIcon,
	MonitorIcon,
	NetworkIcon,
	PlugIcon,
	RadioIcon,
	ServerIcon,
	ShieldIcon,
	TerminalIcon,
	UserIcon,
	WorkflowIcon,
	type LucideIcon,
} from "lucide-react"
import type { CSSProperties } from "react"
import { StatusDot } from "@/features/canvas/status-dot"
import { LIVE_STATUS_LABELS } from "@/features/live/status"
import { cn } from "@/lib/utils"
import type { DiagramCardFlowData, DiagramZoneFlowData } from "./canvas-model"
import type { DiagramIcon, DiagramNodeType, DiagramZoneColor } from "./document"

export const DIAGRAM_CARD_WIDTH = 200
export const DIAGRAM_CARD_HEIGHT = 84

const DIAGRAM_CARD_NODE_FALLBACK_LABEL = "Untitled node"
const DIAGRAM_ZONE_NODE_FALLBACK_LABEL = "Untitled zone"

export const DIAGRAM_ICON_COMPONENTS: Record<DiagramIcon, LucideIcon> = {
	user: UserIcon,
	monitor: MonitorIcon,
	terminal: TerminalIcon,
	globe: GlobeIcon,
	server: ServerIcon,
	database: DatabaseIcon,
	shield: ShieldIcon,
	cloud: CloudIcon,
	box: BoxIcon,
	container: ContainerIcon,
	network: NetworkIcon,
	lock: LockIcon,
	cpu: CpuIcon,
	"hard-drive": HardDriveIcon,
	folder: FolderIcon,
	workflow: WorkflowIcon,
	plug: PlugIcon,
	radio: RadioIcon,
	eye: EyeIcon,
	layers: LayersIcon,
}

const NODE_TYPE_ICONS: Record<DiagramNodeType, LucideIcon> = {
	external: GlobeIcon,
	frontend: EyeIcon,
	backend: ServerIcon,
	database: DatabaseIcon,
	security: ShieldIcon,
	cloud: CloudIcon,
	system: CpuIcon,
	service: WorkflowIcon,
	container: ContainerIcon,
	storage: HardDriveIcon,
	generic: BoxIcon,
}

const NODE_TYPE_ACCENTS: Record<DiagramNodeType, string> = {
	external: "bg-slate-500/10 text-slate-600 dark:text-slate-300",
	frontend: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
	backend: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
	database: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
	security: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
	cloud: "bg-cyan-500/10 text-cyan-600 dark:text-cyan-400",
	system: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
	service: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400",
	container: "bg-teal-500/10 text-teal-600 dark:text-teal-400",
	storage: "bg-orange-500/10 text-orange-600 dark:text-orange-400",
	generic: "bg-muted text-muted-foreground",
}

const ZONE_PALETTE: Record<DiagramZoneColor, { frame: string; header: string }> = {
	default: { frame: "border-border bg-muted/20", header: "text-muted-foreground" },
	blue: { frame: "border-blue-500/45 bg-blue-500/5 dark:bg-blue-500/10", header: "text-blue-700 dark:text-blue-300" },
	green: {
		frame: "border-emerald-500/45 bg-emerald-500/5 dark:bg-emerald-500/10",
		header: "text-emerald-700 dark:text-emerald-300",
	},
	amber: {
		frame: "border-amber-500/45 bg-amber-500/5 dark:bg-amber-500/10",
		header: "text-amber-700 dark:text-amber-300",
	},
	violet: {
		frame: "border-violet-500/45 bg-violet-500/5 dark:bg-violet-500/10",
		header: "text-violet-700 dark:text-violet-300",
	},
	rose: { frame: "border-rose-500/45 bg-rose-500/5 dark:bg-rose-500/10", header: "text-rose-700 dark:text-rose-300" },
}

const HANDLE_STYLE: CSSProperties = {
	width: 10,
	height: 10,
	borderWidth: 2,
	borderColor: "var(--background)",
	backgroundColor: "var(--primary)",
}

type DiagramCardNodeType = Node<DiagramCardFlowData>
type DiagramZoneNodeType = Node<DiagramZoneFlowData>

type DiagramCardNodeProps = NodeProps<DiagramCardNodeType>
type DiagramZoneNodeProps = NodeProps<DiagramZoneNodeType>

function cardIcon(card: DiagramCardFlowData["diagramNode"]): LucideIcon {
	if (card.data.icon) return DIAGRAM_ICON_COMPONENTS[card.data.icon]
	return NODE_TYPE_ICONS[card.data.type] ?? BoxIcon
}

export function DiagramCardNode({ data, selected, isConnectable }: DiagramCardNodeProps) {
	const card = data.diagramNode
	const live = data.live
	const label = card.data.label.trim() || DIAGRAM_CARD_NODE_FALLBACK_LABEL
	const sublabel = card.data.sublabel?.trim()
	const hasBinding = card.data.binding !== undefined
	const status = live?.status ?? "unknown"
	const statusLabel = live && !live.resolved ? "Not found" : LIVE_STATUS_LABELS[status]
	const showMetric = card.data.showLiveValues !== false && live?.resolved === true && Boolean(live.metric)
	const Icon = cardIcon(card)
	const accent = NODE_TYPE_ACCENTS[card.data.type] ?? NODE_TYPE_ACCENTS.generic

	return (
		<div
			className={cn(
				"flex h-full w-full items-center gap-2.5 overflow-hidden rounded-lg border bg-card px-3 py-2 text-card-foreground shadow-xs transition-colors",
				selected ? "border-primary ring-2 ring-primary/35" : "border-border/70 hover:border-primary/40"
			)}
		>
			<span className={cn("flex size-8 shrink-0 items-center justify-center rounded-md", accent)} aria-hidden="true">
				<Icon className="size-4" />
			</span>
			<span className="flex min-w-0 flex-1 flex-col gap-0.5">
				<span className="flex min-w-0 items-center gap-1.5">
					<span className="truncate text-[13px] font-medium leading-tight" title={label}>
						{label}
					</span>
					{hasBinding && <StatusDot status={status} label={`${label}: ${statusLabel}`} className="ms-auto" />}
				</span>
				{sublabel && (
					<span className="truncate text-[11px] leading-tight text-muted-foreground" title={sublabel}>
						{sublabel}
					</span>
				)}
				{showMetric && live?.metric && (
					<span className="truncate text-[10px] leading-tight tabular-nums text-muted-foreground" title={live.metric}>
						{live.metric}
					</span>
				)}
			</span>
			<Handle type="target" position={Position.Left} isConnectable={isConnectable} style={HANDLE_STYLE} />
			<Handle type="source" position={Position.Right} isConnectable={isConnectable} style={HANDLE_STYLE} />
		</div>
	)
}

export function DiagramZoneNode({ data, selected }: DiagramZoneNodeProps) {
	const zone = data.diagramNode
	const label = zone.data.label.trim() || DIAGRAM_ZONE_NODE_FALLBACK_LABEL
	const palette = ZONE_PALETTE[zone.data.color] ?? ZONE_PALETTE.default

	return (
		<>
			<NodeResizer isVisible={selected} minWidth={180} minHeight={120} color="var(--primary)" />
			<div
				className={cn(
					"flex h-full w-full flex-col overflow-hidden rounded-lg border-2 transition-shadow",
					palette.frame,
					selected && "ring-2 ring-primary/40"
				)}
			>
				<div className={cn("flex h-6 shrink-0 items-center border-b border-border/40 px-3", palette.header)}>
					<span className="truncate text-[11px] font-semibold uppercase tracking-wide">{label}</span>
				</div>
			</div>
		</>
	)
}
