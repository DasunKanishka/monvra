# Privacy and compliance

Status: draft for legal review. This document is not a privacy policy, not terms of use, and not launch clearance.

Legal review is required before inviting anyone beyond the product owner. Research notes on Sri Lanka PDPA commencement are in `docs/research/FEATURE-FEASIBILITY.md`. PDPA Parts I and III are scheduled to commence on 1 January 2027. Commencement of other parts was not fully verified. This draft is not legal advice.

## Current processing

The foundation shell does not collect accounts, transactions, or statements. The health endpoint reports API and persistence status only.

The web app stores the selected theme in `localStorage` under `monvra-theme`. That value is a UI preference, not a session credential.

No advertising or third-party behavioural tracking is present.

## Intended later processing

Later modules will process identity and financial records for the product owner and, after legal review, a small known circle. Sample data must not be mixed into a real workspace.

Users will need export and deletion. Those flows are product requirements and are not implemented here.

## Cross-border and hosting

Local Docker keeps data on the machine that runs Compose. A future Cloudflare deploy would process data on Cloudflare infrastructure. Processor terms were not fully re-verified in research and need legal review before circle onboarding.

## Email and circle access

Outbound mail to other users depends on a verified sending domain. Until that is authorised, recovery and invites that need email stay limited.

## What this draft does not do

- It does not authorise a public launch.
- It does not replace a lawyer-reviewed privacy notice or terms.
- It does not claim PDPA, GDPR, or other compliance.
