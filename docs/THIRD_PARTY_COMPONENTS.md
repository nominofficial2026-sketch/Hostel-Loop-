# Third-party UI components and libraries

Installed as source from their official registries (themed through props and CSS variables, motion kept as designed). Vendored folders are excluded from lint so upstream diffs stay clean.

## React Bits — `components/reactbits/` (MIT + Commons Clause: do not resell the components themselves)

| Component | Where it is used |
| --- | --- |
| TechText | Sign-in wordmark (assembles, dashed outlines under the cursor) |
| BlurText | Sign-in card copy, dashboard greeting, setup wizard title, footer line |
| CodeSlots | PIN entry (sign-in, lock screen, change PIN) |
| Counter, CountUp | 12-hour clock; dashboard figures |
| BellToggle | Alerts button (header, tablet and desktop) |
| SwipeRow | Swipe an alert to mark it done (reviewers) |
| SquishSwitch | Dark mode (header menu); yes/no branch settings |
| SpringCheck | Parcel hand-over selection; permission lists |
| RubberSegment | Every tab switcher (`Segmented`) |
| GlideSelect | Staff picker (hand to staff); laundry round picker |
| FoldSend | Send to parcel room; give to staff |
| SlideCommit | Hand parcels to a student |
| HoldButton | Close a laundry round; Go live |
| FuseButton | Mark lost clothes found (4-second undo) |
| KeyReveal | Temporary PIN for new or reset staff |
| StatusMark | Sync status in the header |

## Swishy — `components/swishy/`, `lib/swishy-motion/` (Swishy Template Licence v1: free in your own products; do not redistribute as a template pack)

| Scene | Where it is used |
| --- | --- |
| January | Dashboard "This month" calendar (real month, today highlighted, app fonts, no Google Fonts request) |

The blue pixel patches on the sign-in page and the opening curtain are drawn by `components/brand/BlobField.tsx` and `BlobCurtain.tsx` (original canvas code in the style of Swishy "Text + blob"; the scene itself is not used).

## coss ui (formerly Origin UI) — MIT

Dialog, Sheet, Toast, Button, Scroll Area, Spinner (`components/ui/`), built on Base UI.

## Libraries

| Library | Use | Licence |
| --- | --- | --- |
| Tesseract.js | Reads parcel label text on the device (English); language data fetched by the browser on first use | Apache-2.0 |
| Hugeicons (free) | Icons inside React Bits components | MIT |
| lucide-react | App icons | ISC |
| motion | Layer sheets, drag, layout animation | MIT |

Notes:

- `prefers-reduced-motion` turns animation off (boot splash, blobs, sequences, layers jump to their end state).
- QR or barcode scanning is not required; label text is read instead.
