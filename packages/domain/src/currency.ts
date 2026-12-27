import type { CurrencyCode } from './money.js';

// Source: SIX Financial Information, ISO 4217 Maintenance Agency, List One.
// https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-one.xml
// Published: 2026-09-17. Retrieved: 2026-12-23.
// Codes with minor unit N.A. (metals, funds, XXX, XTS) are omitted because they are not money units.
export const CURRENCY_CATALOGUE_SOURCE =
  'https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-one.xml';
export const CURRENCY_CATALOGUE_PUBLISHED = '2026-09-17';
export const CURRENCY_CATALOGUE_RETRIEVED = '2026-12-23';

export type Currency = {
  code: CurrencyCode;
  name: string;
  minorUnit: number;
};

const CATALOGUE: Record<string, Omit<Currency, 'code'>> = {
  AED: { name: 'UAE Dirham', minorUnit: 2 },
  AFN: { name: 'Afghani', minorUnit: 2 },
  ALL: { name: 'Lek', minorUnit: 2 },
  AMD: { name: 'Armenian Dram', minorUnit: 2 },
  AOA: { name: 'Kwanza', minorUnit: 2 },
  ARS: { name: 'Argentine Peso', minorUnit: 2 },
  AUD: { name: 'Australian Dollar', minorUnit: 2 },
  AWG: { name: 'Aruban Florin', minorUnit: 2 },
  AZN: { name: 'Azerbaijan Manat', minorUnit: 2 },
  BAM: { name: 'Convertible Mark', minorUnit: 2 },
  BBD: { name: 'Barbados Dollar', minorUnit: 2 },
  BDT: { name: 'Taka', minorUnit: 2 },
  BHD: { name: 'Bahraini Dinar', minorUnit: 3 },
  BIF: { name: 'Burundi Franc', minorUnit: 0 },
  BMD: { name: 'Bermudian Dollar', minorUnit: 2 },
  BND: { name: 'Brunei Dollar', minorUnit: 2 },
  BOB: { name: 'Boliviano', minorUnit: 2 },
  BOV: { name: 'Mvdol', minorUnit: 2 },
  BRL: { name: 'Brazilian Real', minorUnit: 2 },
  BSD: { name: 'Bahamian Dollar', minorUnit: 2 },
  BTN: { name: 'Ngultrum', minorUnit: 2 },
  BWP: { name: 'Pula', minorUnit: 2 },
  BYN: { name: 'Belarusian Ruble', minorUnit: 2 },
  BZD: { name: 'Belize Dollar', minorUnit: 2 },
  CAD: { name: 'Canadian Dollar', minorUnit: 2 },
  CDF: { name: 'Congolese Franc', minorUnit: 2 },
  CHE: { name: 'WIR Euro', minorUnit: 2 },
  CHF: { name: 'Swiss Franc', minorUnit: 2 },
  CHW: { name: 'WIR Franc', minorUnit: 2 },
  CLF: { name: 'Unidad de Fomento', minorUnit: 4 },
  CLP: { name: 'Chilean Peso', minorUnit: 0 },
  CNY: { name: 'Yuan Renminbi', minorUnit: 2 },
  COP: { name: 'Colombian Peso', minorUnit: 2 },
  COU: { name: 'Unidad de Valor Real', minorUnit: 2 },
  CRC: { name: 'Costa Rican Colon', minorUnit: 2 },
  CUP: { name: 'Cuban Peso', minorUnit: 2 },
  CVE: { name: 'Cabo Verde Escudo', minorUnit: 2 },
  CZK: { name: 'Czech Koruna', minorUnit: 2 },
  DJF: { name: 'Djibouti Franc', minorUnit: 0 },
  DKK: { name: 'Danish Krone', minorUnit: 2 },
  DOP: { name: 'Dominican Peso', minorUnit: 2 },
  DZD: { name: 'Algerian Dinar', minorUnit: 2 },
  EGP: { name: 'Egyptian Pound', minorUnit: 2 },
  ERN: { name: 'Nakfa', minorUnit: 2 },
  ETB: { name: 'Ethiopian Birr', minorUnit: 2 },
  EUR: { name: 'Euro', minorUnit: 2 },
  FJD: { name: 'Fiji Dollar', minorUnit: 2 },
  FKP: { name: 'Falkland Islands Pound', minorUnit: 2 },
  GBP: { name: 'Pound Sterling', minorUnit: 2 },
  GEL: { name: 'Lari', minorUnit: 2 },
  GHS: { name: 'Ghana Cedi', minorUnit: 2 },
  GIP: { name: 'Gibraltar Pound', minorUnit: 2 },
  GMD: { name: 'Dalasi', minorUnit: 2 },
  GNF: { name: 'Guinean Franc', minorUnit: 0 },
  GTQ: { name: 'Quetzal', minorUnit: 2 },
  GYD: { name: 'Guyana Dollar', minorUnit: 2 },
  HKD: { name: 'Hong Kong Dollar', minorUnit: 2 },
  HNL: { name: 'Lempira', minorUnit: 2 },
  HTG: { name: 'Gourde', minorUnit: 2 },
  HUF: { name: 'Forint', minorUnit: 2 },
  IDR: { name: 'Rupiah', minorUnit: 2 },
  ILS: { name: 'New Israeli Sheqel', minorUnit: 2 },
  INR: { name: 'Indian Rupee', minorUnit: 2 },
  IQD: { name: 'Iraqi Dinar', minorUnit: 3 },
  IRR: { name: 'Iranian Rial', minorUnit: 2 },
  ISK: { name: 'Iceland Krona', minorUnit: 0 },
  JMD: { name: 'Jamaican Dollar', minorUnit: 2 },
  JOD: { name: 'Jordanian Dinar', minorUnit: 3 },
  JPY: { name: 'Yen', minorUnit: 0 },
  KES: { name: 'Kenyan Shilling', minorUnit: 2 },
  KGS: { name: 'Som', minorUnit: 2 },
  KHR: { name: 'Riel', minorUnit: 2 },
  KMF: { name: 'Comorian Franc', minorUnit: 0 },
  KPW: { name: 'North Korean Won', minorUnit: 2 },
  KRW: { name: 'Won', minorUnit: 0 },
  KWD: { name: 'Kuwaiti Dinar', minorUnit: 3 },
  KYD: { name: 'Cayman Islands Dollar', minorUnit: 2 },
  KZT: { name: 'Tenge', minorUnit: 2 },
  LAK: { name: 'Lao Kip', minorUnit: 2 },
  LBP: { name: 'Lebanese Pound', minorUnit: 2 },
  LKR: { name: 'Sri Lanka Rupee', minorUnit: 2 },
  LRD: { name: 'Liberian Dollar', minorUnit: 2 },
  LSL: { name: 'Loti', minorUnit: 2 },
  LYD: { name: 'Libyan Dinar', minorUnit: 3 },
  MAD: { name: 'Moroccan Dirham', minorUnit: 2 },
  MDL: { name: 'Moldovan Leu', minorUnit: 2 },
  MGA: { name: 'Malagasy Ariary', minorUnit: 2 },
  MKD: { name: 'Denar', minorUnit: 2 },
  MMK: { name: 'Kyat', minorUnit: 2 },
  MNT: { name: 'Tugrik', minorUnit: 2 },
  MOP: { name: 'Pataca', minorUnit: 2 },
  MRU: { name: 'Ouguiya', minorUnit: 2 },
  MUR: { name: 'Mauritius Rupee', minorUnit: 2 },
  MVR: { name: 'Rufiyaa', minorUnit: 2 },
  MWK: { name: 'Malawi Kwacha', minorUnit: 2 },
  MXN: { name: 'Mexican Peso', minorUnit: 2 },
  MXV: { name: 'Mexican Unidad de Inversion (UDI)', minorUnit: 2 },
  MYR: { name: 'Malaysian Ringgit', minorUnit: 2 },
  MZN: { name: 'Mozambique Metical', minorUnit: 2 },
  NAD: { name: 'Namibia Dollar', minorUnit: 2 },
  NGN: { name: 'Naira', minorUnit: 2 },
  NIO: { name: 'Cordoba Oro', minorUnit: 2 },
  NOK: { name: 'Norwegian Krone', minorUnit: 2 },
  NPR: { name: 'Nepalese Rupee', minorUnit: 2 },
  NZD: { name: 'New Zealand Dollar', minorUnit: 2 },
  OMR: { name: 'Rial Omani', minorUnit: 3 },
  PAB: { name: 'Balboa', minorUnit: 2 },
  PEN: { name: 'Sol', minorUnit: 2 },
  PGK: { name: 'Kina', minorUnit: 2 },
  PHP: { name: 'Philippine Peso', minorUnit: 2 },
  PKR: { name: 'Pakistan Rupee', minorUnit: 2 },
  PLN: { name: 'Zloty', minorUnit: 2 },
  PYG: { name: 'Guarani', minorUnit: 0 },
  QAR: { name: 'Qatari Rial', minorUnit: 2 },
  RON: { name: 'Romanian Leu', minorUnit: 2 },
  RSD: { name: 'Serbian Dinar', minorUnit: 2 },
  RUB: { name: 'Russian Ruble', minorUnit: 2 },
  RWF: { name: 'Rwanda Franc', minorUnit: 0 },
  SAR: { name: 'Saudi Riyal', minorUnit: 2 },
  SBD: { name: 'Solomon Islands Dollar', minorUnit: 2 },
  SCR: { name: 'Seychelles Rupee', minorUnit: 2 },
  SDG: { name: 'Sudanese Pound', minorUnit: 2 },
  SEK: { name: 'Swedish Krona', minorUnit: 2 },
  SGD: { name: 'Singapore Dollar', minorUnit: 2 },
  SHP: { name: 'Saint Helena Pound', minorUnit: 2 },
  SLE: { name: 'Leone', minorUnit: 2 },
  SOS: { name: 'Somali Shilling', minorUnit: 2 },
  SRD: { name: 'Surinam Dollar', minorUnit: 2 },
  SSP: { name: 'South Sudanese Pound', minorUnit: 2 },
  STN: { name: 'Dobra', minorUnit: 2 },
  SVC: { name: 'El Salvador Colon', minorUnit: 2 },
  SYP: { name: 'Syrian Pound', minorUnit: 2 },
  SZL: { name: 'Lilangeni', minorUnit: 2 },
  THB: { name: 'Baht', minorUnit: 2 },
  TJS: { name: 'Somoni', minorUnit: 2 },
  TMT: { name: 'Turkmenistan New Manat', minorUnit: 2 },
  TND: { name: 'Tunisian Dinar', minorUnit: 3 },
  TOP: { name: 'Pa’anga', minorUnit: 2 },
  TRY: { name: 'Turkish Lira', minorUnit: 2 },
  TTD: { name: 'Trinidad and Tobago Dollar', minorUnit: 2 },
  TWD: { name: 'New Taiwan Dollar', minorUnit: 2 },
  TZS: { name: 'Tanzanian Shilling', minorUnit: 2 },
  UAH: { name: 'Hryvnia', minorUnit: 2 },
  UGX: { name: 'Uganda Shilling', minorUnit: 0 },
  USD: { name: 'US Dollar', minorUnit: 2 },
  USN: { name: 'US Dollar (Next day)', minorUnit: 2 },
  UYI: { name: 'Uruguay Peso en Unidades Indexadas (UI)', minorUnit: 0 },
  UYU: { name: 'Peso Uruguayo', minorUnit: 2 },
  UYW: { name: 'Unidad Previsional', minorUnit: 4 },
  UZS: { name: 'Uzbekistan Sum', minorUnit: 2 },
  VED: { name: 'Bolívar Soberano', minorUnit: 2 },
  VES: { name: 'Bolívar Soberano', minorUnit: 2 },
  VND: { name: 'Dong', minorUnit: 0 },
  VUV: { name: 'Vatu', minorUnit: 0 },
  WST: { name: 'Tala', minorUnit: 2 },
  XAD: { name: 'Arab Accounting Dinar', minorUnit: 2 },
  XAF: { name: 'CFA Franc BEAC', minorUnit: 0 },
  XCD: { name: 'East Caribbean Dollar', minorUnit: 2 },
  XCG: { name: 'Caribbean Guilder', minorUnit: 2 },
  XOF: { name: 'CFA Franc BCEAO', minorUnit: 0 },
  XPF: { name: 'CFP Franc', minorUnit: 0 },
  YER: { name: 'Yemeni Rial', minorUnit: 2 },
  ZAR: { name: 'Rand', minorUnit: 2 },
  ZMW: { name: 'Zambian Kwacha', minorUnit: 2 },
  ZWG: { name: 'Zimbabwe Gold', minorUnit: 2 },
};

export function isCurrencyCode(value: string): value is CurrencyCode {
  return /^[A-Z]{3}$/.test(value) && value in CATALOGUE;
}

export function getCurrency(code: string): Currency {
  if (!/^[A-Z]{3}$/.test(code)) {
    throw new Error('Currency must be an ISO 4217 code');
  }
  const entry = CATALOGUE[code];
  if (!entry) {
    throw new Error('Unknown currency code');
  }
  return {
    code: code as CurrencyCode,
    name: entry.name,
    minorUnit: entry.minorUnit,
  };
}

export function listCurrencies(): Currency[] {
  return Object.keys(CATALOGUE)
    .sort()
    .map((code) => getCurrency(code));
}
