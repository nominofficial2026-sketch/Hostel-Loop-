# Design audit — 30 Dec 2026

Measured from the code, not judged by eye. This is the baseline the phone app is built on.

## Contrast (needs 4.5 for text)

| Pair | Measured | Result |
| --- | --- | --- |
| Ink on canvas | 13.25 | Pass |
| White on blue | 8.57 | Pass |
| Blue on canvas | 6.74 | Pass |
| Warning / danger / success on card | 5.35 / 5.89 / 5.13 | Pass |
| Quiet grey on canvas | 4.34 | **Failed, fixed** (62% → 72% ink) |
| Faint grey on canvas | 2.50 | **Failed, fixed** (42% → 65% ink); it carried real text in 22 places |
| Ink on blue | 1.97 | **Fails.** Rule: text on blue is white. On tablet/desktop sign-in, a patch drifting behind the black wordmark still causes this. |
| White on each of the six theme colours | 6.54 or more (light), 4.49 or more (dark) | Pass (blue in dark mode sits on the limit) |

## Consistency

| Item | Found | Verdict |
| --- | --- | --- |
| Text sizes in use | 25 | Too many. The phone app uses fewer; the older screens still need trimming. |
| Corner sizes | 12 | 9.5px and full pills dominate; the rest should shrink to three |
| Text under 12px | 10 places | Status labels raised to 12px; a few small labels remain |
| Labels in English only on worker screens | 53 | **Open.** Kannada and Hindi readers still meet English on laundry and parcel screens |
| Browser pop-up boxes | 0 | Fixed: replaced by the app's own cards |

## Fixed during the audit

- **Kannada and Hindi headings were torn apart** (dotted circles) by the letter-by-letter animation, on every device. Such text is now animated by whole words only.
- The "Alerts" button and the hold-to-confirm label were permanently blurred.
- The tab highlight was measured while the page was still moving, so it came out too small, and could cover every option.
- "Sign out" was cut off on landscape tablets.
- The dashboard was 8px wider than a phone screen.
- Page titles were squeezed beside their buttons on portrait tablets.
- Parcels without a photo showed a broken image.
