//go:build testing

package tests

import (
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/stretchr/testify/require"

	_ "github.com/ifrahimm/safa/internal/migrations"
)

func TestDiagramsCollectionMigration(t *testing.T) {
	hub, err := NewTestHub(t.TempDir())
	require.NoError(t, err)
	defer hub.Cleanup()

	require.NoError(t, hub.RunAllMigrations())

	col, err := hub.FindCollectionByNameOrId("diagrams")
	require.NoError(t, err)

	for _, name := range []string{"user", "name", "description", "document", "created", "updated"} {
		require.NotNil(t, col.Fields.GetByName(name), "expected field %q to exist", name)
	}

	readRule := `@request.auth.id != ""`
	adminOrOwnerRule := `@request.auth.id != "" && (user = @request.auth.id || @request.auth.role = "admin")`
	rules := map[string]struct {
		got  *string
		want string
	}{
		"list":   {col.ListRule, readRule},
		"view":   {col.ViewRule, readRule},
		"create": {col.CreateRule, `@request.auth.id != "" && user = @request.auth.id`},
		"update": {col.UpdateRule, `@request.auth.id != "" && (user = @request.auth.id || @request.auth.role = "admin") && @request.body.user:changed = false`},
		"delete": {col.DeleteRule, adminOrOwnerRule},
	}
	for name, tc := range rules {
		require.NotNil(t, tc.got, "%s rule should not be nil", name)
		require.Equal(t, tc.want, *tc.got, "%s rule mismatch", name)
	}

	document, ok := col.Fields.GetByName("document").(*core.JSONField)
	require.True(t, ok, "document field should be a JSONField")
	require.True(t, document.Required, "document field should be required")
	require.EqualValues(t, 2_000_000, document.MaxSize, "document max size mismatch")
}
