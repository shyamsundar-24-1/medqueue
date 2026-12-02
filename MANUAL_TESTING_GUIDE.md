# CareConnect — End-to-End Manual Testing & QA Guide

Use this checklist to verify the full multi-role CareConnect flow, edge cases, database rules, and responsive UI in a live browser + Supabase environment.

---

## 0. Prerequisites

### A. Supabase SQL Migrations
Ensure all migrations in `supabase/migrations/` (especially the latest ones below) have been executed in order in the **Supabase SQL Editor**:

- [ ] `20261202000024_enforce_verified_clinic_booking.sql` (verified clinic visibility in `search_verified_doctors`, `create_slot_hold`, `generate_slots_from_rules`, primary-only specialty filter, rule deletion slot cleanup)
- [ ] `20261202000025_cross_clinic_conflict_and_parallel_queue.sql` (`availability_rules` cross-clinic overlap trigger, same-clinic parallel Regular + Priority support, daily sequential token generation)
- [ ] `20261202000026_enforce_accepted_receptionist_rls.sql` (strictly blocks pending/rejected/removed receptionists from `appointments` RLS)

### B. Automated Checks (Run Locally)
- [ ] `npm run build` (`tsc -b && vite build`) passes with exit code `0`
- [ ] `npm run lint` (`oxlint`) finishes with `0` errors
- [ ] `npm run test:unit` (`tsx tests/unit-smoke.tsx`) passes (`8 passed, 0 failed`)
- [ ] `npm test` (`tsx tests/runner.ts`) passes against live Supabase with network access

---

## 1. Doctor Registration & Admin Verification

1. Open `/for-doctors`.
2. Fill basic details (Title, First Name, Last Name, 10-digit Mobile, Email, Password, Reg Number, Council, Year, Experience, Regular Fee, Priority Fee).
3. Under **Profile Photo (Optional)**:
   - [ ] Verify the form can be submitted **without** uploading a photo (optional).
   - [ ] Optionally upload an image (JPG/PNG/WebP under 5 MB) and verify thumbnail preview + **Remove** button work.
4. Under **Specialties**:
   - [ ] Select a **Primary Specialty** and click **+ Add** → verify it appears as a chip with a **Primary** badge.
   - [ ] Verify the **Additional Specialty (Optional)** dropdown stays independent (does not auto-jump when changing Primary Specialty).
   - [ ] Optionally add 1 or more **Additional Specialties**.
5. Under **Qualifications & Degrees**:
   - [ ] Add at least 1 degree (`Degree`, `Medical College / University`, `Year`).
6. Toggle **Offers Sunday Care** and **Offers After-Hours** checkboxes as desired, then submit.
7. Verify post-registration state:
   - [ ] Doctor lands in `/doctor` and sees **Verification Pending** lock on scheduling (`/doctor/schedule`).
   - [ ] Doctor does **not** appear on `/` (Landing Page) or `/doctors` (Find a Doctor).
8. Sign in as **Admin** (`/admin`):
   - [ ] Verify doctor appears under **Doctor Offline Verification & Approvals** (Pending) with their specialty and qualification details.
   - [ ] Click **Approve** → verify floating toast confirms approval and doctor receives an in-app notification.

---

## 2. Clinic Creation, Multi-Clinic Linking & Clinic Verification

1. Sign in as verified **Doctor A** and open `/doctor/clinics` (**My Clinic**).
2. **Create Own Clinic (`Clinic 1`)**:
   - [ ] Click **+ Add / Link Clinic**, create `Clinic 1` → verify it starts as `Pending Admin Verification`.
   - [ ] Confirm `Doctor A` still **does NOT appear** on `/` or `/doctors` and cannot generate slots for `Clinic 1` yet (because Doctor A has 0 verified clinics).
3. **Admin Verifies Clinic**:
   - [ ] Sign in as **Admin** (`/admin`) → open **Clinic Offline Verification & Approvals** → approve `Clinic 1`.
   - [ ] Verify `Clinic 1` now shows **Verified** in `/doctor/clinics`, and **Staff Invite Code** is visible.
4. **Associated Clinic Linking (`Clinic 2`)**:
   - [ ] As **Doctor A**, link an existing verified clinic owned by another doctor (`Clinic 2`).
   - [ ] Confirm `Clinic 2` shows under **Associated Clinics** as `Awaiting Owner Approval`.
   - [ ] Approve the link either as `Clinic 2`'s owner (in `/doctor/clinics` or `/doctor/schedule`) **or** as Admin under **Pending Clinic-Doctor Join Requests**.
   - [ ] Verify `Clinic 2` owner sees Doctor A labeled as **Practicing Doctor** (not "Visiting Doctor").

---

## 3. Top-Level Clinic Switcher, Scheduling Rules & Slot Generation

1. Sign in as **Doctor A** and open `/doctor/schedule` (**Availability & Priority Slots**).
2. **Clinic Switcher**:
   - [ ] Verify **Managing Schedule & Slots For** lists **Your Clinic** (`Clinic 1`) first, followed by **Associated Clinic** (`Clinic 2`).
   - [ ] Click between `Clinic 1` and `Clinic 2` and confirm the active rules, slot generation target, leaves, and upcoming slots update to match the selected clinic.
3. **Parallel Regular + Priority Rules (Same Clinic)**:
   - [ ] Select `Clinic 1` → add `Monday 10:00–13:00` **Regular OPD**.
   - [ ] Add `Monday 10:00–13:00` **Priority Reserved** at `Clinic 1` → verify **allowed**.
   - [ ] Try adding another overlapping `Monday 12:00–14:00` **Regular OPD** at `Clinic 1` → verify **blocked** with a floating top-right toast error.
4. **Cross-Clinic Overlap Protection**:
   - [ ] Switch to `Clinic 2` → try adding `Monday 11:00–12:00` **Regular OPD**.
   - [ ] Verify **blocked** with a floating toast error naming `Clinic 1` and the conflicting time window.
   - [ ] Add a non-overlapping rule at `Clinic 2` (e.g., `Monday 16:00–19:00`) → verify **saved**.
5. **Slot Generation & Rule Deletion Cleanup**:
   - [ ] Generate slots for `Clinic 1` for a future date range (`From Date` → `To Date`) → verify toast confirms slot creation count.
   - [ ] Delete a rule that only has unbooked future slots → verify those future unbooked slots are automatically removed (while any booked appointment slot stays intact).

---

## 4. Receptionist Onboarding, Access Lock & Approval

1. Copy the **Staff Invite Code** from `/doctor/clinics` (`Clinic 1`).
2. Open `/staff-join` in a fresh session and register **Receptionist R** using the invite code.
3. **Verify Pending Lock (Before Approval)**:
   - [ ] Open `/receptionist`, `/receptionist/slots`, and `/receptionist/schedule` → all tabs must display **Awaiting Clinic Owner Approval** with **zero** access to clinic patients, appointments, doctors, rules, or slot controls.
   - [ ] If R is already approved at `Clinic X` and pending at `Clinic 1`, confirm `Clinic 1` does **not** appear in the clinic dropdown and only shows the `Pending clinic owner approval` banner.
   - [ ] If `Clinic 1` is approved for R before Admin verifies `Clinic 1`, confirm **Slots & Capacity** disables **Generate Slots** with an Admin-verification notice.
4. **Approve Receptionist**:
   - [ ] Approve Receptionist R either as `Clinic 1` owner (`/doctor/clinics`) **or** as Admin (`/admin` under **Pending Receptionist-Clinic Join Requests**).
5. **Verify Receptionist Access (After Approval)**:
   - [ ] Refresh `/receptionist` → confirm R can view **Live Queue & Bookings**, generate/block/unblock slots under **Slots & Capacity**, and view read-only doctor schedule under **Doctor Info & Schedule** for `Clinic 1` only.

---

## 5. Patient Discovery, Redirection, Booking & Priority Queue

1. **First-Time Patient Redirection**:
   - [ ] Register a brand-new **Patient P** via the **Sign In / Register** modal.
   - [ ] Verify Patient P (with `0` appointments) is redirected directly to `/doctors` (**Find a Doctor**), **not** `/patient`.
2. **Discovery, Specialty Filter & View Profile**:
   - [ ] Confirm Doctor A now appears on `/` (Landing Page) and `/doctors` because they have at least 1 verified clinic.
   - [ ] Filter by Doctor A's **Primary Specialty** → Doctor A appears. Filter by Doctor A's **Secondary Specialty** → Doctor A does **not** match (primary-only filter).
   - [ ] Open Doctor A's **View Profile** (`/doctors/:id`):
     - Verify both Primary Specialty and all Secondary Specialties appear.
     - Verify **Daily Cap / Sunday Open / Mon–Sat** footer and **Practicing Clinics** summary box are removed, and `(Asia/Kolkata IST)` text is absent.
     - Verify slot button fees match each tier (`Regular`, `Priority`, `Sunday +₹200`, `After-Hours +₹300`).
3. **Booking, Daily Sequential Tokens & URL Persistence**:
   - [ ] Book 1 `Regular` slot and 1 `Priority` slot at `Clinic 1` → verify sequential daily tokens (`REG-001`, `PRIO-001` — booking a second Regular slot on the same day produces `REG-002`).
   - [ ] Complete booking and open `/patient/appointment-detail?id=<uuid>` → refresh browser page (`F5`) and use Back/Forward navigation to confirm appointment detail persists cleanly.
4. **Returning Patient Login Redirect**:
   - [ ] Sign out as Patient P, then sign back in → verify P (now having ≥1 appointment) redirects straight to `/patient` (**Patient Dashboard**).
5. **Live Queue Order & Cancellation**:
   - [ ] Sign in as **Receptionist R** (or **Doctor A**) → open `/receptionist` (or `/doctor`).
   - [ ] Click **Check In** on `REG-001` first, then **Check In** on `PRIO-001`.
   - [ ] Verify `PRIO-001` moves ahead of `REG-001` in Today's Queue and appears in the **Spotlight** card (`Next Patient Checked In`).
   - [ ] Progress `PRIO-001` through **Start Consult** → **Complete Consult**, then `REG-001`.
   - [ ] Cancel an upcoming confirmed booking from `/patient/appointment-detail?id=...` → confirm status becomes `cancelled_by_patient` and the slot's booked count decrements / becomes available again.

---

## 6. UI, Mobile Viewport, Dark Mode & Toast Checks

- [ ] **Mobile Navbar (< 768px)**: Verify `For Doctors` and `Staff Join` collapse into the hamburger menu and `Sign In` shows the compact label on narrow screens.
- [ ] **Mobile Portal Height**: Open any portal view on mobile/DevTools device mode and verify `h-dvh` fills the dynamic viewport cleanly without clipped bottom items.
- [ ] **Scroll-to-Top**: Navigate between pages and confirm scroll resets to `(0, 0)`.
- [ ] **Floating Toasts**: Trigger both a validation error (e.g., overlapping rule) and a success action (e.g., save profile) while scrolled down and confirm top-right toast pops up and dismisses via `×` or timer.
- [ ] **Dark Mode**: Toggle dark mode (`PortalShell`) and check amber/teal/rose/sky/slate cards, badges, and text contrast across dashboards.
