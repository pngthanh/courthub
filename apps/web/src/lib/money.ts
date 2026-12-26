/** Amounts are whole đồng (VND has no minor unit in CourtHub). */
const moneyFormatter = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });

/** 80000 → `80.000 đ` */
export function formatMoney(amount: number): string {
  return `${moneyFormatter.format(amount)} đ`;
}
