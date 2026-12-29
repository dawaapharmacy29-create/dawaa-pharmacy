// Sales Intelligence Phase H.1B — persistence version constants.
//
// Single place every writer/hasher reads its own version string from, so a future engine change
// bumps exactly one constant here rather than a magic string scattered across writer files. These
// are INDEPENDENT of any git SHA (design doc H.0.1 §8) — each one only changes when the engine it
// names actually changes in a way that should trigger the reprocessing scope
// REPROCESSING_MATRIX assigns it (see persistence/types.ts).
// IMPORTANT: after changing semantic versions here, regenerate the committed serverless transport
// with scripts/build-sales-intelligence-refresh-api.cjs so Preview/Production runs the same versions.
// v26 (2026-10-18): quantity-only wording and repeated catalogue identities do not create products;
// substitute refusal preserves the original need; known stock facts survive a pending warehouse
// check; explicit appointments retain Cairo deadlines, actual authors and latest corrections.
// v24 (2026-10-13): unique explicit cross-script seed matches retain their weak confidence while
// carrying canonical product identity through the active basket, Customer Need, and attribution.
// v23 (2026-10-13): exact active canonical staff names/aliases resolve invoice sellers when staff_id
// is NULL; explicit self-introductions resolve sender identity only inside their own case.
// v22 (2026-10-08): Lost Opportunity product losses come only from a canonical UNAVAILABLE fact; a
// check_pending demand (e.g. "هراجع لحضرتك التوفر") stays unresolved operational demand and no longer
// produces ProductLossEvidence stock_unavailable/recoverable. Persisted lostOpportunity.productLosses
// and CaseIntelligenceView.products[].lossOutcome change, so v21 analyses must be reprocessed.
// v21 (2026-10-08): one structured staff-commitment grammar (classifyStaffCommitmentsV32) now owns
// both availability check_pending and follow-up promises, so "هراجع لحضرتك التوفر" (recipient between
// verb and object) is a pending stock check tied to the single open need; Follow-up prefers the
// product-specific stock_check_pending; a new canonical Operational Disposition (what the case is
// waiting on now) is part of every analysis. This semantic change must reprocess existing V20 analyses.
// v20 (2026-10-07): Product/Need resolution now recognizes a safe bare catalog product+form mention,
// stitches only an immediately-adjacent dosage-form qualifier onto exactly one unresolved product,
// and can use an explicit form to disambiguate a cross-script brand only when one real SKU survives.
// This semantic change must reprocess existing V19 analyses. Test/build entry points now regenerate
// the canonical serverless transport from source first, then verify it, so stale committed output cannot ship.
// v19 (2026-10-04): a complete confirmed order with clean official invoice attribution and an exact
// announced-total match projects as invoiced_unproven/closed_order_unproven. Media-only product
// identity remains an evidence limitation and never reopens an otherwise closed invoiced order.
// Final V19 user-trigger marker: focused Mohamed regression, mismatch fail-closed test, full suite,
// TypeScript, generated API verification, and production build passed before this comment-only trigger.
// V19 preview retry marker: this comment-only commit was made after the Vercel Hobby build-rate window elapsed.
// v18 (2026-10-04): unresolved media/deictic product identity is unavailable evidence, never a
// manufactured item contradiction; canonical review-source staff_id now reaches SI knownStaffIds.
// Final V18 user-trigger marker: focused regression, full suite, TypeScript, generated API verification,
// and production build passed on the semantic head before this comment-only CI/deploy trigger.
// v17 (2026-10-04): compact announced totals may bridge only short acknowledgement messages
// after the customer's explicit total question; any new customer commercial content fails closed.
// v16 (2026-10-04): settled-order truth alignment. Exact invoice-backed payment settlement now
// projects consistently as case=invoiced, journey=financially_settled, lostOpportunity=closed_order_unproven,
// pipeline=analyzed, while Sale/Revenue remain uncounted until canonical Sale Proof is proven.
// Final V16 preview trigger: source tests, full suite, TypeScript, generated API verification, and production build passed.
// v15 (2026-10-04): invoice-backed financial settlement closes transfer-paid orders without
// fabricating formal protocol compliance or Sale Proof; payment-continuation request ambiguity is
// suppressed only under explicit transfer context. Final gate marker: generated API verified.
// Preview trigger note: this comment-only marker exists to ensure Vercel builds the verified V15 head.
// v14 (2026-10-04): canonical refresh reassembles only explicit payment-settlement followup fine
// sources into their single same-journey order anchor for analysis, while preserving source/V22
// ownership and retiring the follower's stale SI case-set through normal reconciliation.
// v13 (2026-10-04): quality hardening validated on real WhatsApp cases. The semantic pipeline
// changed materially: V32 now keeps payment settlement inside the original order interaction,
// and commercial confirmation/basket parsing recognizes natural Egyptian recap/compact totals
// without manufacturing product identity from unresolved media deictics.
// Persist the newly owned complaint/request decisions on the next explicit refresh. Retries
// within this version still reuse the same analysis; this constant never initiates a backfill.
// v29: standalone doubled-lam greetings are not customer needs; explicit requests survive.
// Versioning affects only the next authorized refresh, never an automatic historical repair.
// v30: complaint conduct/recovery and contextual contact timing share canonical evidence.
// Past courier calls and contact availability do not become callback requests or product stock.
// v36: only an operating branch (فرع شكري / فرع الشامي) owns new customer requests and follow-ups;
// a request is not projected when the conversation's resolved staff evidence names another doctor.
// v37: "عندكم X؟ عايز علبة واحدة." / "محتاج علبتين." — a quantity phrase naming no product takes the
// product from the same message's explicit availability question (one need, not a whole-message item).
// v38: a doctor-proposed strength the customer affirms ("تركيز 550 صح؟" / "مطبووط") qualifies the one
// item the catalog proves; satisfaction answers and blessings are not requests; "اه إنشاء الله" is an
// answer that keeps its interaction; "فورت" narrows a seeded brand to its FORTE SKUs.
// v39: review nursing visits and bounded service chases as non-commercial follow-ups. Before any v39
// analysis was persisted, v39 also gained: courtesy-only thank-you replies ("تمام شكرا لحضرتك ي دكتور")
// are closings, never stock-question products; and the customer's own "علبتين كولونا" is the
// requested quantity even when the basket line was rebuilt from the doctor's recap.
// This is a semantic version bump only; no source is reprocessed without an explicit refresh.
// v40: case-local service/pharmacy ownership, independent transaction-branch evidence,
// and explicit new orders/consultations after customer-service outreach.
// Semantic version only: existing sources are not refreshed automatically.
// v41: a basket line whose catalog identity stays ambiguous ("كولونا" = 30 or 40 tablets) is
// partially_proven, never proven; evaluation sales criteria judge only substantive baskets in
// commercial cases (an empty draft basket no longer makes a welfare or nursing case "sales").
// v42: fixes the product-identity review gate and keeps unresolved case branches out of automatic
// conversation-review persistence. Existing analyses must be explicitly refreshed to apply it.
// v43: an open service need (a requested nurse) keeps its chases in ONE case; a new medicine or
// service request is its own case regardless of the gap. Invoice scoring explains customer code,
// name, product code and quantity factors and adds a reviewer "strong candidate" recommendation
// that never proves the sale. Case-level staff contributions, branch recommendation, per-item
// evidence and a separate care check-in suggestion are part of the case view.
// v44: invoice proof requires a complete candidate pool; hitting the bounded retrieval cap keeps
// the result review-only. Automatic proof also rejects seller/staff contradictions and treats the
// warehouse source marker as absence of transaction-branch evidence, not as a branch mismatch.
// v45: once a directly proven invoice is linked to a case, its operating branch resolves the
// transaction branch. Existing explicit branch conflicts remain blocked; the source branch field
// is never rewritten by analysis.
// v46: invoice line evidence reads both stored raw_data shapes (importer `__dawaa_commercial` and the
// compact B-Connect rows), so returned quantity on compact rows reduces the compared quantity
// instead of being dropped. An unresolved case product carries the canonical resolver's tied
// catalog candidates for review only (never an identity). No proof rule changes.
// v47: invoice customer-name matching ignores only documented B-Connect commercial annotations
// («(P 500)», «(10%)», «(VIP)» …); other bracketed text stays part of the name.
// v48: one canonical case branch (detail, list, filter, summary) persisted as
// evidence_snapshot.caseBranch; a service case of the same operation may take the operation branch
// of the one proven sale case of its conversation (never its invoice or sale). No proof rule changes.
// v49: an audited, still-valid manager product identity decision closes only the product-identity
// review reason after the canonical refresh revalidates source hash, invoice line, and basket item.
// No invoice, staff-credit, payroll, or sale-proof rule is changed.
// v50: explicit customer no-complaint assurance does not become a complaint merely because
// it contains the noun «مشكله/مشكلة»; existing analyses change only upon authorized refresh.
// v51: dosage-form nonexistence is not a stock shortage; an explicit answer later in the 
// same exported episode closes generic no-response recovery; stale untouched phantom-complaint 
// actions are reconciled only after an authorized canonical refresh. No sale proof rule changes.
// v52: a bare no to a selection/clarification question does not end the whole need;
// age-only suitability answers never become products. Existing sources change only
// through the authorized canonical refresh. No proof, approval or payroll rule changes.
// An addressed acceptance ("ايوا يا دكتور") also stays with its bounded existing offer.
// v53: customer-name scoring excludes staff self-introductions and requires a
// customer-directed address for the ambiguous normalized token «علي/على».
// Refresh updates only automatic proposals; historical manager decisions remain authoritative.
// An adjacent explicit additive request («وعايزة») stays with the open committed
// order under the existing time/service-boundary guards, retaining its doctor evidence.
// v54: opening/response metadata includes an actual media arrival before a
// visible greeting. No media content, product, clinical fact or sale is inferred.
// v55: visible captions remain textual evidence, compact pound prices are recognized,
// and a bounded quantity answer stays with its immediately preceding price offer.
// Missing media contents and historical approvals remain untouched.
// v56: observable greetings/endings, waits and totals are scored from their own
// messages, independently of sale proof or catalog completeness. Raw named offers
// stay separate from customer orders; unavailable media never becomes a penalty.
// v57: complaint-only service is not a sales-closing test; visible complaint
// acknowledgments/remedies evidence understanding independently of missing attachments.
// v61: an unresolved commercial outcome alone cannot prove poor staff closing.
// Only canonical next-step/fault evidence can justify that judgment; unknown is unscored.
// v62: basket lines must name something buyable (no contact/payment/money/unit-count/filler
// sentences; a resolved reference takes the antecedent's product name, not its sentence), and a
// transliterated mention may link to one line of the selected invoice for display only
// (matchedBy name_phonetic; never product proof). Sale proof, staff credit and payroll unchanged.
// v63: a name-first branch greeting («د وليد مع حضرتك اقدر اساعد حضرتك») introduces its doctor
// like the name-after template, so those conversations reach staff attribution and evaluation.
// The title must stand alone and the greeting phrase must follow. No proof or payroll rule changes.
// v64: the «ذكر اسم الدكتور» criterion reads that same name-first greeting, so a doctor who
// introduces himself as «د وليد مع حضرتك» is no longer scored as never giving his name.
// v65: the Shami branch greeting («صيدليات دواء ترحب بكم … مع حضرتك د …») is a greeting, so it is
// no longer scored as a direct reply with no greeting. No proof, credit or payroll rule changes.
// v66: evaluation only. The customer-name criterion is retired; request registration is read from the
// branch's customer-requests group and applies only to a real promise to provide the item; a greeting
// the pharmacy sent first counts; an ignored «is there an alternative?» is scored; an agreed price is
// a partial order confirmation. No sale proof, staff credit or payroll rule changes.
export const PIPELINE_VERSION = 'sales-intelligence-v66-group-requests-evaluation';

export const ENGINE_VERSIONS = {
  caseSegmentation: 'case-segmentation-v15-caption-priced-offer-continuity',
  historicalClosure: 'historical-closure-v1',
  commercialConfirmation: 'commercial-confirmation-v7-independent-announced-total',
  protocolApplicability: 'protocol-applicability-v1',
  attribution: 'attribution-v13-scoped-name-annotations',
  matching: 'matching-v4-phonetic-invoice-line-display',
  policyEvaluation: 'policy-evaluation-v1',
} as const;

/**
 * Future-proofing placeholder for the branch/identity-mapping version folded into
 * semanticSourceHash (design doc H.0.2's own wording: "future-proofing only" — there is no real
 * branch/identity mapping versioning system yet, so this is a constant until one exists).
 */
export const BRANCH_IDENTITY_MAPPING_VERSION = 'branch-identity-mapping-v2';

