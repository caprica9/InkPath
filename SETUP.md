# InkPath — Browser-Only Setup Guide

No terminal or PowerShell needed. Everything runs through the GitHub, Netlify, and Firebase websites.

## 1. Upload to GitHub
1. Sign in at **github.com** and click **New repository**.
2. Name it `inkpath` (set it to **Private** if you want the code private) and click **Create repository**.
3. Click **uploading an existing file**.
4. Unzip `inkpath-app.zip` and drag all files and the `netlify` folder into the GitHub upload area.
5. Click **Commit changes**.

## 2. Deploy on Netlify
1. Sign in at **app.netlify.com** and click **Add new site → Import an existing project**.
2. Choose **GitHub** and select your `inkpath` repository.
3. Leave the build settings blank (they are already inside `netlify.toml`) and click **Deploy site**.
4. Once deployed, go to **Site configuration → Environment variables** (Keys & secrets).
5. Add a variable named `GEMINI_API_KEY` with your Google AI Studio Gemini API key.
6. Go to **Deploys → Trigger deploy → Deploy site** so the function picks up your key.

## 3. Connect Firebase (Optional — Cloud Sync Across Phone & PC)
Without Firebase, InkPath still saves entries locally in your browser. To sync across devices and store real photos/videos/audio:
1. Open **console.firebase.google.com** and click **Add project** (name it `inkpath`).
2. Enable **Authentication → Sign-in method → Google**.
3. Enable **Firestore Database** (start in test mode, then restrict to your email/UID).
4. Enable **Storage** for real photos, videos, audio notes, and sketch images.
5. In **Project Settings → General**, register a **Web app (`</>`)** and copy the `firebaseConfig` object.
6. On GitHub, open `config.js`, click the pencil (**Edit**), paste those values inside `firebase: { ... }`, and click **Commit changes**. Netlify automatically redeploys.

## 4. Install on Your Phone
- **Android (Chrome):** Open your Netlify URL → menu (`⋮`) → **Add to Home screen / Install app**.
- **iPhone (Safari):** Open your Netlify URL → Share icon → **Add to Home Screen**.

## Social Media Export
Open any entry and tap **Share** to generate a crisp PNG in **Story 9:16**, **Portrait 4:5**, or **Square 1:1** format, complete with your chosen sketch theme and real-photo polaroid overlay.
