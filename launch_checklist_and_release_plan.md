# LAUNCH CHECKLIST AND RELEASE PLAN
I cannot verify your market, your country's rules or your costs, so treat prices and numbers as starting points to test, not facts.

## 1. TIMELINE (about 6 weeks)
- Week 0, prep: finish bug-fix pass, signed installer, legal pages reviewed, feedback tools on, landing page draft, 3 demo videos recorded.
- Weeks 1-2, closed alpha (5-8 people you trust): fix every P0 and P1. Goal: everyone reaches a finished 1-minute video unaided.
- Weeks 3-4, closed beta (20-30 people): wider hardware mix, real cloud accounts, collect numbers (Section 3). Release a new build weekly.
- Week 5, release candidate: feature freeze, only P0/P1 fixes, final clean-machine install test.
- Week 6, public launch, then a 2-week "launch support" period with daily triage.
Go/no-go gates before launch: first-video success rate at least 80 percent of beta testers, no open P0, installer passes on 3 clean machines, cost estimate within about 20 percent of actual, support inbox and FAQ ready.

## 2. BETA TESTERS
Recruit a mix: 8-10 people with weak PCs (your real audience), 8-10 YouTube/short-video creators, 3-5 technical users, 2-3 non-English speakers. Places to find them: your own social accounts, creator communities, relevant Discord/Telegram/Reddit groups (read each group's rules before posting), friends and classmates.
Give testers: installer link, a one-page quick start, a list of 5 tasks (install and setup, make the sample, make a video from their own script, try one cloud account with a small cap, try one Studio-mode episode), and a feedback form: PC specs, time to first video, where they got stuck, what they expected, what they would pay (if anything), a 1-10 score and "would you recommend it".
Tell testers clearly: it is beta software, cloud generation costs their own provider money, and set a low spending cap.
Numbers to track: install success rate, time to first video, first-video success rate, crash reports per tester, estimate accuracy, top 5 stuck points, repeat use after one week.

## 3. SEVERITY AND RELEASE RULES
P0 fix within 24 hours and re-release; P1 within the week; P2 next release; P3 backlog. Weekly beta build with release notes. Freeze the catalog and capability files per release, but allow signed remote catalog updates for broken links.

## 4. PRICING OPTIONS (choose after beta data)
Your cost structure: cloud generation is paid by users to providers; your own costs are small (website, update hosting, support time, payment fees). That favours:
A. Free core + one-time paid Pro (recommended default). Free: Quick mode, Budget profile, local engines, captions, exports with no watermark. Paid: Studio mode, cloud accounts and cost tools, advanced libraries, priority updates. Pros: low friction, matches how similar tools are sold, simple to support. Cons: piracy risk (see licensing notes in Step 22), one-time revenue must fund years of maintenance.
B. Subscription. Pros: pays for ongoing maintenance of a fast-changing provider landscape. Cons: users already pay providers directly, so a second subscription is a hard sell unless you add hosted value.
C. Completely free with donations or sponsorship. Pros: fastest growth. Cons: unsustainable support load.
Reference point only: the product you studied advertised an early-bird one-time Pro price of $20 for the first 100 buyers rising to $40, and a $99 tier for Windows, Mac, mobile and live updates (the creator's statements in his videos; check his current site). Research three or four competitors' current prices yourself before fixing yours.
Pricing mechanics: early-bird cap, a clear refund window, honest statement that cloud costs are separate, a license key that can move between PCs a limited number of times, free updates for a stated period. Payments: use a platform that handles tax and invoices for you (a "merchant of record" service such as Paddle or Lemon Squeezy, or Gumroad); availability and payouts differ by country, so check which one works for you before building around it.

## 5. PUBLIC MESSAGING
Positioning (draft): "Turn a script into a finished video on an ordinary PC. Local tools when your PC can handle it, cloud AI on your own accounts when it can't. You see the cost before anything is spent."
Say honestly:
- It works on weak PCs by using cloud services for heavy steps; those cost money paid directly to the provider.
- What it makes best (narrated stories, explainers, stylised animation, micro-drama episodes) and what is still limited (long, perfectly consistent live-action films).
- Which features are beta.
Avoid saying: "100 percent free" if cloud steps cost money; "one click makes a full movie"; "guaranteed monetisation on YouTube"; "works on any phone"; any claim of affiliation with, or endorsement by, other products or AI providers; any provider's logo without permission.
Naming and brand: choose an original name, check trademark and domain availability in your target markets, and do not use names of other products or studios (also for style presets).
Content rules page: no real-person likenesses without consent, no copyrighted characters you don't own, voice cloning only with consent, label AI content where platforms require it.
Launch assets: a 60-90 second demo video (paste script -> finished video, with the cost shown), three short clips of results, a landing page (headline, demo, who it is for, how it works in 3 steps, requirements, pricing, FAQ, download button, privacy and terms links), a short founder story, a feature list with honest limits, and a screenshots set in the light and dark themes.
Launch post template: "I built [Name], a desktop app that turns a script into a finished video, even on a weak PC. It uses local models where your hardware allows and cloud AI on your own accounts when it doesn't, and shows the cost before you spend. Free to try; Pro adds [list]. Here's a 60-second demo: [link]. I'm looking for feedback on [3 specific things]."
Where: your YouTube channel and community, short-video platforms, creator groups, Product Hunt-style launch sites, AI tool directories (follow each site's submission rules), forums where your audience already asks about low-end PCs.

## 6. LAUNCH CHECKLIST
Product: signed installer on 3 clean machines; auto-update tested N to N+1; uninstall tested; data folder move tested; first-run and sample project work offline-except-cloud; crash and feedback tools on.
Legal: Terms, Privacy and licences screen reviewed by a lawyer; third-party notices shipped; provider terms checked for your use (some forbid reselling their API access, so keep "bring your own key"); stock/music licences recorded; voice-cloning consent and AI-disclosure flows tested; refund policy written.
Business: payment account verified; license issuing and delivery tested end to end (buy, receive key, activate, move PC); invoices and tax handled by the platform; support email and a public FAQ; a status/roadmap page.
Infrastructure: update server and catalog hosting with a backup; the signing key and licence private key stored offline and backed up; monitoring of catalog link checks (Step 48); a plan for a bad release (pull the update, publish a fixed one, notify users).
Docs: quick start, troubleshooting, cost guide, FAQ, short videos for install, first video, cloud setup.
Marketing: demo video, landing page, 10 social posts scheduled over two weeks, an email list or community channel for announcements, a feedback form link in the app.

## 7. FIRST 30 DAYS AFTER LAUNCH
Daily: read feedback and crash reports, answer every message within 24 hours, publish a short "known issues" list. Weekly: patch release with notes, check provider changes (models retired, prices changed), review numbers (installs, first-video success, refunds, top error codes). Day 30: decide the roadmap from real data. Candidates: auto-publishing, lip-sync, Documentary mode, a mobile companion, Claude integration, more languages.
