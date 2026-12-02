# MyMuse: guest support chat

Owner request, 2 December 2026: add a chat widget like the salon sites, with an
operator replying in Telegram. Confirmed operator: `@love_manager_msk`.

The public visitor stays on MyMuse, may write without registration and can return
to the conversation through a private, expiring browser session. Public status
shows Telegram fallback until the intended operator has completed bot binding.

## Invariants

- Support threads, participants and Telegram notifications never use profile
  conversations, model assignments or salon tenants.
- A guest reads only their own thread. The raw session token remains in an
  HttpOnly cookie; only its hash is stored in PostgreSQL.
- Only a verified private Telegram identity for the owner-named operator can
  reply. Replies map through stored Telegram notification message IDs.
- Browser retries and Telegram update replays do not create duplicate messages.
  An uncertain outgoing Telegram result is not automatically repeated.
- Existing registration, model messaging, account linking, moderation, analytics,
  payments and source security checks remain in place.

## Scope and implementation

Extend the established dark and gold interface with one accessible floating panel.
Create a separate Nest module and additive `0056_support_chat` migration. Reuse
the single existing `@my_muze_bot` poller through dedicated support handlers, so
there is no second `getUpdates` consumer. Keep existing profile/bot routes intact.

The operator binds through a short-lived link issued only to an authenticated
administrator. A matching Telegram username is required on first binding; ongoing
authorization uses the verified numeric Telegram identity. Until binding,
the widget offers the already-confirmed direct Telegram contact.

## Validation and release

Run the canonical Node22/npm10.9 checks on an isolated PostgreSQL instance; add
tests for guest isolation, origin/rate/size limits, idempotency, operator binding,
reply mapping, forged actors, unavailable transport and frontend network races.
Test the real compiled service with a fake Telegram transport, never real guests.
Inspect desktop/mobile renders with external headless Chrome only, no IAB/CDP.

Before production changes: review the additive SQL, rehearse it against a fresh
schema-only copy, verify an off-server backup, preserve the existing migration
journal and application database permissions. Publish only the checked exact
source revision using the existing trusted operator runtime, with rollback.
Never relax the source guards or automatically admit unknown migrations.

## Remaining external dependency

Initial read-only inspection found the production bot configured and reachable,
but no primary MyMuse user with Telegram username `love_manager_msk` already bound.
The human operator may therefore need to open the prepared binding link once.
This document records the plan, not completed implementation or delivery proof.
