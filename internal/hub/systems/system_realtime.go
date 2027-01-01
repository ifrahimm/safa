package systems

import (
	"encoding/json"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/apis"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/subscriptions"
	"github.com/ifrahimm/safa/internal/common"
	"github.com/ifrahimm/safa/internal/entities/container"
	"github.com/ifrahimm/safa/internal/entities/monitor"
	"github.com/ifrahimm/safa/internal/entities/proxmox"
	"github.com/ifrahimm/safa/internal/entities/system"
	"github.com/ifrahimm/safa/internal/entities/systemd"
	"github.com/ifrahimm/safa/internal/hub/utils"
)

type realtimeContainer struct {
	ID        string                 `json:"id"`
	System    string                 `json:"system"`
	Name      string                 `json:"name"`
	Image     string                 `json:"image"`
	Ports     string                 `json:"ports"`
	Stack     string                 `json:"stack,omitempty"`
	Status    string                 `json:"status"`
	Health    container.DockerHealth `json:"health"`
	CPU       float64                `json:"cpu"`
	Memory    float64                `json:"memory"`
	Net       uint64                 `json:"net"`
	DiskIO    bool                   `json:"diskIo"`
	DiskRead  uint64                 `json:"diskRead"`
	DiskWrite uint64                 `json:"diskWrite"`
	Updatable bool                   `json:"updatable,omitempty"`
	Updated   int64                  `json:"updated"`
}

type realtimeService struct {
	ID      string                  `json:"id"`
	System  string                  `json:"system"`
	Name    string                  `json:"name"`
	State   systemd.ServiceState    `json:"state"`
	Sub     systemd.ServiceSubState `json:"sub"`
	CPU     float64                 `json:"cpu"`
	CPUP    float64                 `json:"cpuPeak"`
	Memory  uint64                  `json:"memory"`
	MemPeak uint64                  `json:"memPeak"`
	Updated int64                   `json:"updated"`
}

type realtimeInfo struct {
	system.Info
	GpuPct *float64 `json:"g,omitempty"`
}

type realtimePayload struct {
	Stats      system.Stats             `json:"stats"`
	Info       realtimeInfo             `json:"info"`
	Container  []*container.Stats       `json:"container"`
	Monitors   map[string]monitor.Stats `json:"Monitors"`
	Pve        []proxmox.GuestStats     `json:"pve,omitempty"`
	Containers *[]realtimeContainer     `json:"containers,omitempty"`
	Services   *[]realtimeService       `json:"services,omitempty"`
}

type subscriptionInfo struct {
	subscription     string
	connectedClients int
	fetching         bool
}

type realtimeFetch struct {
	systemID     string
	subscription string
	info         *subscriptionInfo
}

// realtimeSend identifies a message being delivered to one client.
type realtimeSend struct {
	clientID     string
	subscription string
}

// onRealtimeConnectRequest handles client connection events for realtime subscriptions.
// It cleans up existing subscriptions when a client connects.
func (sm *SystemManager) onRealtimeConnectRequest(e *core.RealtimeConnectRequestEvent) error {
	// after e.Next() is the client disconnection
	e.Next()
	subscriptions := e.Client.Subscriptions()
	for k := range subscriptions {
		sm.removeRealtimeSubscription(k, subscriptions[k])
	}
	return nil
}

// onRealtimeSubscribeRequest handles client subscription events for realtime metrics.
// It tracks new subscriptions and unsubscriptions to manage the realtime worker lifecycle.
func (sm *SystemManager) onRealtimeSubscribeRequest(e *core.RealtimeSubscribeRequestEvent) error {
	// Parse with PocketBase's own subscription parser before changing the real
	// client. Reject the entire request if any metrics target is inaccessible.
	requested := subscriptions.NewDefaultClient()
	requested.Subscribe(e.Subscriptions...)
	for topic, options := range requested.Subscriptions() {
		if !strings.HasPrefix(topic, "rt_metrics") {
			continue
		}
		systemID := options.Query["system"]
		system, err := sm.GetSystem(systemID)
		if err != nil {
			// The manager populates asynchronously at startup and skips paused
			// systems. Fall back to an existing stored record so stream
			// subscriptions aren't rejected before the worker can fetch data.
			if systemID == "" {
				return e.NotFoundError("", nil)
			}
			if _, recordErr := e.App.FindRecordById("systems", systemID); recordErr != nil {
				return e.NotFoundError("", nil)
			}
			system = &System{Id: systemID}
		}
		if !system.HasUser(e.App, e.Auth) {
			return e.NotFoundError("", nil)
		}
	}
	oldSubs := e.Client.Subscriptions()
	// after e.Next() is the result of the subscribe request
	err := e.Next()
	newSubs := e.Client.Subscriptions()

	// handle new subscriptions
	for k, options := range newSubs {
		if _, ok := oldSubs[k]; !ok {
			if strings.HasPrefix(k, "rt_metrics") {
				sm.addRealtimeSubscription(options.Query["system"], k)
			}
		}
	}
	// handle unsubscriptions
	for k := range oldSubs {
		if _, ok := newSubs[k]; !ok {
			sm.removeRealtimeSubscription(k, oldSubs[k])
		}
	}

	return err
}

// addRealtimeSubscription tracks a subscriber and starts a worker if necessary.
func (sm *SystemManager) addRealtimeSubscription(systemID, subscription string) {
	sm.realtimeMutex.Lock()
	defer sm.realtimeMutex.Unlock()

	if sm.activeSubscriptions == nil {
		sm.activeSubscriptions = make(map[string]*subscriptionInfo)
	}
	info, ok := sm.activeSubscriptions[systemID]
	if !ok {
		info = &subscriptionInfo{subscription: subscription}
		sm.activeSubscriptions[systemID] = info
	}
	info.connectedClients++

	if !sm.realtimeWorkerRun {
		sm.realtimeWorkerRun = true
		stop := make(chan struct{})
		sm.realtimeWorkerStop = stop
		go sm.startRealtimeWorker(stop)
	}
}

// stopRealtimeWorker stops the current worker generation, if any.
func (sm *SystemManager) stopRealtimeWorker() {
	sm.realtimeMutex.Lock()
	defer sm.realtimeMutex.Unlock()
	sm.stopRealtimeWorkerLocked()
}

func (sm *SystemManager) stopRealtimeWorkerLocked() {
	if !sm.realtimeWorkerRun {
		return
	}
	close(sm.realtimeWorkerStop)
	sm.realtimeWorkerStop = nil
	sm.realtimeWorkerRun = false
}

// removeRealtimeSubscription removes a realtime subscription and checks if the worker should be stopped.
// It only processes subscriptions with the "rt_metrics" prefix and triggers cleanup when subscriptions are removed.
func (sm *SystemManager) removeRealtimeSubscription(subscription string, options subscriptions.SubscriptionOptions) {
	if strings.HasPrefix(subscription, "rt_metrics") {
		systemID := options.Query["system"]
		sm.realtimeMutex.Lock()
		if info, ok := sm.activeSubscriptions[systemID]; ok {
			info.connectedClients--
			if info.connectedClients <= 0 {
				delete(sm.activeSubscriptions, systemID)
			}
		}
		if len(sm.activeSubscriptions) == 0 {
			sm.stopRealtimeWorkerLocked()
		}
		sm.realtimeMutex.Unlock()
	}
}

// startRealtimeWorker runs the main loop for fetching realtime data from agents.
// It continuously fetches system data and broadcasts it to subscribed clients via WebSocket.
func (sm *SystemManager) startRealtimeWorker(stop <-chan struct{}) {
	sm.fetchRealtimeDataAndNotify()
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-stop:
			return
		case <-ticker.C:
			sm.fetchRealtimeDataAndNotify()
		}
	}
}

// fetchRealtimeDataAndNotify fetches realtime data for all active subscriptions and notifies the clients.
func (sm *SystemManager) fetchRealtimeDataAndNotify() {
	for _, fetch := range sm.claimRealtimeFetches() {
		system, err := sm.GetSystem(fetch.systemID)
		if err != nil || system.GetStatus() != up {
			// Do not hammer offline hosts over SSH on every realtime tick.
			sm.finishRealtimeFetch(fetch)
			continue
		}
		go func(fetch realtimeFetch) {
			defer sm.finishRealtimeFetch(fetch)
			data, err := system.fetchDataFromAgent(common.DataRequestOptions{CacheTimeMs: 1000})
			if err != nil {
				return
			}
			bytes, err := marshalRealtimeData(fetch.systemID, data)
			if err == nil {
				sm.notify(sm.hub, system, fetch.subscription, bytes)
			}
		}(fetch)
	}
}

// claimRealtimeFetches takes a stable snapshot and marks each selected system as
// in flight. Slow agents are skipped on later ticks until their fetch completes.
func (sm *SystemManager) claimRealtimeFetches() []realtimeFetch {
	sm.realtimeMutex.Lock()
	defer sm.realtimeMutex.Unlock()

	fetches := make([]realtimeFetch, 0, len(sm.activeSubscriptions))
	for systemID, info := range sm.activeSubscriptions {
		if info.fetching {
			continue
		}
		info.fetching = true
		fetches = append(fetches, realtimeFetch{
			systemID:     systemID,
			subscription: info.subscription,
			info:         info,
		})
	}
	return fetches
}

func (sm *SystemManager) finishRealtimeFetch(fetch realtimeFetch) {
	sm.realtimeMutex.Lock()
	defer sm.realtimeMutex.Unlock()
	// A subscription may have been removed and recreated while the old request
	// was running. Only release the exact entry claimed by this request.
	if info := sm.activeSubscriptions[fetch.systemID]; info == fetch.info {
		info.fetching = false
	}
}

// marshalRealtimeData marshals combined agent data for a realtime broadcast, converting
// per-monitor results and Proxmox guests into the metric shapes the frontend charts expect
// and exposing full live container/service records for streamed UI state.
func marshalRealtimeData(systemID string, data *system.CombinedData) ([]byte, error) {
	sanitizeNilEntries(data)
	migrateDeprecatedFields(data, false)
	now := time.Now().UTC()
	nowMilli := now.UnixMilli()

	var monitorStats map[string]monitor.Stats
	if len(data.Monitors) > 0 {
		monitorStats = make(map[string]monitor.Stats, len(data.Monitors))
		for id, result := range data.Monitors {
			monitorStats[id] = monitor.Stats{}.FromResult(result)
		}
	}
	var pveStats []proxmox.GuestStats
	if len(data.Proxmox) > 0 {
		pveStats = proxmox.RunningStats(data.Proxmox)
	}

	data.Info.Containers = getContainerCounts(data.Containers)
	data.Info.LastSeen = now.Unix()
	data.Info.SwapPct = data.Stats.SwapUsedPct()
	data.Info.BandwidthBytesSent, data.Info.BandwidthBytesRecv = data.Stats.Bandwidth[0], data.Stats.Bandwidth[1]
	info := realtimeInfo{Info: data.Info}
	if len(data.Stats.GPUData) > 0 {
		gpu := data.Info.GpuPct
		info.GpuPct = &gpu
	}

	var liveContainers *[]realtimeContainer
	if data.Containers != nil {
		containers := buildRealtimeContainers(systemID, data.Containers, nowMilli)
		liveContainers = &containers
	}
	payload := realtimePayload{
		Stats:      data.Stats,
		Info:       info,
		Container:  data.Containers,
		Monitors:   monitorStats,
		Pve:        pveStats,
		Containers: liveContainers,
	}
	if data.SystemdServices != nil {
		servicesUpdated := data.SystemdServicesUpdatedAt
		if servicesUpdated <= 0 {
			servicesUpdated = nowMilli
		}
		services := buildRealtimeServices(systemID, data.SystemdServices, servicesUpdated)
		payload.Services = &services
	}
	return json.Marshal(payload)
}

func buildRealtimeContainers(systemID string, stats []*container.Stats, now int64) []realtimeContainer {
	containers := make([]realtimeContainer, 0, len(stats))
	for _, c := range stats {
		if c == nil {
			continue
		}
		netBytes := c.Bandwidth[0] + c.Bandwidth[1]
		if netBytes == 0 {
			netBytes = uint64((c.NetworkSent + c.NetworkRecv) * 1024 * 1024)
		}
		diskIO := c.DiskIO != nil
		var diskRead, diskWrite uint64
		if diskIO {
			diskRead, diskWrite = c.DiskIO[0], c.DiskIO[1]
		}
		containers = append(containers, realtimeContainer{
			ID:        c.Id,
			System:    systemID,
			Name:      c.Name,
			Image:     c.Image,
			Ports:     c.Ports,
			Stack:     c.Stack,
			Status:    c.Status,
			Health:    c.Health,
			CPU:       c.Cpu,
			Memory:    c.Mem,
			Net:       netBytes,
			DiskIO:    diskIO,
			DiskRead:  diskRead,
			DiskWrite: diskWrite,
			Updatable: c.UpdateAvailable,
			Updated:   now,
		})
	}
	return containers
}

func buildRealtimeServices(systemID string, services []*systemd.Service, updated int64) []realtimeService {
	result := make([]realtimeService, 0, len(services))
	for _, service := range services {
		if service == nil {
			continue
		}
		result = append(result, realtimeService{
			ID:      MakeStableHashId(systemID, service.Name),
			System:  systemID,
			Name:    service.Name,
			State:   service.State,
			Sub:     service.Sub,
			CPU:     service.Cpu,
			CPUP:    service.CpuPeak,
			Memory:  service.Mem,
			MemPeak: service.MemPeak,
			Updated: updated,
		})
	}
	return result
}

// notify broadcasts realtime data to all clients subscribed to a specific subscription.
// Custom topics bypass collection rules, so check current access for every
// recipient, including clients whose authentication or membership was revoked.
func (sm *SystemManager) notify(app core.App, system *System, subscription string, data []byte) error {
	shareAll, _ := utils.GetEnv("SHARE_ALL_SYSTEMS")
	members := make(map[string]struct{})
	if shareAll != "true" {
		// Refresh once per broadcast so membership changes take effect on the
		// next update without querying the database for every recipient.
		var recordData struct{ Users string }
		if err := app.DB().NewQuery("SELECT users FROM systems WHERE id={:id}").
			Bind(dbx.Params{"id": system.Id}).One(&recordData); err != nil {
			return err
		}
		var userIDs []string
		if err := json.Unmarshal([]byte(recordData.Users), &userIDs); err != nil {
			return err
		}
		for _, id := range userIDs {
			members[id] = struct{}{}
		}
	}
	message := subscriptions.Message{
		Name: subscription,
		Data: data,
	}
	for _, client := range app.SubscriptionsBroker().Clients() {
		if !client.HasSubscription(subscription) {
			continue
		}
		auth, _ := client.Get(apis.RealtimeClientAuthKey).(*core.Record)
		if auth == nil {
			continue
		}
		if _, member := members[auth.Id]; shareAll != "true" && !member {
			continue
		}
		sm.sendRealtimeMessage(client, message)
	}
	return nil
}

// sendRealtimeMessage delivers a message without blocking the caller. Send waits until
// the client reads, so a stalled connection would otherwise hold up every other client.
// Messages are dropped while the client's previous one is still waiting.
func (sm *SystemManager) sendRealtimeMessage(client subscriptions.Client, message subscriptions.Message) {
	key := realtimeSend{clientID: client.Id(), subscription: message.Name}
	if _, sending := sm.realtimeSends.LoadOrStore(key, struct{}{}); sending {
		return
	}
	go func() {
		defer sm.realtimeSends.Delete(key)
		// returns once the client reads the message or disconnects
		client.Send(message)
	}()
}
