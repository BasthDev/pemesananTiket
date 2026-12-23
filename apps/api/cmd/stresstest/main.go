package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"math/rand"
	"os"
	"sort"
	"sync"
	"sync/atomic"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"nyx-project/api/internal/config"
	"nyx-project/api/internal/database"
	"nyx-project/api/internal/domain"
	"nyx-project/api/internal/repository"
	"nyx-project/api/internal/service"
)

type latencyStats struct {
	mu      sync.Mutex
	samples []time.Duration
}

func (l *latencyStats) record(d time.Duration) {
	l.mu.Lock()
	l.samples = append(l.samples, d)
	l.mu.Unlock()
}

func (l *latencyStats) summary() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	if len(l.samples) == 0 {
		return "no samples"
	}
	cp := append([]time.Duration(nil), l.samples...)
	sort.Slice(cp, func(i, j int) bool { return cp[i] < cp[j] })
	p := func(pct float64) time.Duration {
		idx := int(float64(len(cp)-1) * pct)
		return cp[idx]
	}
	return fmt.Sprintf("n=%d p50=%s p95=%s p99=%s max=%s", len(cp), p(0.50), p(0.95), p(0.99), cp[len(cp)-1])
}

func readRemaining(ctx context.Context, db *pgxpool.Pool, sailingID, class string) (rem, total int, err error) {
	err = db.QueryRow(ctx, `
		SELECT COALESCE((capacity->>$2)::int, -1), COALESCE((capacity_total->>$2)::int, -1)
		FROM public.sailings
		WHERE id = $1
	`, sailingID, class).Scan(&rem, &total)
	return
}

func readActiveQty(ctx context.Context, db *pgxpool.Pool, sailingID, class string) (int, error) {
	var qty int
	err := db.QueryRow(ctx, `
		SELECT COALESCE(SUM(qty), 0)
		FROM public.bookings
		WHERE class = $2
		  AND status IN ('held', 'paid')
		  AND (sailing_id = $1 OR return_sailing_id = $1)
	`, sailingID, class).Scan(&qty)
	return qty, err
}

func assertInvariant(ctx context.Context, db *pgxpool.Pool, label, sailingID, class string) error {
	rem, total, err := readRemaining(ctx, db, sailingID, class)
	if err != nil {
		return fmt.Errorf("[%s] read remaining: %w", label, err)
	}
	active, err := readActiveQty(ctx, db, sailingID, class)
	if err != nil {
		return fmt.Errorf("[%s] read active: %w", label, err)
	}
	if rem < 0 {
		return fmt.Errorf("[%s] NEGATIVE remaining=%d (total=%d active=%d)", label, rem, total, active)
	}
	if rem > total {
		return fmt.Errorf("[%s] OVER-RESTORED remaining=%d > total=%d (active=%d)", label, rem, total, active)
	}
	if rem+active != total {
		return fmt.Errorf("[%s] INVARIANT BROKEN: remaining(%d) + active(%d) != total(%d)", label, rem, active, total)
	}
	log.Printf("[PASS] %s invariant OK: remaining=%d active=%d total=%d", label, rem, active, total)
	return nil
}

func main() {
	cfg := config.Load()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()

	// Keep pool conservative so Supabase session pooler (limit 15) isn't exhausted
	// even when the API server is running simultaneously.
	if os.Getenv("DB_MAX_CONNS") == "" {
		_ = os.Setenv("DB_MAX_CONNS", "4")
	}

	db, err := database.NewPostgres(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("DB connection failed: %v", err)
	}
	defer db.Close()

	// Verify migration 009 is applied
	var hasCol bool
	if err := db.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_schema = 'public'
			  AND table_name = 'sailings'
			  AND column_name = 'capacity_total'
		)
	`).Scan(&hasCol); err != nil {
		log.Fatalf("check schema: %v", err)
	}
	if !hasCol {
		log.Fatalf("migration 009_sailing_capacity_total.sql is NOT applied yet. Run it in Supabase SQL Editor first.")
	}

	// Pick an existing user_id for FK constraint on public.bookings
	var testUserID string
	if err := db.QueryRow(ctx, `SELECT id::text FROM auth.users ORDER BY created_at LIMIT 1`).Scan(&testUserID); err != nil {
		log.Fatalf("no auth.users row found for stress test FK: %v", err)
	}

	runID := fmt.Sprintf("stress-%d", time.Now().UnixNano())
	routeA := runID + "-a"
	routeB := runID + "-b"

	// Cleanup isolated test records on exit
	cleanup := func() {
		cCtx, cCancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cCancel()
		_, _ = db.Exec(cCtx, `DELETE FROM public.bookings WHERE route_id IN ($1, $2)`, routeA, routeB)
		_, _ = db.Exec(cCtx, `DELETE FROM public.sailings WHERE route_id IN ($1, $2)`, routeA, routeB)
		_, _ = db.Exec(cCtx, `DELETE FROM public.ferry_routes WHERE id IN ($1, $2)`, routeA, routeB)
		log.Printf("[cleanup] removed test records for %s", runID)
	}
	defer cleanup()

	// Seed isolated test routes & sailings
	if _, err := db.Exec(ctx, `
		INSERT INTO public.ferry_routes (id, from_name, to_name, active, sort_order)
		VALUES ($1, 'StressA', 'StressB', FALSE, 999), ($2, 'StressB', 'StressA', FALSE, 1000)
	`, routeA, routeB); err != nil {
		log.Fatalf("seed routes: %v", err)
	}

	var sailA, sailB string
	if err := db.QueryRow(ctx, `
		INSERT INTO public.sailings
			(route_id, depart_time, arrive_time, duration_label, carrier, price, class_prices, capacity, capacity_total, active)
		VALUES
			($1, '09:00', '10:00', '1 jam', 'StressShip A', 100000, '{"Ekonomi":100000,"Kabin":150000,"Suite":200000}'::jsonb,
			 '{"Ekonomi":25,"Kabin":20,"Suite":10}'::jsonb,
			 '{"Ekonomi":25,"Kabin":20,"Suite":10}'::jsonb,
			 TRUE)
		RETURNING id::text
	`, routeA).Scan(&sailA); err != nil {
		log.Fatalf("seed sailA: %v", err)
	}

	if err := db.QueryRow(ctx, `
		INSERT INTO public.sailings
			(route_id, depart_time, arrive_time, duration_label, carrier, price, class_prices, capacity, capacity_total, active)
		VALUES
			($1, '12:00', '13:00', '1 jam', 'StressShip B', 100000, '{"Ekonomi":100000,"Kabin":150000,"Suite":200000}'::jsonb,
			 '{"Ekonomi":30,"Kabin":20,"Suite":10}'::jsonb,
			 '{"Ekonomi":30,"Kabin":20,"Suite":10}'::jsonb,
			 TRUE)
		RETURNING id::text
	`, routeB).Scan(&sailB); err != nil {
		log.Fatalf("seed sailB: %v", err)
	}

	bookingRepo := repository.NewBookingRepository(db)
	tripRepo := repository.NewTripRepository(db)
	promoRepo := repository.NewPromotionRepository(db)
	pointsRepo := repository.NewPointsRepository(db)
	adjustmentRepo := repository.NewAdjustmentRepository(db)
	profileRepo := repository.NewProfileRepository(db)
	bookingSvc := service.NewBookingService(db, bookingRepo, tripRepo, promoRepo, pointsRepo, adjustmentRepo, profileRepo)

	futureDate := time.Now().AddDate(0, 0, 7).Format("2006-01-02")
	retDate := time.Now().AddDate(0, 0, 9).Format("2006-01-02")

	failed := false
	fail := func(msg string, args ...any) {
		failed = true
		log.Printf("[FAIL] "+msg, args...)
	}

	// --- Scenario 1: Oversell Race Test (200 concurrent goroutines for 25 seats) ---
	{
		const totalReq = 200
		const expectedSuccess = 25
		var okCnt, soldOutCnt, otherErrCnt atomic.Int64
		var stats latencyStats
		var wg sync.WaitGroup
		start := make(chan struct{})

		t0 := time.Now()
		for i := 0; i < totalReq; i++ {
			wg.Add(1)
			go func(idx int) {
				defer wg.Done()
				<-start
				st := time.Now()
				_, err := bookingSvc.HoldBooking(ctx, testUserID, domain.HoldBookingInput{
					SailingID:     sailA,
					DepartureDate: futureDate,
					TripType:      "oneway",
					Class:         "Ekonomi",
					Passengers:    []domain.Passenger{{Title: "Tuan", Name: fmt.Sprintf("Stress-%d", idx), Nationality: "Indonesia"}},
				})
				stats.record(time.Since(st))
				if err == nil {
					okCnt.Add(1)
				} else if errors.Is(err, service.ErrSoldOut) {
					soldOutCnt.Add(1)
				} else {
					otherErrCnt.Add(1)
					log.Printf("scenario1 unexpected err: %v", err)
				}
			}(i)
		}
		close(start)
		wg.Wait()
		elapsed := time.Since(t0)

		log.Printf("[S1 Oversell] elapsed=%s ok=%d soldOut=%d otherErr=%d | %s", elapsed, okCnt.Load(), soldOutCnt.Load(), otherErrCnt.Load(), stats.summary())
		if okCnt.Load() != expectedSuccess || soldOutCnt.Load() != totalReq-expectedSuccess || otherErrCnt.Load() != 0 {
			fail("S1 expected ok=%d soldOut=%d otherErr=0", expectedSuccess, totalReq-expectedSuccess)
		}
		if err := assertInvariant(ctx, db, "S1", sailA, "Ekonomi"); err != nil {
			fail("%v", err)
		}
	}

	// --- Scenario 2: Concurrent Double-Cancel (20 goroutines cancelling the same booking) ---
	{
		var bookingID string
		if err := db.QueryRow(ctx, `
			SELECT id::text FROM public.bookings WHERE sailing_id = $1 AND status = 'held' LIMIT 1
		`, sailA).Scan(&bookingID); err != nil {
			fail("S2 pick booking: %v", err)
		} else {
			const workers = 20
			var okCnt, invalidCnt, otherCnt atomic.Int64
			var wg sync.WaitGroup
			start := make(chan struct{})
			for i := 0; i < workers; i++ {
				wg.Add(1)
				go func() {
					defer wg.Done()
					<-start
					_, err := bookingSvc.CancelBooking(ctx, testUserID, bookingID)
					if err == nil {
						okCnt.Add(1)
					} else if errors.Is(err, service.ErrInvalidState) {
						invalidCnt.Add(1)
					} else {
						otherCnt.Add(1)
						log.Printf("scenario2 unexpected err: %v", err)
					}
				}()
			}
			close(start)
			wg.Wait()

			log.Printf("[S2 DoubleCancel] ok=%d invalid=%d other=%d", okCnt.Load(), invalidCnt.Load(), otherCnt.Load())
			if okCnt.Load() != 1 || invalidCnt.Load() != workers-1 || otherCnt.Load() != 0 {
				fail("S2 expected ok=1 invalid=%d other=0", workers-1)
			}
			if err := assertInvariant(ctx, db, "S2", sailA, "Ekonomi"); err != nil {
				fail("%v", err)
			}
		}
	}

	// --- Scenario 3: Roundtrip Opposite-Leg Deadlock Test (100 concurrent goroutines) ---
	{
		const workers = 100
		var okCnt, soldOutCnt, otherCnt atomic.Int64
		var stats latencyStats
		var wg sync.WaitGroup
		start := make(chan struct{})

		for i := 0; i < workers; i++ {
			wg.Add(1)
			go func(idx int) {
				defer wg.Done()
				<-start
				from, to := sailA, sailB
				if idx%2 == 1 {
					from, to = sailB, sailA
				}
				toPtr := to
				retPtr := retDate
				st := time.Now()
				_, err := bookingSvc.HoldBooking(ctx, testUserID, domain.HoldBookingInput{
					SailingID:           from,
					DepartureDate:       futureDate,
					TripType:            "roundtrip",
					Class:               "Kabin",
					ReturnSailingID:     &toPtr,
					ReturnDepartureDate: &retPtr,
					Passengers:          []domain.Passenger{{Title: "Nyonya", Name: fmt.Sprintf("RT-%d", idx), Nationality: "Indonesia"}},
				})
				stats.record(time.Since(st))
				if err == nil {
					okCnt.Add(1)
				} else if errors.Is(err, service.ErrSoldOut) {
					soldOutCnt.Add(1)
				} else {
					otherCnt.Add(1)
					log.Printf("scenario3 unexpected err: %v", err)
				}
			}(i)
		}
		close(start)
		wg.Wait()

		log.Printf("[S3 RoundtripDeadlock] ok=%d soldOut=%d otherErr=%d | %s", okCnt.Load(), soldOutCnt.Load(), otherCnt.Load(), stats.summary())
		if okCnt.Load() != 20 || otherCnt.Load() != 0 {
			fail("S3 expected ok=20 otherErr=0 (got ok=%d other=%d)", okCnt.Load(), otherCnt.Load())
		}
		if err := assertInvariant(ctx, db, "S3-sailA", sailA, "Kabin"); err != nil {
			fail("%v", err)
		}
		if err := assertInvariant(ctx, db, "S3-sailB", sailB, "Kabin"); err != nil {
			fail("%v", err)
		}
	}

	// --- Scenario 4: Auto-Expiry Sweeper 10-Min (5 concurrent sweepers) ---
	{
		if _, err := db.Exec(ctx, `
			UPDATE public.bookings
			SET payment_expires_at = NOW() - INTERVAL '1 minute'
			WHERE route_id IN ($1, $2) AND status = 'held'
		`, routeA, routeB); err != nil {
			fail("S4 backdate expiry: %v", err)
		} else {
			const sweepers = 5
			var totalExpired atomic.Int64
			var otherCnt atomic.Int64
			var wg sync.WaitGroup
			start := make(chan struct{})
			for i := 0; i < sweepers; i++ {
				wg.Add(1)
				go func() {
					defer wg.Done()
					<-start
					n, err := bookingSvc.SweepExpiredHolds(ctx)
					if err != nil {
						otherCnt.Add(1)
						log.Printf("scenario4 sweeper err: %v", err)
						return
					}
					totalExpired.Add(int64(n))
				}()
			}
			close(start)
			wg.Wait()

			log.Printf("[S4 ExpirySweeper] totalExpired=%d otherErr=%d", totalExpired.Load(), otherCnt.Load())
			if otherCnt.Load() != 0 {
				fail("S4 expected 0 sweeper errors")
			}
			for _, tc := range []struct{ label, sid, class string }{
				{"S4-sailA-Ekonomi", sailA, "Ekonomi"},
				{"S4-sailA-Kabin", sailA, "Kabin"},
				{"S4-sailB-Kabin", sailB, "Kabin"},
			} {
				if err := assertInvariant(ctx, db, tc.label, tc.sid, tc.class); err != nil {
					fail("%v", err)
				}
				rem, total, _ := readRemaining(ctx, db, tc.sid, tc.class)
				if rem != total {
					fail("%s expected full restore rem=%d total=%d", tc.label, rem, total)
				}
			}
		}
	}

	// --- Scenario 5: Slow Network / Context Timeout Resilience ---
	{
		const workers = 40
		var okCnt, timeoutCnt, soldOutCnt, otherCnt atomic.Int64
		var wg sync.WaitGroup
		rng := rand.New(rand.NewSource(time.Now().UnixNano()))
		delays := make([]time.Duration, workers)
		for i := range delays {
			delays[i] = time.Duration(rng.Intn(40)) * time.Millisecond
		}

		for i := 0; i < workers; i++ {
			wg.Add(1)
			go func(idx int, delay time.Duration) {
				defer wg.Done()
				time.Sleep(delay)
				reqCtx, reqCancel := context.WithTimeout(ctx, 250*time.Millisecond)
				defer reqCancel()
				_, err := bookingSvc.HoldBooking(reqCtx, testUserID, domain.HoldBookingInput{
					SailingID:     sailA,
					DepartureDate: futureDate,
					TripType:      "oneway",
					Class:         "Suite",
					Passengers:    []domain.Passenger{{Title: "Tuan", Name: fmt.Sprintf("Slow-%d", idx), Nationality: "Indonesia"}},
				})
				switch {
				case err == nil:
					okCnt.Add(1)
				case errors.Is(err, service.ErrSoldOut):
					soldOutCnt.Add(1)
				case errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled):
					timeoutCnt.Add(1)
				default:
					otherCnt.Add(1)
					log.Printf("scenario5 err: %v", err)
				}
			}(i, delays[i])
		}
		wg.Wait()

		log.Printf("[S5 SlowTimeout] ok=%d soldOut=%d timeouts=%d otherErr=%d", okCnt.Load(), soldOutCnt.Load(), timeoutCnt.Load(), otherCnt.Load())
		if err := assertInvariant(ctx, db, "S5-Suite", sailA, "Suite"); err != nil {
			fail("%v", err)
		}
	}

	if failed {
		log.Println("STRESS TEST RESULT: FAILED")
		os.Exit(1)
	}
	log.Println("STRESS TEST RESULT: ALL SCENARIOS PASSED")
}
