# NYX — Aplikasi Pemesanan Tiket Ferry
## Dokumen Fitur & Cakupan Penawaran

Aplikasi mobile (Android/iOS) + backend API produksi untuk pemesanan tiket ferry, lengkap dengan mesin promo/kupon, program loyalitas poin, dan pengelolaan perubahan tiket. Sistem sudah **live di production**, terintegrasi payment gateway Midtrans, dan tahan beban tinggi.

---

## 1. Manajemen Akun & Profil Member

- Pendaftaran & login via email + kode OTP (Supabase Auth)
- Ganti password, logout, session aman (JWT)
- Profil lengkap: nama, username, bio, tanggal lahir/usia, jenis kelamin
- Upload foto profil (maks 5 MB, validasi tipe file di server, storage cloud)
- Profil dibuat otomatis saat pertama kali login

**Nilai:** onboarding mulus, member memiliki identitas tersimpan untuk booking & loyalty.

---

## 2. Katalog Perjalanan & Pencarian Jadwal

- Rute ferry antar pelabuhan (contoh: Banda Aceh ⇄ Sabang)
- Jadwal kapal detail: nama kapal/operator, jam berangkat & tiba, estimasi durasi
- Jadwal per hari operasional (kapal tidak tiap hari tetap akurat)
- **Harga per kelas** (Ekonomi / Kabin / Suite) dalam satu jadwal
- **Sisa kursi real-time** per kelas — customer hanya bisa booking kursi yang benar-benar ada
- Tampilan rute & jadwal yang cepat (API teroptimasi, ter-load < 1 detik)

**Nilai:** customer mendapat informasi transparan sebelum membayar; tidak ada kejutan "kursi habis" saat checkout.

---

## 3. Mesin Booking (Hold → Bayar → E-Tiket)

- **Hold kursi atomik** — dua orang tidak bisa memesan kursi terakhir bersamaan (anti-oversell, teruji dengan request konkuren)
- Hold berlaku 30 menit; kursi otomatis dilepas bila tidak dibayar
- Penumpang: judul, nama, kewarganegaraan; pemisahan Dewasa & Anak
- Tipe perjalanan **sekali jalan & pulang-pergi** (jadwal pergi + pulang dalam satu order)
- Pilih kelas per penumpang
- Status tiket real-time: Menunggu Bayar / Lunas / Kedaluwarsa / Dibatalkan / Dana Dikembalikan
- E-tiket digital + riwayat seluruh perjalanan

**Nilai:** mengurangi kursi kosong & overbooking; customer bisa planning pulang-pergi sekaligus.

---

## 4. Payment Gateway Terintegrasi (Midtrans)

- Semua channel Midtrans: VA bank, QRIS, e-wallet, kartu kredit/debit, gerai retail
- Snap popup/halaman pembayaran di dalam aplikasi
- **Webhook terverifikasi ganda** (signature + cek status langsung ke Midtrans + validasi nominal) — tidak bisa dipalsukan
- Idempotent: notifikasi dobel tidak merusak data
- **Pembayaran telat tetap dihormati** — customer yang bayar setelah hold kedaluwarsa tetap dapat tiket (voucher ikut dipulihkan)
- **Auto-refund** bila uang masuk untuk tiket yang sudah tidak bisa dipenuhi
- Mode pembayaran test (QRIS simulasi) untuk development

**Nilai:** uang customer aman; tidak ada kasus "sudah bayar tapi tiket tidak keluar".

---

## 5. Coupon Engine / Mesin Promo (poin penawaran unggulan)

Admin bebas membuat promo dari dashboard/API — tanpa perlu developer:

| Kemampuan | Detail |
|---|---|
| Jenis benefit | **Tiket gratis** atau **diskon** (persen / nominal tetap) |
| Cara mendapatkan | Tukar poin member **atau** klaim gratis |
| Kuota promo | Batasi total voucher (mis. 20 pcs) — **anti-race-condition**, terbukti tidak bisa ditembus request bersamaan |
| Batas per user | Atur maks redeem per akun (default 1×, bisa custom/unlimited) |
| Aturan berlaku | Kelas tertentu, maks penumpang, tipe perjalanan (oneway/pulang-pergi), masa berlaku kampanye, masa berlaku voucher |
| Kebijakan promo di-cut | Voucher yang sudah terbit tetap valid (bisa diatur), atau ikut hangus |

- Stok voucher real-time; saat habis tombol berubah "Voucher telah habis" (disabled)
- Halaman detail promo menampilkan semua aturan secara transparan
- Promo nonaktif/kedaluwarsa otomatis hilang dari katalog dan tidak bisa ditukar

**Nilai:** marketing bisa bikin campaign diskon/promo kapan saja; tidak ada voucher bocor/dobel; customer paham aturan sebelum pakai.

---

## 6. Program Loyalitas Poin Member

- Poin otomatis didapat dari setiap pembayaran (sesuai nominal tiket)
- Tukar poin untuk voucher promo eksklusif member
- **Ledger poin append-only** — riwayat lengkap, tidak bisa dimanipulasi
- Poin dihitung ulang otomatis saat tiket diubah/refund (clawback yang adil)
- Saldo aman dari race condition (di-lock saat transaksi)
- Riwayat poin per transaksi di app

**Nilai:** mendorong repeat booking & retensi member; biaya promo terukur dalam poin, bukan potongan harga langsung.

---

## 7. Perubahan Tiket Setelah Bayar (Adjustment Engine)

Customer bisa mengubah tiket yang **sudah lunas**, sebelum H-6 jam keberangkatan:

- **Refund penuh** — dana kembali ke metode pembayaran semula via Midtrans
- **Ubah jadwal** — pindah tanggal/jam kapal (sekali jalan & pulang-pergi), bayar atau terima selisih harga
- **Ubah kelas** — upgrade (Ekonomi→Kabin→Suite) atau downgrade, bayar atau terima selisih
- **Cek harga dulu (quote)** sebelum konfirmasi — customer tahu selisihnya
- Selisih positif dibayar via Snap Midtrans; selisih negatif di-refund otomatis
- Bila pembayaran selisih kedaluwarsa → bisa resume kapan saja; bila batal → tiket tetap aman
- Satu perubahan aktif per tiket; perubahan gagal tidak mengubah tiket asli
- Kursi & voucher ditangani atomik — tidak ada kursi hantu atau voucher nyangkut

**Nilai:** customer experience setara maskapai/pelni besar; mengurangi komplain manual & refund offline.

---

## 8. Admin Panel API (backend untuk web admin)

Semua data inti aplikasi bisa dikelola admin **tanpa developer**, aman (hanya email terdaftar di `ADMIN_EMAILS` yang bisa akses):

| Modul | Kemampuan |
|---|---|
| **Rute** | CRUD rute pelabuhan, urutan tampil, aktif/nonaktif |
| **Jadwal Kapal** | CRUD jadwal: nama kapal, jam berangkat/tiba, durasi, operator, hari operasional |
| **Harga & Kelas** | Harga per kelas, kapasitas per kelas, total kursi — semua dari satu form |
| **Promo/Kupon** | CRUD lengkap semua aturan di poin 5 |
| **Keamanan hapus** | Hapus rute/jadwal yang sudah punya booking ditolak otomatis (409) — cegah kerusakan data; cukup nonaktifkan |

Detail penting: saat admin mengubah kapasitas/harga, kursi yang sudah terjual **tidak pernah hilang atau dobel** — sistem menghitung ulang sisa kursi dengan benar.

**Nilai:** client pegang kendali penuh operasional harian; update jadwal/tambah promo tinggal isi form.

---

## 9. Kualitas Teknis & Keandalan (poin jual untuk client teknis)

- **Anti race-condition menyeluruh**: kuota promo, kursi, saldo poin, voucher — semua diverifikasi dengan test konkuren live (contoh: 5 request bersamaan → tepat 1 yang menang saat kuota sisa 1)
- **Stress tested**: 50 request bersamaan → semua sukses, respons ~0.5 detik
- **Payment aman**: signature Midtrans + verifikasi status + nominal — webhook palsu ditolak
- **Idempotent**: refresh/retry tidak merusak data
- **Dokumentasi API lengkap** (`docs/API.md`) — siap integrasi web admin / channel lain
- **Deployment production**: VPS dedicated, systemd auto-restart, nginx + SSL, monitoring via journal
- Audit log untuk kasus sensitif (voucher re-attach, refund gagal)

---

## Ringkasan Cakupan

| Modul | Status |
|---|---|
| Aplikasi mobile (Android/iOS, Expo) | ✅ Jadi & live-tested |
| Backend API Go + database PostgreSQL | ✅ Production di VPS |
| Auth member (OTP, profil, avatar) | ✅ |
| Katalog rute/jadwal/kapasitas real-time | ✅ |
| Booking hold atomik + e-tiket | ✅ |
| Payment Midtrans (semua channel) | ✅ |
| Coupon engine (promo, kuota, aturan) | ✅ |
| Poin loyalitas | ✅ |
| Refund / reschedule / upgrade tiket | ✅ |
| Admin API (rute, kapal, promo, harga) | ✅ |
| Dokumentasi & stress test | ✅ |

## Di Luar Cakupan (bisa phase 2 / add-on)

- Antarmuka web admin (GUI) — saat ini tersedia API-nya, tinggal dibangun UI web
- Check-in/boarding pass offline, notifikasi push, multi-cabang/armada
- Integrasi kanal penjualan lain (web, agen, B2B)
- Maintenance & update berkala (retainer bulanan)
