//go:build testing

package hub

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestIsAppRoute(t *testing.T) {
	tests := []struct {
		path     string
		basePath string
		want     bool
	}{
		// known routes
		{"/", "/", true},
		{"/containers", "/", true},
		{"/containers/", "/", true},
		{"/Containers", "/", true},
		{"/smart", "/", true},
		{"/monitors", "/", true},
		{"/proxmox", "/", true},
		{"/proxmox/", "/", true},
		{"/forgot-password", "/", true},
		{"/request-otp", "/", true},
		{"/system/abc123", "/", true},
		{"/system/abc123/", "/", true},
		{"/settings", "/", true},
		{"/settings/general", "/", true},
		{"/map", "/", true},
		{"/map/", "/", true},
		{"/Map", "/", true},
		{"/diagrams", "/", true},
		{"/diagrams/", "/", true},
		{"/diagrams/abc123", "/", true},
		{"/diagrams/abc123/", "/", true},

		// unknown paths
		{"/.env", "/", false},
		{"/phpinfo.php", "/", false},
		{"/wp-admin/", "/", false},
		{"/.git/config", "/", false},
		{"/system", "/", false},
		{"/system/", "/", false},
		{"/system/abc/def", "/", false},
		{"/settings/general/extra", "/", false},
		{"/diagrams/abc/def", "/", false},
		{"/diagramsx", "/", false},
		{"/mapx", "/", false},
		{"/containersx", "/", false},

		// base path, prefix not stripped by proxy
		{"/safa", "/safa/", true},
		{"/safa/", "/safa/", true},
		{"/safa/containers", "/safa/", true},
		{"/safa/proxmox", "/safa/", true},
		{"/safa/map", "/safa/", true},
		{"/safa/diagrams/abc123", "/safa/", true},
		{"/safa/system/abc123", "/safa/", true},
		{"/safa/.env", "/safa/", false},
		{"/safax", "/safa/", false},

		// base path, prefix stripped by proxy
		{"/", "/safa/", true},
		{"/containers", "/safa/", true},
		{"/.env", "/safa/", false},
	}

	for _, tt := range tests {
		assert.Equal(t, tt.want, isAppRoute(tt.path, tt.basePath), "path=%q basePath=%q", tt.path, tt.basePath)
	}
}

func TestGetPublicAppInfoAutoLogin(t *testing.T) {
	tests := []struct {
		name          string
		autoLogin     string
		trustedHeader string
		want          bool
	}{
		{"neither configured", "", "", false},
		{"auto login", "user@example.com", "", true},
		{"trusted header", "", "X-Email", true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			// prefixed vars take precedence, so an empty value overrides any ambient env
			t.Setenv("SAFA_HUB_AUTO_LOGIN", tt.autoLogin)
			t.Setenv("SAFA_HUB_TRUSTED_AUTH_HEADER", tt.trustedHeader)
			info := getPublicAppInfo(&Hub{appURL: "http://localhost:8090"})
			assert.Equal(t, tt.want, info.AUTO_LOGIN)
		})
	}
}
