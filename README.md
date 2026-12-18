# 📸 Pawiwahan Disposable Camera for Next.js App Router

A vintage disposable camera web component tailored for wedding invitations. Guests can snap live photos with front/back camera switching, receive an authentic camera flash effect, stamp a subtle Javanese watermark in the corner, and stream the raw uncompressed photo directly to Google Drive and Supabase.

## ✨ Features
- **Frontend Camera Component (`components/DisposableCamera.tsx`)**:
  - `navigator.mediaDevices.getUserMedia` integration with high-resolution constraints.
  - Front/Back camera toggle button (`facingMode: 'user' | 'environment'`).
  - Automatic horizontal mirror flip for selfie (front) mode.
  - Live viewfinder with classic disposable camera frame counter.
  - HTML5 Canvas capture with **Javanese-style watermark** (Aksara Jawa `ꦥꦮꦶꦮꦲꦤ꧀` + couple names/date) rendered at low opacity (`0.45`).
  - High-fidelity extraction as raw `Blob` with `1.0` quality (no lossy compression degradation).
  - Multi-part `FormData` transmission containing `photo` and `guest_id`.

- **Backend API Route (`app/api/upload-drive/route.ts`)**:
  - Next.js App Router Node.js runtime.
  - Streams file directly to Google Drive via Google Service Account authentication (`googleapis`).
  - Automatically sets Google Drive file permissions to public view (`role: 'reader'`, `type: 'anyone'`).
  - Retrieves `webViewLink` and persists it alongside `guest_id` into the Supabase `disposable_photos` table via `@supabase/supabase-js`.

---

## 🚀 Quick Start

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env.local`:
```bash
cp .env.example .env.local
```
Fill in your Google Cloud and Supabase credentials.

### 3. Setup Supabase
Run the queries from [`supabase-schema.sql`](./supabase-schema.sql) in your Supabase project's SQL Editor.

### 4. Share Google Drive Folder
Share the target Google Drive folder with your Google Service Account email (`xxx@xxx.iam.gserviceaccount.com`) with the **Editor** role.

### 5. Start the Development Server
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser.
