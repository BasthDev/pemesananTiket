package router

import (
	"encoding/json"
	"net/http"

	"github.com/jackc/pgx/v5/pgxpool"
	"nyx-project/api/internal/config"
	"nyx-project/api/internal/gateway"
	"nyx-project/api/internal/handler"
	"nyx-project/api/internal/middleware"
	"nyx-project/api/internal/repository"
	"nyx-project/api/internal/service"
)

type App struct {
	Handler        http.Handler
	BookingService *service.BookingService
}

func Build(cfg *config.Config, db *pgxpool.Pool) *App {
	mux := http.NewServeMux()

	profRepo := repository.NewProfileRepository(db)
	profSvc := service.NewProfileService(profRepo)
	storageSvc := service.NewStorageService(cfg.SupabaseURL, cfg.SupabaseServiceKey, cfg.SupabaseAvatarBucket)
	profHandler := handler.NewProfileHandler(profSvc, storageSvc)

	tripRepo := repository.NewTripRepository(db)
	contentRepo := repository.NewContentRepository(db)
	tripSvc := service.NewTripService(tripRepo, contentRepo)
	contentSvc := service.NewContentService(contentRepo)
	contentHandler := handler.NewContentHandler(contentSvc)
	tripHandler := handler.NewTripHandler(tripSvc)

	pointsRepo := repository.NewPointsRepository(db)
	pointsSvc := service.NewPointsService(pointsRepo)
	pointsHandler := handler.NewPointsHandler(pointsSvc)

	promoRepo := repository.NewPromotionRepository(db)
	promoSvc := service.NewPromotionService(db, promoRepo, pointsRepo, tripRepo)
	promoHandler := handler.NewPromotionHandler(promoSvc, cfg.AdminEmails)

	bookingRepo := repository.NewBookingRepository(db)
	adjustmentRepo := repository.NewAdjustmentRepository(db)
	bookingSvc := service.NewBookingService(db, bookingRepo, tripRepo, promoRepo, pointsRepo, adjustmentRepo)
	bookingHandler := handler.NewBookingHandler(bookingSvc)
	checkinHandler := handler.NewCheckinHandler(bookingSvc)

	// Payment gateway: PAYMENT_PROVIDER=test → TestGateway (QRIS dummy +
	// settle simulasi, KHUSUS dev). Selain itu Midtrans Snap jika
	// MIDTRANS_SERVER_KEY diisi, fallback mock (pay langsung lunas).
	var payGW gateway.Gateway
	testMode := cfg.PaymentProvider == "test"
	switch {
	case testMode:
		payGW = gateway.NewTestGateway(cfg.TestQRISMerchantID, cfg.TestQRISMerchantNm)
	case cfg.MidtransServerKey != "":
		payGW = gateway.NewMidtrans(cfg.MidtransServerKey, cfg.MidtransIsProd)
	}
	paymentRepo := repository.NewPaymentRepository(db)
	// Adjustment service butuh gateway untuk charge selisih & refund —
	// dibuat setelah payGW dipilih, sebelum paymentSvc (yang memanggilnya
	// saat settle charge adjustment).
	adjustmentSvc := service.NewAdjustmentService(db, bookingRepo, tripRepo,
		promoRepo, pointsRepo, paymentRepo, adjustmentRepo, bookingSvc, payGW, profRepo)
	adjustmentHandler := handler.NewAdjustmentHandler(adjustmentSvc)
	paymentSvc := service.NewPaymentService(db, bookingRepo, paymentRepo, profRepo, bookingSvc, adjustmentSvc, payGW)
	paymentHandler := handler.NewPaymentHandler(paymentSvc)

	// Push notification (FCM) — env FIREBASE_* kosong → semua kirim no-op.
	fcm := gateway.NewFCM(cfg.FirebaseProjectID, cfg.FirebaseClientEmail, cfg.FirebasePrivateKey)
	notifSvc := service.NewNotificationService(repository.NewDeviceTokenRepository(db), fcm)
	notifHandler := handler.NewNotificationHandler(notifSvc)
	bookingSvc.SetNotifier(notifSvc)
	paymentSvc.SetNotifier(notifSvc)
	adjustmentSvc.SetNotifier(notifSvc)
	adminHandler := handler.NewAdminHandler(bookingSvc, promoRepo)

	authMW := middleware.SupabaseJWT(cfg.SupabaseJWTSecret, cfg.SupabaseURL)

	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if err := db.Ping(r.Context()); err != nil {
			w.WriteHeader(http.StatusServiceUnavailable)
			_, _ = w.Write([]byte(`{"status":"db_down"}`))
			return
		}
		_, _ = w.Write([]byte(`{"status":"ok","db":"connected"}`))
	})

	mux.Handle("GET /api/v1/profile", authMW(http.HandlerFunc(profHandler.GetMyProfile)))
	mux.Handle("PUT /api/v1/profile", authMW(http.HandlerFunc(profHandler.UpdateMyProfile)))
	mux.Handle("POST /api/v1/profile/avatar", authMW(http.HandlerFunc(profHandler.UploadAvatar)))

	mux.Handle("GET /api/v1/trips/routes", authMW(http.HandlerFunc(tripHandler.ListRoutes)))
	mux.Handle("GET /api/v1/trips/classes", authMW(http.HandlerFunc(tripHandler.Classes)))

	mux.Handle("GET /api/v1/promotions", authMW(http.HandlerFunc(promoHandler.ListPromotions)))
	mux.Handle("POST /api/v1/promotions/{id}/redeem", authMW(http.HandlerFunc(promoHandler.Redeem)))
	mux.Handle("GET /api/v1/redemptions/me", authMW(http.HandlerFunc(promoHandler.ListMyRedemptions)))

	// Admin coupon engine — butuh Bearer token user yang emailnya ada di
	// ADMIN_EMAILS. Untuk integrasi web admin eksternal.
	adminOnly := middleware.AdminOnly(cfg.AdminEmails)
	mux.Handle("GET /api/v1/admin/promotions", authMW(adminOnly(http.HandlerFunc(promoHandler.AdminList))))
	mux.Handle("POST /api/v1/admin/promotions", authMW(adminOnly(http.HandlerFunc(promoHandler.AdminCreate))))
	mux.Handle("PUT /api/v1/admin/promotions/{id}", authMW(adminOnly(http.HandlerFunc(promoHandler.AdminUpdate))))
	mux.Handle("DELETE /api/v1/admin/promotions/{id}", authMW(adminOnly(http.HandlerFunc(promoHandler.AdminDelete))))

	// Admin inventory — rute, jadwal kapal (carrier), harga & kapasitas kelas.
	mux.Handle("GET /api/v1/admin/routes", authMW(adminOnly(http.HandlerFunc(tripHandler.AdminListRoutes))))
	mux.Handle("POST /api/v1/admin/routes", authMW(adminOnly(http.HandlerFunc(tripHandler.AdminCreateRoute))))
	mux.Handle("PUT /api/v1/admin/routes/{id}", authMW(adminOnly(http.HandlerFunc(tripHandler.AdminUpdateRoute))))
	mux.Handle("DELETE /api/v1/admin/routes/{id}", authMW(adminOnly(http.HandlerFunc(tripHandler.AdminDeleteRoute))))
	mux.Handle("GET /api/v1/admin/sailings", authMW(adminOnly(http.HandlerFunc(tripHandler.AdminListSailings))))
	mux.Handle("POST /api/v1/admin/sailings", authMW(adminOnly(http.HandlerFunc(tripHandler.AdminCreateSailing))))
	mux.Handle("PUT /api/v1/admin/sailings/{id}", authMW(adminOnly(http.HandlerFunc(tripHandler.AdminUpdateSailing))))
	mux.Handle("DELETE /api/v1/admin/sailings/{id}", authMW(adminOnly(http.HandlerFunc(tripHandler.AdminDeleteSailing))))
	// Antrian refund gagal (refund_required) — admin proses manual.
	mux.Handle("GET /api/v1/admin/payments/refund-queue", authMW(adminOnly(http.HandlerFunc(paymentHandler.AdminRefundQueue))))
	mux.Handle("POST /api/v1/admin/payments/{orderID}/retry-refund", authMW(adminOnly(http.HandlerFunc(paymentHandler.AdminRetryRefund))))

	// Check-in tiket di pelabuhan — dua jalur auth:
	//  1. X-Admin-Key (shared secret) untuk sistem/petugas eksternal
	//  2. JWT Supabase + email di ADMIN_EMAILS (fallback)
	scanRaw := http.Handler(http.HandlerFunc(checkinHandler.Scan))
	scanHandler := authMW(adminOnly(http.HandlerFunc(checkinHandler.Scan)))
	if len(cfg.AdminAPIKeys) > 0 {
		scanHandler = middleware.AdminAPIKeyOr(cfg.AdminAPIKeys, scanRaw, scanHandler)
	}
	mux.Handle("POST /api/v1/checkin/scan", scanHandler)

	mux.Handle("GET /api/v1/points/me", authMW(http.HandlerFunc(pointsHandler.GetMyPoints)))

	mux.Handle("POST /api/v1/bookings/hold", authMW(http.HandlerFunc(bookingHandler.Hold)))
	mux.Handle("GET /api/v1/bookings/me", authMW(http.HandlerFunc(bookingHandler.ListMine)))
	mux.Handle("GET /api/v1/bookings/{id}", authMW(http.HandlerFunc(bookingHandler.GetOne)))
	mux.Handle("POST /api/v1/bookings/{id}/pay", authMW(http.HandlerFunc(paymentHandler.Pay)))
	mux.Handle("POST /api/v1/bookings/{id}/check-payment", authMW(http.HandlerFunc(paymentHandler.CheckPayment)))
	// Webhook gateway — tanpa auth, keamanan via signature verification.
	mux.HandleFunc("POST /api/v1/payments/midtrans/notify", paymentHandler.Notify)
	// Endpoint simulasi settle — HANYA ada saat PAYMENT_PROVIDER=test (dev).
	if testMode {
		mux.Handle("POST /api/v1/payments/test/settle", authMW(http.HandlerFunc(paymentHandler.TestSettle)))
	}
	mux.Handle("POST /api/v1/bookings/{id}/cancel", authMW(http.HandlerFunc(bookingHandler.Cancel)))

	// Perubahan tiket paid: refund, reschedule, ganti kelas (H-6 cutoff).
	mux.Handle("POST /api/v1/bookings/{id}/refund", authMW(http.HandlerFunc(adjustmentHandler.Refund)))
	mux.Handle("POST /api/v1/bookings/{id}/reschedule", authMW(http.HandlerFunc(adjustmentHandler.Reschedule)))
	mux.Handle("POST /api/v1/bookings/{id}/upgrade", authMW(http.HandlerFunc(adjustmentHandler.Upgrade)))
	mux.Handle("POST /api/v1/bookings/{id}/quote", authMW(http.HandlerFunc(adjustmentHandler.Quote)))
	mux.Handle("GET /api/v1/bookings/{id}/adjustments", authMW(http.HandlerFunc(adjustmentHandler.ListAdjustments)))
	mux.Handle("POST /api/v1/adjustments/{aid}/pay", authMW(http.HandlerFunc(adjustmentHandler.Pay)))
	mux.Handle("POST /api/v1/adjustments/{aid}/cancel", authMW(http.HandlerFunc(adjustmentHandler.Cancel)))

	// Registrasi device token untuk push notification.
	mux.Handle("POST /api/v1/notifications/devices", authMW(http.HandlerFunc(notifHandler.RegisterDevice)))
	mux.Handle("DELETE /api/v1/notifications/devices", authMW(http.HandlerFunc(notifHandler.UnregisterDevice)))

	// Konten publik: banners, pelabuhan, armada.
	mux.Handle("GET /api/v1/banners", authMW(http.HandlerFunc(contentHandler.ListBanners)))
	mux.Handle("GET /api/v1/ports", authMW(http.HandlerFunc(contentHandler.ListPorts)))
	mux.Handle("GET /api/v1/vessels", authMW(http.HandlerFunc(contentHandler.ListVessels)))

	// Admin content CRUD.
	mux.Handle("GET /api/v1/admin/banners", authMW(adminOnly(http.HandlerFunc(contentHandler.AdminListBanners))))
	mux.Handle("POST /api/v1/admin/banners", authMW(adminOnly(http.HandlerFunc(contentHandler.AdminSaveBanner))))
	mux.Handle("DELETE /api/v1/admin/banners/{id}", authMW(adminOnly(http.HandlerFunc(contentHandler.AdminDeleteBanner))))
	mux.Handle("GET /api/v1/admin/ports", authMW(adminOnly(http.HandlerFunc(contentHandler.AdminListPorts))))
	mux.Handle("POST /api/v1/admin/ports", authMW(adminOnly(http.HandlerFunc(contentHandler.AdminSavePort))))
	mux.Handle("DELETE /api/v1/admin/ports/{id}", authMW(adminOnly(http.HandlerFunc(contentHandler.AdminDeletePort))))
	mux.Handle("GET /api/v1/admin/vessels", authMW(adminOnly(http.HandlerFunc(contentHandler.AdminListVessels))))
	mux.Handle("POST /api/v1/admin/vessels", authMW(adminOnly(http.HandlerFunc(contentHandler.AdminSaveVessel))))
	mux.Handle("DELETE /api/v1/admin/vessels/{id}", authMW(adminOnly(http.HandlerFunc(contentHandler.AdminDeleteVessel))))

	// Housekeeping sweep — expire hold & redemption kedaluwarsa.
	mux.Handle("POST /api/v1/admin/sweep", authMW(adminOnly(http.HandlerFunc(adminHandler.Sweep))))

	// Metrik internal (cache hit/miss) — khusus admin, tidak publik.
	mux.Handle("GET /api/v1/admin/stats", authMW(adminOnly(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(service.CacheStats())
	}))))

	return &App{
		Handler:        middleware.CORS(mux),
		BookingService: bookingSvc,
	}
}

func New(cfg *config.Config, db *pgxpool.Pool) http.Handler {
	return Build(cfg, db).Handler
}
