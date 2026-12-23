// tmpdb — runner SQL sekali pakai untuk stress test / debugging.
// Pemakaian:
//   go run ./cmd/tmpdb "SELECT ..."          → output JSON array
//   echo "UPDATE ..." | go run ./cmd/tmpdb - → tanpa output baris
//   go run ./cmd/tmpdb @file.sql             → baca dari file
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"strings"
	"time"

	"nyx-project/api/internal/config"
	"nyx-project/api/internal/database"
)

func main() {
	var sql string
	switch {
	case len(os.Args) > 1 && os.Args[1] == "-":
		b, _ := io.ReadAll(os.Stdin)
		sql = string(b)
	case len(os.Args) > 1 && strings.HasPrefix(os.Args[1], "@"):
		b, err := os.ReadFile(os.Args[1][1:])
		if err != nil {
			fmt.Fprintln(os.Stderr, "read file:", err)
			os.Exit(1)
		}
		sql = string(b)
	case len(os.Args) > 1:
		sql = strings.Join(os.Args[1:], " ")
	default:
		fmt.Fprintln(os.Stderr, "usage: tmpdb <sql> | tmpdb - (stdin) | tmpdb @file.sql")
		os.Exit(1)
	}
	sql = strings.TrimSpace(sql)
	if sql == "" {
		os.Exit(0)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()

	cfg := config.Load()
	db, err := database.NewPostgres(ctx, cfg.DatabaseURL)
	if err != nil {
		fmt.Fprintln(os.Stderr, "db:", err)
		os.Exit(1)
	}
	defer db.Close()

	lower := strings.ToLower(sql)
	isQuery := strings.HasPrefix(lower, "select") || strings.HasPrefix(lower, "with") ||
		strings.HasPrefix(lower, "show") || strings.HasPrefix(lower, "explain") ||
		strings.Contains(lower, "returning")

	if !isQuery {
		tag, err := db.Exec(ctx, sql)
		if err != nil {
			fmt.Fprintln(os.Stderr, "exec:", err)
			os.Exit(1)
		}
		fmt.Println(tag.String())
		return
	}

	rows, err := db.Query(ctx, sql)
	if err != nil {
		fmt.Fprintln(os.Stderr, "query:", err)
		os.Exit(1)
	}
	defer rows.Close()

	fds := rows.FieldDescriptions()
	cols := make([]string, len(fds))
	for i, fd := range fds {
		cols[i] = string(fd.Name)
	}

	var out []map[string]any
	for rows.Next() {
		vals, err := rows.Values()
		if err != nil {
			fmt.Fprintln(os.Stderr, "scan:", err)
			os.Exit(1)
		}
		m := make(map[string]any, len(cols))
		for i, c := range cols {
			m[c] = normalize(vals[i])
		}
		out = append(out, m)
	}
	if err := rows.Err(); err != nil {
		fmt.Fprintln(os.Stderr, "rows:", err)
		os.Exit(1)
	}
	enc := json.NewEncoder(os.Stdout)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(out)
}

func normalize(v any) any {
	switch t := v.(type) {
	case []byte:
		return string(t)
	case time.Time:
		return t.UTC().Format(time.RFC3339)
	default:
		return v
	}
}
