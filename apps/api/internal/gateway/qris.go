package gateway

import (
	"encoding/hex"
	"fmt"
	"strings"
)

// BuildQRISPayload menyusun payload QRIS format EMVCo (EMV QR Code).
// Struktur: TLV (id 2 digit + length 2 digit + value), diakhiri CRC16-CCITT.
// HANYA untuk development/test — merchant ID bukan milik merchant riil,
// sehingga QR tidak bisa dibayar lewat e-wallet asli.
// Kalau nanti punya QRIS merchant asli, isi env TEST_QRIS_MERCHANT_ID
// dan payload ini bisa langsung dipakai production.
func BuildQRISPayload(merchantID, merchantName string, amount int) string {
	if merchantName == "" {
		merchantName = "NYX TEST"
	}
	if len(merchantName) > 25 {
		merchantName = merchantName[:25]
	}

	// Merchant Account Information (ID 26): GUI QRIS + sub-field.
	gui := "ID.CO.QRIS.WWW"
	sub := tlv("00", gui) + tlv("01", merchantID) + tlv("02", "NYXAPI")
	merchantAcct := tlv("26", sub)

	var b strings.Builder
	b.WriteString(tlv("00", "01"))   // Payload Format Indicator
	b.WriteString(tlv("01", "12"))   // Point of Initiation: dynamic (per-transaksi)
	b.WriteString(merchantAcct)      // Merchant Account Information
	b.WriteString(tlv("52", "4111")) // MCC: transport
	b.WriteString(tlv("53", "360"))  // IDR
	b.WriteString(tlv("54", fmt.Sprintf("%d", amount)))
	b.WriteString(tlv("58", "ID")) // Country
	b.WriteString(tlv("59", merchantName))
	b.WriteString(tlv("60", "JAKARTA"))
	// Additional Data Field Template (ID 62): bill number = trace.
	b.WriteString(tlv("62", tlv("01", fmt.Sprintf("NYX%d", amount))))
	b.WriteString("6304") // CRC placeholder

	crc := qrisCRC16(b.String())
	return b.String() + strings.ToUpper(hex.EncodeToString(crc[:]))
}

// tlv mengemas field EMV: 2-digit ID + 2-digit length + value.
func tlv(id, value string) string {
	return fmt.Sprintf("%s%02d%s", id, len(value), value)
}

// qrisCRC16 menghitung CRC16-CCITT (poly 0x1021, init 0xFFFF)
// sesuai spesifikasi EMV QR — dipakai untuk field ID 63.
func qrisCRC16(data string) [2]byte {
	crc := uint16(0xFFFF)
	for i := 0; i < len(data); i++ {
		crc ^= uint16(data[i]) << 8
		for j := 0; j < 8; j++ {
			if crc&0x8000 != 0 {
				crc = (crc << 1) ^ 0x1021
			} else {
				crc <<= 1
			}
		}
	}
	return [2]byte{byte(crc >> 8), byte(crc)}
}
