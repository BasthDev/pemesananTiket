package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"nyx-project/api/internal/config"
	"nyx-project/api/internal/database"
	"nyx-project/api/internal/router"
	"nyx-project/api/internal/service"
)

const bookingSweepInterval = 30 * time.Second

func startBookingExpirySweeper(ctx context.Context, bookingSvc *service.BookingService, interval time.Duration) {
	go func() {
		ticker := time.NewTicker(interval)
		defer ticker.Stop()

		sweep := func() {
			sCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
			defer cancel()
			n, err := bookingSvc.SweepExpiredHolds(sCtx)
			if err != nil {
				log.Printf("[sweeper] expire holds error: %v", err)
				return
			}
			if n > 0 {
				log.Printf("[sweeper] auto-expired %d booking(s) and restored seats", n)
			}
		}

		// Run once immediately on boot to clean up stale holds from downtime.
		sweep()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				sweep()
			}
		}
	}()
}

func main() {
	cfg := config.Load()

	initCtx, cancelInit := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancelInit()

	db, err := database.NewPostgres(initCtx, cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("DB connection failed: %v", err)
	}
	defer db.Close()

	app := router.Build(cfg, db)

	workerCtx, stopWorkers := context.WithCancel(context.Background())
	defer stopWorkers()
	startBookingExpirySweeper(workerCtx, app.BookingService, bookingSweepInterval)

	srv := &http.Server{
		Addr:         ":" + cfg.Port,
		Handler:      app.Handler,
		ReadTimeout:  15 * time.Second,
		WriteTimeout: 30 * time.Second,
		IdleTimeout:  60 * time.Second,
	}

	go func() {
		sigCh := make(chan os.Signal, 1)
		signal.Notify(sigCh, os.Interrupt, syscall.SIGTERM)
		<-sigCh
		log.Println("Shutting down NYX API...")
		stopWorkers()
		shutCtx, shutCancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer shutCancel()
		_ = srv.Shutdown(shutCtx)
	}()

	log.Printf("NYX API + PostgreSQL running on :%s (expiry sweeper every %s)", cfg.Port, bookingSweepInterval)
	if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatalf("server error: %v", err)
	}
}
