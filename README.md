# Guitar Songs

## Quick offline check

Extract the ZIP and open `index.html`. Search for **Cedar Lane**, open **Morning Light**, and try transpose, auto-scroll, and the recommendation at the end. The header has a light/dark toggle. The account features use the server below.

## Run the account-enabled version locally

Install Node.js 22 or newer. No npm install is needed. Open a terminal in the extracted folder.

Windows PowerShell:

    $env:GUITAR_ADMIN_PASSWORD = Read-Host 'Enter your SuperAdmin password' -MaskInput
    node server.mjs init-admin
    Remove-Item Env:GUITAR_ADMIN_PASSWORD
    node server.mjs

On macOS or Linux with Bash:

    read -rsp 'Enter your SuperAdmin password: ' GUITAR_ADMIN_PASSWORD; echo
    export GUITAR_ADMIN_PASSWORD
    node server.mjs init-admin
    unset GUITAR_ADMIN_PASSWORD
    node server.mjs

For local testing, enter the SuperAdmin password you supplied when requesting this update. The username is `SuperAdmin2026`. The package contains no default plaintext password. Initialization saves a salted password hash in private server storage. Once started, open http://127.0.0.1:8000.

If you are upgrading a v2 installation, stop the previous server, back up its private data folder, and run these commands from the new folder while pointing `GUITAR_DATA_DIR` at the original folder (or restoring the backup locally). Substitute `node server.mjs reset-admin` for `init-admin`. This preserves accounts, submissions, and the catalog while changing the SuperAdmin login. The same server-only command rotates the password later. For a GitHub-managed deployment, supply `GUITAR_ADMIN_PASSWORD` through a private GitHub Actions environment secret and have your deployment run `reset-admin` against the persistent server data while the app is stopped. Keep the secret value out of committed files. Use a different password before public deployment.

The server creates a private `.guitar-data` directory in the working folder. Keep it outside your GitHub repository and away from static hosting. Stop the server before backing up that folder. Use one server process per data directory. Sessions expire after eight hours and are cleared by a server restart.

## Test the workflow

1. Open **Log in** and verify **Create account** is disabled. Sign in as `SuperAdmin2026`, open **General Settings**, and enter a public repository as `owner/repository` and its branch, such as `main`. The branch needs this project's `songs.json` at its root. Select **Connect and verify GitHub**. After the status confirms the connection, log out and open **Create account**. The **Show/Hide** buttons let you verify what you typed. Enter a username and a password of at least 15 characters. The security question and answer are optional and entered together. Save the generated one-time recovery code.
2. Log in with the new account. In **Song and Chord Management**, type `Cedar-Lane` to see the existing artist suggestion. Choose it or enter a new artist. Enter a title, key, and a chord sheet. The preview updates as you type. Submit for review.
3. Use a second browser profile or private window for SuperAdmin. Sign in with the configured SuperAdmin password. Approve and publish the submission. Back in the Songbook, press **Sync** and search for your song. The local server publishes approved updates to its own `/songs.json` immediately.
4. In **User Management**, check **Is locked?** and save. The user's old session is revoked. From the user's log-in page, choose **Request recovery**, enter the recovery code and the security answer if set, and save the receipt. An invalid request looks the same to the public form but stays out of the review queue.
5. In the SuperAdmin dashboard, reopen User Management, approve the verified request, then uncheck **Is locked?** and save. The user can now use their existing password or **Reset password** with the approved receipt. The reset issues a new recovery code. Pending requests expire after seven days and approved receipts expire after 24 hours.
6. For an offline reload test, sync in Chrome or Edge, confirm the service worker is active in DevTools, enable offline mode, and reload the same URL. The cached songbook remains available while the account functions need network access.

Example chord sheet:

    {Verse}
    [G]
    Morning [D/F#]light across the window [Em7]
    [Cadd9]   [G]

A chord on its own line can lead the lyrics or form an instrumental passage. Chords inline anchor to the text that follows. A chord at the end of a line appears after the words.

## GitHub Pages and a hosted account server

Publish `index.html`, `style.css`, `app.js`, `accounts.js`, `songs.json`, and `sw.js` on GitHub Pages. The Pages site can serve the songbook independently. To connect accounts, deploy `server.mjs` with its companion files and a persistent private data directory on a Node hosting service. Use HTTPS, set `GUITAR_WEB_ORIGIN` to your exact Pages origin such as `https://username.github.io`, and enter the HTTPS backend origin in the `guitar-api` meta tag in `index.html`. Configure `GUITAR_HOST` and `PORT` for your hosting setup.

The settings check downloads and validates the public catalog. It records the last successful check. A failed recheck keeps any previous verified connection. Use **Disconnect GitHub** to close new registrations while allowing existing users to sign in. The check does not grant write access or push files to GitHub.

By default the Pages songbook syncs its neighboring `songs.json`. To deliver approved changes to GitHub Pages, download the backend's public `/songs.json`, replace the repository's `songs.json`, then push. Alternatively, point `publishedCatalogUrl` in `app.js` to the hosted backend's `/songs.json` so browser Sync reads the shared catalog directly. Publicly deploy only after staging tests and configuring security, backups, and reverse-proxy request limits for your hosting setup. The included server is designed for local testing and a single process.

## MIT App Inventor

For offline playback, upload `index.html`, `style.css`, `app.js`, and `accounts.js` as assets. Set WebViewer HomeUrl to `http://localhost/index.html`. For Sync, configure `publishedCatalogUrl` in `app.js` to the HTTPS published catalog. Add a Web component with `SaveResponse` off and a 15-second timeout.

- On WebViewStringChange, handle `catalog-sync|REQUEST_ID|URL`. Save the request ID and GET your configured catalog URL using the Web component.
- On HTTP 200, set WebViewString to `catalog-result|REQUEST_ID|JSON_RESPONSE`. On failure or timeout, return the same prefix and ID with an empty response. Ignore change events containing `catalog-result|`.

For the account screens in WebViewer, set the `guitar-api` meta tag to your HTTPS account server and configure that server to accept the WebViewer page's origin (typically `http://localhost`). Use a comma-separated list in `GUITAR_WEB_ORIGIN` if the backend serves both GitHub Pages and the WebViewer. Test the installed build in airplane mode and on Wi-Fi. The ZIP supplies the source and bridge, with the App Inventor blocks assembled separately.
