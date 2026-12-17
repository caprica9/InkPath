# InkPath — Vercel Browser-Only Setup Guide

No terminal or PowerShell needed.

## 1. Upload to GitHub
1. Sign in at **github.com** and create a new repository named `inkpath` (Private or Public).
2. Click **uploading an existing file**.
3. Unzip `inkpath-vercel-v5.zip` and drag **everything inside it** (including `index.html`, `app.js`, `styles.css`, `config.js`, `sw.js`, `api`, and `assets`) into GitHub.
4. Click **Commit changes**.

## 2. Deploy on Vercel
1. Sign in at **vercel.com** with GitHub.
2. Click **Add New → Project** and select your `inkpath` repo.
3. Open **Environment Variables**, add `GEMINI_API_KEY` with your Gemini API key.
4. Click **Deploy**.

## 3. Authorize Domain in Firebase
1. Open **console.firebase.google.com** → `inkpath-89b6b`.
2. Go to **Authentication → Settings → Authorized domains → Add domain**.
3. Paste your new Vercel domain (e.g., `inkpath.vercel.app`) — **do not** include `https://`.
4. Open your new Vercel URL on your phone, tap **Sign in**, and all your existing Firestore entries load automatically!
