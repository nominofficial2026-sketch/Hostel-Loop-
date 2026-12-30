# Hostel Loop — phone app

This folder is the **phone version of Hostel Loop**, for Gurukul hostel staff who work with a phone in one hand and a parcel or a laundry bag in the other. It was requested by the project owner as its own section, so the phone design can be judged and improved without touching the tablet and desktop screens.

**Status (30 Dec 2026): first version, waiting for the owner's review.** Once approved, the same look may be carried over to tablet and desktop.

## Try it

```bash
npm ci
npm run dev:demo        # sample data; sign-in details in .data/DEMO-CREDENTIALS.txt
```

Open <http://localhost:3000/m> and make the window phone-sized, or use `npm run dev:lan` and open the printed address with `/m` at the end on a real phone.

## It is not a second app

It runs inside the same project and uses the same sign-in, permissions, offline saving, Google Sheets records and translations. Only the screens differ, so there is one set of rules to maintain. It reaches phones the way already decided: a Play Store app that wraps the web address, and "Add to Home Screen" on iPhone (`docs/PLAY-STORE.md`).

| Address | Screen | Where the code is |
| --- | --- | --- |
| `/m/sign-in` | The shared opening and sign-in box | `components/features/sign-in/SignIn.tsx` |
| `/m/home` | Progress arc, Start work, laundry and parcel cards, work list | `mobile/screens/MobileHome.tsx` |
| `/m/parcels` | Groups with counts, find, parcel cards | `mobile/screens/MobileParcels.tsx` |
| `/m/parcels/…` | Photo first, then details; one action at the bottom | `mobile/screens/MobileParcelDetail.tsx` |
| `/m/laundry`, `/m/register`, `/m/collect` | The existing, tested work screens inside the phone frame | `components/features/` |
| `/m/profile` | Name, picture, colours, PIN, devices | `components/features/account/` |

Shared with tablet and desktop, so a change shows everywhere: the sign-in box (`components/features/sign-in/SignInCard.tsx`), the logo and opening (`components/brand/Logo.tsx`, `BlobCurtain.tsx`), the loading screen (`components/ui/Loading.tsx`), everything on Home (`components/features/home/`), the language picker (`components/ui/LanguagePicker.tsx`) and the main button (`components/ui/ContinueButton.tsx`).

Phone-only pieces (`mobile/components/`): `MobileShell` (bottom bar and "More"), `parts` (top bar, rise-in).

## Design rules

- **Same system as the rest of Hostel Loop:** Oswald titles, Geist text, warm grey, ink, and one accent (blue `#0400ff` unless the person picks another theme). Colours come from `app/globals.css`; do not add new ones here.
- **Text on blue is white, never black** (black on this blue is unreadable, see the audit).
- **Small, calm text:** titles 17–28px, normal text 13–15px, labels 11–12.5px. **Every control at least 40px, the main button 72px or more.**
- **A step that branches opens as a layer from the button that was tapped** (`LayerSheet`), with a back arrow. No long scrolling forms.
- **One main action per screen.**
- **All text in English, Kannada and Hindi** (`lib/shared/i18n.ts`, keys starting `m.`).
- People who switch on "reduce motion" get the finished screens straight away.

## Known gaps

- "More" and "Send & receive" still open the tablet/desktop pages in their phone layout.
- Kannada and Hindi wording has not been checked by a native speaker.
- Not yet tried on a real phone: camera tracking, label reading, and smoothness of the blob.
