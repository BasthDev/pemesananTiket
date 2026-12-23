---
name: app-audit-perf
description: Melakukan audit mendalam untuk verifikasi bug, edge case, performa, data caching, image loading, dan kesesuaian arsitektur pada aplikasi mobile (Expo React Native) maupun backend (Go, Bun/Hono, Supabase/PostgreSQL). Gunakan saat pengguna meminta review kode, audit performa, cek bug menyeluruh, optimasi caching, optimasi image loading, atau validasi arsitektur aplikasi.
---

# App Audit & Performance

Skill untuk memeriksa kualitas kode, bug, edge case, performa, data caching, image loading, keamanan, dan kesesuaian arsitektur secara menyeluruh dan kritis dari sudut pandang senior engineer.

## When to Use

Gunakan skill ini ketika pengguna:
- Meminta audit bug, verifikasi menyeluruh, atau review kode/arsitektur aplikasi.
- Ingin mengoptimasi performa render, ukuran bundle, atau latency API/database.
- Bertanya tentang strategi data caching (TanStack Query, offline storage, HTTP/Redis cache) atau optimasi image loading (Expo Image, FlatList/FlashList).
- Ingin memvalidasi apakah implementasi sudah sesuai dengan arsitektur aplikasi (layered architecture, separation of concerns, concurrency control).

## Audit Workflow (Steps)

Jalankan pemeriksaan secara berurutan dari isu paling kritis ke paling ringan.

### 1. Architecture & Code Quality Check
- **Layered separation:** Pisahkan UI/screen, state/hooks, service/API client, dan data layer/repository. Flag logika bisnis, SQL/query, atau pemanggilan `fetch` langsung di dalam komponen UI.
- **Maintainability:** Identifikasi fungsi raksasa yang mencampur banyak tanggung jawab, duplikasi logika, dan *tight coupling*. Sarankan modularisasi atau dependency injection bila perlu.
- **Contract & Validation:** Pastikan input eksternal (request API, form, response server) divalidasi dengan skema ketat (mis. Zod di TypeScript, struct validation di Go).

### 2. Bug, Reliability & Edge-Case Verification
- **Concurrency & Idempotency:** Cek potensi race condition, double-submit, double-charge, oversell, dan ketiadaan atomic transaction/row-lock pada operasi kritis.
- **Error Handling & Resilience:** Pastikan tidak ada silent catch atau promise yang dibiarkan menggantung. Periksa mekanisme timeout, auto-retry dengan backoff pada jaringan tidak stabil, dan state rollback pada optimistic updates.
- **Auth & Session Edge Cases:** Cek alur token expired (401 refresh lock/queue), penyimpanan token aman (`expo-secure-store`, bukan `AsyncStorage`), dan sanitasi input.

### 3. Data Caching & State Management
- **Client Caching (TanStack Query / equivalent):** Tentukan nilai `staleTime` dan `gcTime` sesuai volatilitas data. Cek konsistensi `queryKey`, deduplikasi request, dan pembatalan request usang (`AbortController`).
- **Offline & Local Storage:** Pastikan data sensitif tidak disimpan di plain storage. Untuk draft atau data offline, gunakan debounce/autosave aman dan rekonsiliasi/sync saat online.
- **Backend & DB Caching:** Identifikasi query berulang/statis yang layak di-cache serta potensi N+1 query.

### 4. Image Loading & Media Optimization
- **Caching & Rendering:** Prioritaskan `expo-image` dengan `cachePolicy="memory-disk"` dan `placeholder`/`transition` yang ringan.
- **List Virtualization:** Di dalam `FlatList`/`FlashList`, pastikan item gambar memakai `recyclingKey` unik, ukuran eksplisit, dan `contentFit` yang tepat.
- **Memory & Payload:** Hindari memuat gambar resolusi penuh ke dalam list thumbnail. Sarankan kompresi, WebP/AVIF, atau parameter resize CDN/Storage, serta hindari animasi berat di atas SVG/gradient.

### 5. Database & Backend Performance
- **Indexing & Query Plan:** Tandai kolom `WHERE`, `JOIN`, `ORDER BY` yang berpotensi full table scan. Sarankan composite index dan cursor-based pagination.
- **Connection Pooling:** Periksa penggunaan pooler (mis. PgBouncer/Supabase transaction mode) dan cegah connection leak.
- **Slow Query & Observability:** Pastikan ada logging durasi query dan endpoint untuk mendeteksi bottleneck.

## Format Output

1. **Ringkasan Kritis:** Masalah paling parah duluan (Kritis / Tinggi / Sedang / Rendah).
2. **Temuan Detail:** Lokasi/Area, Masalah & Dampak, serta Perbaikan Konkret (potongan kode/pseudocode).
3. **Saran Arsitektur / Alternatif:** Jelaskan pendekatan yang lebih tepat beserta alasannya.
