# Sri Lanka Financial Ecosystem

Status: researched  
Module: `research`  
Spec: `spec/SPEC-research.md`  
Retrieved: 2026-12-22

## Research standard

Sources are preferred in this order:

1. Official product documentation
2. Official API documentation
3. Official pricing and terms of service
4. Government and regulatory publications
5. Official financial institution documentation
6. Official open-source repositories
7. Package documentation and release histories
8. Reliable technical publications
9. Developer communities and practical implementation discussions

Each important conclusion records source, retrieval date, whether the source is current, pricing and licensing, limitations, alternatives, and whether the conclusion is **verified** or **uncertain**.

Do not assume identical bank statement formats, public bank APIs, or free commercial data licences.

## Defaults for the Sri Lanka pilot

| Item                | Finding                                                                                     | Status                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Default currency    | LKR is the Sri Lankan rupee. Pilot default is LKR unless the user changes primary currency. | verified as product requirement; ISO 4217 code LKR is standard            |
| Default timezone    | Asia/Colombo                                                                                | verified as product requirement                                           |
| Default locale      | International English                                                                       | verified as product requirement                                           |
| Currency formatting | Use ISO 4217 minor units. LKR uses 2 decimal places.                                        | verified as ISO convention; confirm in `fx` module against CLDR if needed |

## Banking and statement formats

Sri Lankan banks publish customer statement channels. They do not publish a shared CSV schema. Column layouts, date formats, and description text must be treated as bank-specific and confirmed against synthetic samples during import work.

### Bank of Ceylon

- Source: https://www.boc.lk/personal-banking/boc-digital-banking/smart-passbook
- Retrieved: 2026-12-22
- Status: verified for Smart Passbook; uncertain for retail CSV/OFX
- Finding: BOC Smart Passbook lets personal customers download statements. The page describes last-3-months transaction details and a statement downloading facility. It does not document CSV, OFX, QFX, QIF, or CAMT.053 retail export.
- Limitation: no official retail column specification was found.
- Alternative: support PDF as a later, reliability-gated format; require CSV mapping when a user can export CSV from another BOC channel.

### Commercial Bank of Ceylon

- Source: https://www.combank.lk/info/file/185/user-guide-combank-digital-business
- Retrieved: 2026-12-22
- Status: verified for ComBank Digital Business; uncertain for retail ComBank Digital
- Finding: the Business user guide documents transaction-list download in PDF, XLSX, CSV, QIF, DIF, OFX, and IIF. Account statements can be downloaded as PDF, and MT940 is available on request only.
- Limitation: this is a business-user guide. Retail format availability is not confirmed by that document.
- Alternative: V1 import must still use per-file column mapping for CSV.

### Sampath Bank

- Source: https://www.sampath.lk/digital-banking/online-banking?section=Sampath-Vishwa-Retail
- Retrieved: 2026-12-22
- Status: verified that retail Vishwa provides account statements and e-statements; uncertain for retail CSV/OFX
- Finding: Sampath Vishwa Retail lists account statements, transaction history, and e-statements. It does not document CSV or OFX export.
- Corporate source: https://www.sampath.lk/corporate-banking/corporate-products/cash-management/Cash-Management?category=corporate_banking
- Corporate finding: Sampath Vishwa Corporate can download statements in Excel/PDF, and customised reports/statements in Excel/PDF/MT940.
- Limitation: corporate formats must not be assumed for retail users.

### Hatton National Bank

- Source: https://ebanking.hnb.lk/corp/L001/helpfiles/Help_Files/Retail%20Balance%20and%20Transaction%20Information/Del/qry_slctn.htm
- Retrieved: 2026-12-22
- Status: verified for the published Finacle e-Banking help page
- Finding: the help page documents Download as CSV and Download as PDF for transaction history. A related details page lists HTML, XML, CSV, XLS, PDF, DAT, RTF, TXT.
- Source: https://www.hnb.lk/digital-banking/individuals/digital-banking
- Finding: HNB Digital Banking advertises statement download from account opening date. The public page does not name file formats.
- Limitation: CSV column names are not published on the help page.

### People's Bank

- Source: https://www.peoplesbank.lk/internet-bankingpersonal-en/
- Retrieved: 2026-12-22
- Status: verified for the published channel descriptions
- Finding: People's Web Personal lists "Download your transaction history (Max 31 Days)". People's Web Corporate lists detailed statement download in PDF/TXT/CSV/MT940.
- Source: https://www.peoplesbank.lk/general-faqs/
- Finding: personal users can download a statement through internet banking and retrieve it from My Folder. The FAQ does not name the file format.
- Limitation: personal 31-day history download is not documented as CSV.

### DFCC Bank

- Source: https://www.dfcc.lk/en/e-statements
- Retrieved: 2026-12-22
- Status: verified for e-statements
- Finding: DFCC eStatements are free, emailed, encrypted, and password-protected. The password is NIC/passport/driving-licence number for individuals, or business registration number for corporates.
- Source: https://www.dfcc.lk/digital-banking/personal-banking/online-banking
- Finding: DFCC Online Banking advertises statement download. File formats are not named.
- Limitation: PDF extraction is not assumed reliable.

### Nations Trust Bank

- Source: https://nationstrust.com/nations-direct/e-statements-and-smart-statements
- Retrieved: 2026-12-22
- Status: verified for e-statement product description
- Finding: e-Statements are password-protected PDFs. Smart Statements are interactive HTML portfolio views. Both are free.
- Source: https://www.nationstrust.com/media-releases/products/nations-trust-bank-offers-easy-access-to-your-bank-statements
- Finding: a 2020 media release describes an online statement platform for viewing and downloading statements for up to the last 6 months. Current file formats are not specified on that release.
- Limitation: CSV/OFX availability is uncertain.

### NDB

- Source: https://www.ndbbank.com/personal-banking/personal-banking-e-statements
- Retrieved: 2026-12-22
- Status: verified for e-statement product description
- Finding: NDB offers password-protected consolidated e-Statements with graphical analysis, at no charge, enrolled at a branch.
- Limitation: downloadable machine-readable formats are not documented on that page.

### Seylan Bank

- Source: https://www.seylan.lk/digital-banking/e-statement
- Retrieved: 2026-12-22
- Status: verified for e-statement product description
- Finding: Seylan e-statements are encrypted PDFs delivered to a registered email, free of charge.
- Source: https://www.seylan.lk/digital-banking/internet-banking
- Finding: internet banking can view recent transactions. CSV/OFX export is not documented.
- Limitation: PDF is the documented retail statement format.

### Import implication

- Status: verified as a design constraint
- V1 must treat CSV as user-mapped, not bank-schema-hardcoded.
- OFX/QFX/QIF/CAMT.053/MT940 remain required parsers because some channels document those formats, especially business channels.
- PDF import stays CONDITIONAL on reliable extraction. Several retail banks document PDF statements as the primary digital statement.
- Do not use real customer statements or credentials for testing.

## Exchange rates and LKR coverage

### Central Bank of Sri Lanka indicative rates

- Source: https://www.cbsl.gov.lk/en/rates-and-indicators/exchange-rates
- Retrieved: 2026-12-22 via search index; direct page fetch timed out
- Status: verified from the official CBSL rates page as indexed; live page retrieval uncertain
- Finding: CBSL publishes:
    - Indicative USD/LKR spot rate: weighted average of actual USD/LKR spot transactions in the domestic inter-bank market, including CBSL interventions, for the previous/latest available business day.
    - Indicative rates for other currencies: derived from world currency rates against USD and the indicative USD/LKR spot rate.
    - Buying and selling TT rates: averages of quotes provided at 9.30 AM by selected licensed banks for nine designated foreign currencies. These are opening-rate averages; market rates can change during the day.
- Additional official tools named by CBSL:
    - https://www.cbsl.gov.lk/cbsl_custom/exrates/exrates_results.php with CSV export for recent periods
    - monthly average exchange-rate spreadsheet under CBSL statistics
- Limitation: CBSL states these are indicative or averaged reference rates. They are not a user's actual bank transaction rate.
- Product rule: every converted amount must store rate source and effective date. Users must be able to enter the actual bank rate.

### CBSL reuse and redistribution

- Source: https://www.cbsl.gov.lk/en/faq
- Retrieved: 2026-12-22
- Status: uncertain
- Finding: the CBSL site footer states "All Rights Reserved". CBSL FAQ says Excel and PDF files can be downloaded free of charge. No dedicated open-data reuse licence for live exchange-rate redistribution was found.
- Some CBSL Bulletin issues permit reproduction with credit. That permission is publication-specific and was not verified for the live rates pages.
- Product rule: do not scrape or republish CBSL rates as a Monvra market-data service until reuse rights are confirmed. Prefer user-entered rates and a provider-independent interface. If CBSL data is later used, store attribution and keep the original source.

## Open Finance and third-party access

### CBSL Open Banking Framework

- Source: https://www.cbsl.gov.lk/en/node/7485 and consultation PDF `notice_20200302_PSD_developing_an_open_banking_framework_for_sri_lanka_e-merged.pdf`
- Retrieved: 2026-12-22 via search index; direct CBSL fetch timed out
- Status: verified that a 2020 consultation existed; uncertain for any later final framework
- Finding: in March 2020 CBSL Payments & Settlements invited comments on developing an Open Banking Framework for consent-based third-party access through open APIs.
- Later CBSL Satahana article, July 2026: https://www.cbsl.gov.lk/sites/default/files/cbslweb_documents/publications/satahana/News_Survey_2026_07_09.pdf
- Finding from that article: implementation is still developmental; JustPay exists for account connection to third-party apps via verification; a regulatory open-banking framework is still described as a gap.
- Limitation: a consultation is not a live third-party account-information licence.
- Product rule: V1 does not implement automated bank aggregation. Architecture keeps a provider boundary.

### Bank of Ceylon Open Finance gateway

- Source: Finextra / Aurionpro press item, 2026-12-17: https://www.finextra.com/pressarticle/111996/bank-of-ceylon-goes-live-with-open-finance-api-gateway
- Retrieved: 2026-12-22
- Status: uncertain for third-party Monvra access
- Finding: a vendor press release says BOC went live with an Open Finance API gateway and that partner/fintech connections are authenticated, policy-checked, and consent-validated.
- Limitation: no BOC public developer portal, API catalogue, partner terms, or pricing was found. A bank-internal gateway is not evidence that a third-party personal-finance app can access customer accounts.
- Related BOC product: PIEZE is a merchant payment aggregator, not an account-information API for personal finance apps. Source: https://www.boc.lk/personal-banking/boc-digital-banking/pieze

### International aggregators

- Status: FUTURE / CONDITIONAL
- Plaid, Finicity, MX, SimpleFIN, and GoCardless were named in the product brief. None was verified in this pass as offering free commercial Sri Lankan retail-bank coverage.
- Product rule: do not assume coverage, pricing, or partner onboarding. Research each provider against official docs before any later integration. Never request or store online-banking passwords. Do not scrape internet-banking sessions.

## Market data: Colombo Stock Exchange

- Source: CSE Annual Report 2024, https://cdn.cse.lk/pdf/annual-reports/Annual-Report-2024.pdf
- Retrieved: 2026-12-22
- Status: verified that CSE monetizes and licenses market data; uncertain for any free redistribution right
- Finding: CSE implemented a data policy in January 2024 and licenses real-time, delayed, end-of-day, index, Level 1, and Level 2 products through vendor and redistributor agreements. Data revenue is reported as a commercial line.
- Limitation: no official CSE page was found that grants free commercial redistribution of CSE prices to a third-party app.
- Product rule: V1 investment tracking uses manually entered prices and CSV import. Never fabricate live CSE prices. A later market-data provider requires a verified licence.

## Personal data protection

This section is research for product design. It is not licensed legal advice. Launch still needs legal review.

### Governing instruments

- Personal Data Protection Act, No. 9 of 2022
- Personal Data Protection (Amendment) Act, No. 22 of 2025, certified 30 October 2025
    - Source: http://www.dpa.gov.lk/acts/22-2025_E_251104_201549%20(1).pdf
    - Retrieved: 2026-12-22 via search index of the DPA-hosted PDF
    - Status: verified from the amending Act text as indexed
    - Finding: section 1(3) now provides that provisions other than section 1 come into operation on dates appointed by the Minister by Gazette. Previous fixed commencement windows in subsections (4) and (5) were repealed.

### Commencement

- Source: Data Protection Authority FAQ, https://www.dpa.gov.lk/faqs
- Retrieved: 2026-12-22
- Status: verified
- Finding: Sections 2 and 3, Part I (Processing of Personal Data), and Part III (Controllers and Processors) come into operation on 1 January 2027.
- Gazette: Extraordinary Gazette No. 2498/16 of 22 July 2026, https://dpa.gov.lk/Gazet/2498-16_E.pdf
- Status: verified from the Gazette text as indexed
- Finding: the Order appoints 1 January 2027 for Section 2, Section 3, Part I, and Part III.

Other commencement facts from DPA materials indexed on 2026-12-22:

- Part V, establishing the Authority, operated from 17 July 2023 under Gazette 2341/59.
- Parts VI, VIII, IX and X operated from 1 December 2023.
- Gazette 2427/34 of 14 March 2025 repealed the previously appointed 18 March 2025 date for Parts I, II, III and VII.

Part II (rights of data subjects), Part IV (solicited messages), and Part VII (penalties): the DPA FAQ retrieved on 2026-12-22 does not state their commencement dates. A DPA Background URL returned 404 during this research. Treat commencement of Parts II, IV, and VII as **uncertain** until the current Gazette Orders are re-read from an official DPA or Government Printing page.

### Scope relevant to Monvra

From the DPA FAQ, retrieved 2026-12-22, status verified as official explanatory material:

- PDPA applies to personal data, not anonymised or purely statistical data.
- It applies to private companies.
- It applies to organisations outside Sri Lanka that offer goods or services to people in Sri Lanka, or monitor people in Sri Lanka.
- It does not apply to processing solely for personal or household use. A product that processes other people's financial records as a service is not that household exemption.
- Pseudonymised data remains personal data if re-identification is reasonably possible.
- Valid consent must be freely given, informed, clear, and affirmative. Silence is not consent.
- DPA FAQ describes rights of access, correction, deletion, objection, and protection against unfair automated decisions, with a one-month response period. Because Part II commencement is uncertain, implement these rights in the product anyway and do not treat FAQ text as a substitute for the in-force statute.
- PDPA does not currently provide a statutory data-portability right. Monvra still exports user data as a product requirement.
- PDPA does not mandate data localisation. Cross-border transfer still needs the safeguards specified by the Authority.
- Mandatory DPO appointment is limited to listed categories; thresholds may later be set by regulation. Whether Monvra must appoint a DPO is **uncertain** and is a legal-review item.
- Financial records of identifiable people are personal data. Do not put them in logs. Do not use them for model training.

### Product implications

- Prepare for 1 January 2027 processing and controller/processor duties even if the trusted pilot starts earlier.
- Draft a privacy policy and terms, clearly marked for legal review.
- Keep imported statements for the minimum necessary period.
- Cross-border hosting on Cloudflare or another provider is not forbidden solely by localisation, but transfer safeguards and processor terms must be reviewed.
- Household deletion must not delete another member's records.

## Blockers and fallbacks

| Item                                         | Status                                 | Fallback                                                                 |
| -------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------ |
| Identical retail bank CSV schemas            | not available                          | per-bank or per-file column mapping                                      |
| Retail PDF statements                        | documented at several banks            | optional later parser; CSV/manual entry first                            |
| Public third-party bank APIs                 | not verified                           | file import; future provider interface                                   |
| CBSL rate redistribution licence             | uncertain                              | manual rates; store source and date                                      |
| CSE price redistribution                     | licence required; free right not found | manual prices and CSV import                                             |
| PDPA Parts II, IV, VII commencement          | uncertain                              | implement rights and security now; legal review before circle onboarding |
| Email-based recovery without a custom domain | see free-infrastructure research       | documented limitation until a sending domain is authorised               |
