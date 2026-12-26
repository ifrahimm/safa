import { ContainerHealth, ServiceStatus, ServiceSubState } from "@/lib/enums"
import { decimalString, formatBytes, formatMicroseconds } from "@/lib/utils"
import type { ContainerRecord, NetworkMonitorRecord, SystemRecord, SystemdRecord } from "@/types"

export type LiveStatus = "good" | "warn" | "bad" | "muted" | "unknown" | "static"

export const LIVE_STATUS_LABELS: Record<LiveStatus, string> = {
	good: "Good",
	warn: "Warning",
	bad: "Bad",
	muted: "Muted",
	unknown: "Unknown",
	static: "Static",
}

export const STATUS_DOT_CLASS: Record<LiveStatus, string> = {
	good: "bg-green-500",
	warn: "bg-yellow-500",
	bad: "bg-red-500",
	muted: "bg-zinc-500",
	unknown: "bg-zinc-400",
	static: "bg-transparent",
}

function finiteOrZero(value: number): number {
	return Number.isFinite(value) ? value : 0
}

export function systemLiveStatus(status: SystemRecord["status"]): LiveStatus {
	switch (status) {
		case "up":
			return "good"
		case "down":
			return "bad"
		case "paused":
			return "muted"
		case "pending":
			return "warn"
		default:
			return "unknown"
	}
}

export function containerLiveStatus(c: Pick<ContainerRecord, "health" | "status">): LiveStatus {
	if (c.health === ContainerHealth.Healthy) return "good"
	if (c.health === ContainerHealth.Unhealthy) return "bad"
	if (c.health === ContainerHealth.Starting) return "warn"

	const status = c.status ?? ""
	if (status.startsWith("Restarting")) return "warn"
	if (status.startsWith("Created")) return "unknown"
	if (status.startsWith("Paused") || status.includes("(Paused)")) return "warn"
	if (status.startsWith("Up")) return "good"
	if (status.startsWith("Exited") || status.startsWith("Dead")) return "bad"
	return "unknown"
}

export function serviceLiveStatus(s: Pick<SystemdRecord, "state" | "sub">): LiveStatus {
	if (s.state === ServiceStatus.Failed || s.sub === ServiceSubState.Failed) return "bad"
	if (s.state === ServiceStatus.Active) return "good"
	if (
		s.state === ServiceStatus.Activating ||
		s.state === ServiceStatus.Deactivating ||
		s.state === ServiceStatus.Reloading
	) {
		return "warn"
	}
	if (s.state === ServiceStatus.Inactive) return "muted"
	return "unknown"
}

export function monitorLiveStatus(
	m: Pick<NetworkMonitorRecord, "enabled" | "loss1h" | "res">,
	systemStatus?: SystemRecord["status"]
): LiveStatus {
	if (!m.enabled) return "muted"
	if (systemStatus === "paused") return "muted"
	if (systemStatus === "down") return "bad"
	if (systemStatus === "pending") return "warn"
	if (finiteOrZero(m.loss1h) >= 100) return "bad"
	if (finiteOrZero(m.res) <= 0) return "bad"
	return "good"
}

export function formatSystemMetric(info: Pick<SystemRecord["info"], "cpu" | "mp">): string {
	const cpu = Math.round(finiteOrZero(info?.cpu))
	const memory = Math.round(finiteOrZero(info?.mp))
	return `${cpu}% CPU · ${memory}% RAM`
}

function formatMemory(memory: number): string {
	const mb = finiteOrZero(memory)
	if (mb < 1024) return `${Math.round(mb)} MB`
	return `${(mb / 1024).toFixed(1)} GB`
}

export function formatContainerMetric(c: Pick<ContainerRecord, "cpu" | "memory">): string {
	const cpu = finiteOrZero(c?.cpu).toFixed(1)
	return `${cpu}% CPU · ${formatMemory(c?.memory ?? 0)}`
}

function formatServiceMemory(memory: number): string {
	const formatted = formatBytes(finiteOrZero(memory), false, undefined, false)
	const digits = formatted.value >= 10 ? 1 : 2
	return `${decimalString(formatted.value, digits)} ${formatted.unit}`
}

export function formatServiceMetric(s: Pick<SystemdRecord, "cpu" | "memory">): string {
	const cpu = finiteOrZero(s?.cpu).toFixed(1)
	return `${cpu}% CPU · ${formatServiceMemory(s?.memory ?? 0)}`
}

export function formatMonitorMetric(m: Pick<NetworkMonitorRecord, "res" | "loss1h">): string {
	const loss = finiteOrZero(m?.loss1h)
	return `${formatMicroseconds(m?.res)} · ${loss}% loss`
}
