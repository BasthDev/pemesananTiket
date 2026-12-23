package service

import "sync"

// Counter cache hit/miss per endpoint — diekspos via GET /health untuk
// observability (menilai apakah in-memory cache cukup atau perlu Redis
// saat instance bertambah / traffic naik).
var (
	cacheStatsMu sync.Mutex
	cacheHits    = map[string]int64{}
	cacheMisses  = map[string]int64{}
)

func cacheHit(name string) {
	cacheStatsMu.Lock()
	cacheHits[name]++
	cacheStatsMu.Unlock()
}

func cacheMiss(name string) {
	cacheStatsMu.Lock()
	cacheMisses[name]++
	cacheStatsMu.Unlock()
}

// CacheStats mengembalikan snapshot counter untuk endpoint /health.
func CacheStats() map[string]any {
	cacheStatsMu.Lock()
	defer cacheStatsMu.Unlock()
	out := map[string]any{"hits": map[string]int64{}, "misses": map[string]int64{}}
	hits := map[string]int64{}
	for k, v := range cacheHits {
		hits[k] = v
	}
	misses := map[string]int64{}
	for k, v := range cacheMisses {
		misses[k] = v
	}
	out["hits"] = hits
	out["misses"] = misses
	return out
}
