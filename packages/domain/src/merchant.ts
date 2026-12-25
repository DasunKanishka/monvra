export type MerchantAlias = {
  merchantId: string;
  matchText: string;
};

export function normaliseMerchantText(value: string): string {
  return value.trim().toLowerCase();
}

export function matchMerchantAlias(
  aliases: MerchantAlias[],
  payee: string,
  rawDescription: string,
): string | null {
  const candidates = [payee, rawDescription]
    .map(normaliseMerchantText)
    .filter((value) => value.length > 0);
  for (const alias of aliases) {
    const match = normaliseMerchantText(alias.matchText);
    if (match && candidates.includes(match)) {
      return alias.merchantId;
    }
  }
  return null;
}
