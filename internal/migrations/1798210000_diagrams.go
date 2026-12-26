package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(func(app core.App) error {
		users, err := app.FindCollectionByNameOrId("users")
		if err != nil {
			return err
		}

		readRule := `@request.auth.id != ""`
		createRule := `@request.auth.id != "" && user = @request.auth.id`
		updateRule := `@request.auth.id != "" && (user = @request.auth.id || @request.auth.role = "admin") && @request.body.user:changed = false`
		deleteRule := `@request.auth.id != "" && (user = @request.auth.id || @request.auth.role = "admin")`

		collection := core.NewBaseCollection("diagrams")
		collection.Fields.Add(
			&core.RelationField{
				Name:          "user",
				CollectionId:  users.Id,
				Required:      true,
				MaxSelect:     1,
				CascadeDelete: true,
			},
			&core.TextField{Name: "name", Required: true},
			&core.TextField{Name: "description"},
			&core.JSONField{Name: "document", MaxSize: 2_000_000, Required: true},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)
		collection.ListRule = &readRule
		collection.ViewRule = &readRule
		collection.CreateRule = &createRule
		collection.UpdateRule = &updateRule
		collection.DeleteRule = &deleteRule

		return app.Save(collection)
	}, func(app core.App) error {
		collection, err := app.FindCollectionByNameOrId("diagrams")
		if err != nil {
			return nil
		}
		return app.Delete(collection)
	})
}
