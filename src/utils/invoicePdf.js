import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

const escapeHtml = (val) =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const formatDateTime = (iso) => {
  if (!iso) return 'N/A';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'N/A';
  return d.toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
};

export const exportBookingInvoicePdf = async (booking) => {
  const txnId =
    booking.transaction_id ||
    `INV-${String(booking._id || '')
      .slice(-6)
      .toUpperCase()}`;
  const address = booking.spot_id?.street_address || 'Parking Space';
  const hostName = booking.host_id?.full_name || 'Verified Host';
  const hourlyRate = Number(booking.spot_id?.hourly_rate || 0);
  const overstayHours = Number(booking.overstay_hours || 0);
  const overstayFee = Number(booking.overstay_fee || 0);
  const totalFee = Number(booking.total_fee || 0);
  const baseFee = Math.max(0, totalFee - overstayFee);
  const gateway = booking.payment_gateway || 'EasyPaisa';

  const checkinTime = booking.actual_checkin || booking.scheduled_checkin;
  const checkoutTime = booking.actual_checkout || booking.scheduled_checkout;

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <style>
          body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            color: #111827;
            padding: 32px;
            margin: 0;
          }
          .header {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            border-bottom: 3px solid #10B981;
            padding-bottom: 18px;
            margin-bottom: 24px;
          }
          .brand {
            font-size: 26px;
            font-weight: 800;
            color: #064E3B;
            margin: 0;
          }
          .tagline {
            font-size: 12px;
            color: #6B7280;
            margin-top: 4px;
          }
          .badge {
            display: inline-block;
            background: #ECFDF5;
            color: #065F46;
            border: 1px solid #A7F3D0;
            padding: 6px 12px;
            border-radius: 20px;
            font-size: 11px;
            font-weight: 700;
          }
          .meta-grid {
            width: 100%;
            border-collapse: collapse;
            margin-bottom: 24px;
          }
          .meta-grid td {
            padding: 8px 10px;
            border: 1px solid #E5E7EB;
            font-size: 13px;
          }
          .meta-label {
            color: #6B7280;
            width: 34%;
            background: #F9FAFB;
            font-weight: 600;
          }
          .items {
            width: 100%;
            border-collapse: collapse;
            margin-bottom: 24px;
          }
          .items th {
            background: #064E3B;
            color: #FFFFFF;
            text-align: left;
            padding: 10px 12px;
            font-size: 13px;
          }
          .items td {
            padding: 10px 12px;
            border-bottom: 1px solid #E5E7EB;
            font-size: 13px;
          }
          .right { text-align: right; }
          .total-row td {
            font-size: 16px;
            font-weight: 800;
            color: #064E3B;
            border-top: 2px solid #064E3B;
            background: #ECFDF5;
          }
          .footer {
            margin-top: 32px;
            padding-top: 14px;
            border-top: 1px solid #E5E7EB;
            font-size: 11px;
            color: #6B7280;
            text-align: center;
          }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <h1 class="brand">PeerPark</h1>
            <div class="tagline">Smart Peer-to-Peer Parking • Official Digital Invoice</div>
          </div>
          <div style="text-align: right;">
            <span class="badge">✓ PAID &amp; ESCROW DISBURSED</span>
            <div style="font-size: 12px; color: #374151; margin-top: 8px;">
              <strong>Transaction ID:</strong> ${escapeHtml(txnId)}
            </div>
          </div>
        </div>

        <table class="meta-grid">
          <tr>
            <td class="meta-label">Parking Space</td>
            <td>${escapeHtml(address)}</td>
          </tr>
          <tr>
            <td class="meta-label">Property Host</td>
            <td>${escapeHtml(hostName)}</td>
          </tr>
          <tr>
            <td class="meta-label">Check-In Time</td>
            <td>${escapeHtml(formatDateTime(checkinTime))}</td>
          </tr>
          <tr>
            <td class="meta-label">Check-Out Time</td>
            <td>${escapeHtml(formatDateTime(checkoutTime))}</td>
          </tr>
          <tr>
            <td class="meta-label">Payment Gateway</td>
            <td>${escapeHtml(gateway)} Mobile Wallet (Escrow Settled)</td>
          </tr>
        </table>

        <table class="items">
          <thead>
            <tr>
              <th>Description</th>
              <th class="right">Amount (PKR)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Parking Reservation (Rate: Rs. ${hourlyRate.toLocaleString()}/hr)</td>
              <td class="right">Rs. ${baseFee.toLocaleString()}</td>
            </tr>
            <tr>
              <td>${
                overstayFee > 0
                  ? `Overstay Surcharge (${overstayHours} hr @ Rs. 100/hr)`
                  : 'Overstay Surcharge (On Time)'
              }</td>
              <td class="right">Rs. ${overstayFee.toLocaleString()}</td>
            </tr>
            <tr class="total-row">
              <td>Total Paid</td>
              <td class="right">Rs. ${totalFee.toLocaleString()}</td>
            </tr>
          </tbody>
        </table>

        <div class="footer">
          Generated electronically by PeerPark (Sp-2023-27). Escrow funds have been settled to the host wallet.
        </div>
      </body>
    </html>
  `;

  if (Platform.OS === 'web') {
    await Print.printAsync({ html });
    return;
  }

  const { uri } = await Print.printToFileAsync({ html });
  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    await Sharing.shareAsync(uri, {
      mimeType: 'application/pdf',
      dialogTitle: `PeerPark Invoice ${txnId}`,
      UTI: 'com.adobe.pdf',
    });
  } else {
    await Print.printAsync({ uri });
  }
};
