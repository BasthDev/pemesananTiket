package database

import (
	"context"
	"fmt"
	"log"
	"os"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// slowQueryTracer mencatat query yang melebihi ambang ke log — untuk
// instrumentasi latency DB (membedakan bottleneck pooler vs query lambat
// vs lock contention). Ambang via env SLOW_QUERY_MS (default 500ms).
type slowQueryTracer struct {
	threshold time.Duration
}

type queryStartKey struct{}

type queryStart struct {
	at  time.Time
	sql string
}

func (t slowQueryTracer) TraceQueryStart(ctx context.Context, _ *pgx.Conn, data pgx.TraceQueryStartData) context.Context {
	return context.WithValue(ctx, queryStartKey{}, queryStart{at: time.Now(), sql: data.SQL})
}

func (t slowQueryTracer) TraceQueryEnd(ctx context.Context, _ *pgx.Conn, _ pgx.TraceQueryEndData) {
	st, ok := ctx.Value(queryStartKey{}).(queryStart)
	if !ok {
		return
	}
	if d := time.Since(st.at); d >= t.threshold {
		sql := st.sql
		if len(sql) > 200 {
			sql = sql[:200] + "…"
		}
		log.Printf("slow query %s: %s", d.Round(time.Millisecond), sql)
	}
}

func NewPostgres(ctx context.Context, connString string) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(connString)
	if err != nil {
		return nil, fmt.Errorf("parse db config: %w", err)
	}

	// Default 12: Supabase pooler plan ini max 15 client connections total
	// (pool_size) — pool lebih besar memicu EMAXCONNSESSION → error 500.
	// Sisa slot untuk migrasi/script admin.
	maxConns := int32(12)
	if v := os.Getenv("DB_MAX_CONNS"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			maxConns = int32(n)
		}
	}

	cfg.MaxConns = maxConns
	cfg.MinConns = 1
	cfg.MaxConnLifetime = 30 * time.Minute
	cfg.MaxConnIdleTime = 5 * time.Minute
	cfg.HealthCheckPeriod = 30 * time.Second

	slowMs := 500
	if v := os.Getenv("SLOW_QUERY_MS"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			slowMs = n
		}
	}
	cfg.ConnConfig.Tracer = slowQueryTracer{threshold: time.Duration(slowMs) * time.Millisecond}

	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, fmt.Errorf("create db pool: %w", err)
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("ping db: %w", err)
	}
	return pool, nil
}
