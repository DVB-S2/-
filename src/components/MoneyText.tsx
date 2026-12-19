import type { CurrencyCode } from '../types/ledger';
import { formatMoney } from '../utils/formatters';

interface MoneyTextProps {
  amountIQD: number;
  currency: CurrencyCode;
  usdToIqdRate: number;
  className?: string;
  showPlus?: boolean;
}

export function MoneyText({
  amountIQD,
  currency,
  usdToIqdRate,
  className = '',
  showPlus = false,
}: MoneyTextProps) {
  return (
    <span className={`tabular-nums whitespace-nowrap ${className}`}>
      {formatMoney(amountIQD, currency, usdToIqdRate, { showPlus })}
    </span>
  );
}
