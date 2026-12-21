package main

import (
	"context"
	"log"
	"net/http"
	"time"

	"nyx-project/api/internal/config"
	"nyx-project/api/internal/database"
	"nyx-project/api/internal/router"
)

func main() {
	cfg := config.Load()

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	db, err := database.NewPostgres(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("DB connection failed: %v", err)
	}
	defer db.Close()

	srv := &http.Server{
		Addr:         ":" + cfg.Port,
		Handler:      router.New(cfg, db),
		ReadTimeout:  15 * time.Second,
		WriteTimeout: 30 * time.Second,
		IdleTimeout:  60 * time.Second,
	}

	log.Printf("NYX API + PostgreSQL running on :%s", cfg.Port)
	log.Fatal(srv.ListenAndServe())
}
