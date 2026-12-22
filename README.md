# La Chat

La Chat is a self-hosted, local-first social networking app built with Node.js and browser-native HTML, CSS, JavaScript, and WebRTC. It has no package dependencies, external APIs, CDNs, hosted assets, or cloud accounts.

## Run it

1. Install Node.js 18 or newer.
2. From this project directory, run:

   ```sh
   npm start
   ```

3. Open **http://localhost:3000** in a modern browser.
4. Create an account. Sign in with your email and password; the local one-time code appears on the next screen (and in the server terminal).

The server creates `data/store.json` on first launch. That file stores accounts, posts, stories, and messages; passwords are stored as salted scrypt hashes, never as plain text. Keep a backup of this file if you want to preserve local data. Do not expose this development server directly to the public internet.

Set `PORT` to use another port, for example `PORT=8080 npm start`.

## Project files

```text
.
├── app.js          Browser app, UI, local assistant, polling and WebRTC client
├── call-crypto-worker.js  AES-GCM encoded-media frame transforms
├── data/           Created on first launch; persistent JSON store
├── index.html      App shell and interactive loading screen
├── package.json    Dependency-free run script
├── server.js       Static server, authentication and local API
└── styles.css      Themes, responsive UI, 3D effects and animation
```

## Included features

- Sign-up, password login, log-out, password reset, and login verification codes. Codes are mixed-case-safe six-character alphanumeric strings, expire after five minutes, and allow at most five attempts.
- Profile editing, local image avatars, four themes (Dark, Light, Bubble, Slick), and saved accent colors.
- Mutual friends with add/remove controls, a dedicated Friends page, and a rounded right-side profile hub with an animated 3D mascot.
- Permanent account deletion with password and typed confirmation; removes account-owned content and references, relationships, sessions, codes, messages, and pending call signals from the local store.
- Newest-first text/image feed with likes, comments, reposts, and share links; 24-hour stories with named profile highlights; image-based full-screen Instants.
- Direct and group chat between accounts on this server (messages refresh every 2.5 seconds). Text messages are stored as plaintext in this demo; only live-call media frames are end-to-end encrypted.
- Audio/video call setup with native WebRTC and an HTTP polling signalling mailbox. Calls need microphone/camera permission. There is no STUN/TURN relay; browsers need a direct network path to each other. Camera/microphone access works on `localhost` or a secure HTTPS origin.
- Direct and group chats (up to six participants), with group audio and video calls. Call audio/video frames are encrypted in the browser with AES-GCM using WebRTC encoded-frame transforms; a random call key is exchanged only over WebRTC's DTLS-protected data channel. Browsers without `RTCRtpScriptTransform` fail closed and cannot start a call. Participants need direct network reachability because there is no STUN/TURN relay.
- Avatar Studio lets users upload, crop, zoom, rotate, and reposition a square avatar; the saved image is reused across profiles, stories, posts, and friend lists.
- Cursor-reactive 3D mascot, tilt/press button effects, and an interactive rotatable loading mark.
- SH (Strad Helper), a small rule-based helper for La Chat how-to questions. It runs locally and can answer a fixed set of common app questions; it is not a general language model, cannot browse, and cannot perform account actions.

## Local simulations and production swaps

- **Email:** `server.js` has a distinct `localSender.sendCode()` adapter. It logs codes and returns the code to this local demo so the UI can display it. Replace this adapter with a real SMTP or transactional-mail implementation and remove the code from API responses before production; also add appropriate mail sending rate limits.
- **Storage and sessions:** The JSON file and in-memory sessions are intentionally simple for a single local instance. A production deployment should use a transactional database, durable/rotating sessions, HTTPS, rate limiting, backups, and operational monitoring.
- **Calls:** Signalling and chat are local to this server. Production calls across restrictive networks require a properly configured STUN/TURN service, and remote camera access requires HTTPS. No video/audio is recorded or stored.
- **Call security limits:** The signaling server relays SDP, ICE candidates, participant IDs, and call timing; it does not receive the media AES key or decrypted media. This local app has not had a formal cryptographic audit and does not provide verified identity keys or protection from a malicious server that alters SDP or serves modified application code. Only call media is client-side encrypted here; chat text remains in the local JSON store as plaintext. Do not treat this demo as a guarantee against data breaches or use it for sensitive calls without an audited, authenticated key-verification design.
- **Group calls:** Group calls use a full peer mesh capped at six total participants. Connection quality and reachability depend on the participants' browsers and networks. There is no SFU, relay service, or TURN server.
- **Media:** Images are stored as data URLs in the JSON file. Large-scale production use should move media to managed object storage with access controls.
- **AI:** SH uses deterministic local rules only. A smarter assistant would require a separately deployed local model or an external model service; neither is included or contacted here.

This is a runnable local demonstration, not a hardened public social network. Treat the local store and one-time codes as private.
