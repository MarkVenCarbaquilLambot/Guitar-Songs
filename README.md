# Guitar Songs

## Open and test without a server

Extract the entire ZIP and open `index.html` in Chrome or Edge. Use the person icon at the top right to open **Log in**. Sign in as `SuperAdmin2026` with the default password supplied for the local test. Both **Song and Chord Management** and **User Management** are available. Use **Create account** on the same screen to register a regular user.

Local mode saves accounts, submissions, set lists, and newly published songs in this browser's storage. Use the same browser profile and file location to access them again. Users and changes stay on this device and can be removed by clearing browser storage. The local dashboard is for personal use and testing, as the owner of the browser can modify its stored data.

Use **Song A–Z** for a flat alphabetical list, or **Artist A–Z** to browse alphabetical artist groups. The search field matches both titles and artists in either view. The circular arrows sync the catalog when a published source is configured. Publishing locally updates the current songbook immediately.

## Optional Node server

Install Node.js 22 or newer and run `node server.mjs` from the extracted folder. Open http://127.0.0.1:8000. This uses the server's database, separate from browser-local accounts, and automatically creates the default SuperAdmin on first run.

If you reuse an existing server data folder, its password is preserved. To apply the testing default to that folder, stop the server, run `node server.mjs reset-admin`, and restart. Keep the same `GUITAR_DATA_DIR` if you set one. To set a private replacement password, supply `GUITAR_ADMIN_PASSWORD` to the reset command.

## Test the workflow

1. Open **Log in → Create account**. Enter a username and a password of at least 15 characters. An optional security question and answer can be entered together. Save the generated one-time recovery code. Use the eye icon to check what you typed and the copy icon to copy the recovery code.
2. Log in with the new account. In **Song and Chord Management**, type `Cedar-Lane` to see the existing artist suggestion. Choose it or enter a new artist. Enter a title, key, and a chord sheet. The preview updates as you type. Submit for review.
3. In local mode, log out and sign in as SuperAdmin in the same browser profile. In Node mode you can also use a second browser profile. Approve and publish the submission. Return to the Songbook and search for your song. In Node mode, click the circular arrows to load the published update.
4. Open **Set List Management** to create or rename a set list. Search by title or artist to add songs, use the arrows to set their order, or remove songs from the list.
5. Open a song while signed in and select **Add to set list**. Pick an existing list or create one with the song already added. Refresh the same tab and verify the session still works. To reset a regular user's password, use the one-time recovery code and the security answer if configured. Locked accounts must be unlocked by SuperAdmin before resetting.
6. In local mode, close and reopen the same file to check that your published song and user accounts persist. In Node mode, the hosted account functions require a connection to the server.

Example chord sheet:

    {Verse}
    [G]
    Morning [D/F#]light across the window [Em7]
    [Cadd9]   [G]

A chord on its own line can lead the lyrics or form an instrumental passage. Chords inline anchor to the text that follows. A chord at the end of a line appears after the words.

## Excel imports, appearance, and chord diagrams

Open the **Song and Chord Management** card to open its modal. Under **Import songs from Excel**, download the template and enter one song per row on the first sheet. Each row has **Song Title**, **Original Key**, and **Chord Sheet**. Put the entire sheet in one cell with line breaks. Choose the artist for the workbook or enter a new artist name. Preview the upload, expand a song to see its chord sheet, and submit the valid rows for review. The import accepts up to 100 songs per workbook and skips duplicates or invalid rows without replacing songs. Formulas in the three import columns are skipped.

New submissions record the submitting account and timestamp. Published songs carry uploader attribution. Older songs and submissions may have fields that were never recorded.

Use **Appearance** in the header to choose light or dark mode, an accent color, or a two-color gradient. Open a song and tap a chord symbol for a standard-tuning guitar diagram. **View all chords** opens the diagram collection for the current transposition. Use the inversion selector in an individual chord popup to change the bass note. Some uncommon chord spellings or voicings may lack a playable diagram.

## Deleting accounts or songs

A regular user can delete their own unpublished submissions. SuperAdmin can also delete published songs and remove regular users. Removing a user deletes their submissions, their own set lists, and published songs attributable to the account. Deleted songs are also removed from other users’ set lists. Older published songs with no recoverable uploader attribution can be deleted individually in **Song and Chord Management**.

## Chord library, comments, and chat

**Guitar Chords Diagrams** includes 29 chord types across the four families. Browse example roots or choose a root note, then open a diagram and try its inversions. Dense extended chords may use a reduced voicing.

**Comments** appears at the bottom of each song. Sign in to post and to edit or delete your own comments. **User Management** marks accounts Active if they have a valid session with activity in the last five minutes.

Open **Chat Friends**, send a request by username and have the recipient confirm it. Confirmed friends can start a direct chat or form a named group. Attachments are limited to 512 KB each. Chats show the latest 100 messages. Senders can edit or unsend their own messages. For chat and comments across devices, everyone must connect to the same optional Node server. Local-file mode shares data only within the same browser profile and file location. Browser storage limits apply.

## Excel catalog backup

As SuperAdmin, open **Song Database Backup** and download the workbook. On the sign-in screen, use the upload icon to import that workbook for offline reading. The upload icon beside **Sync** also imports for offline use. These two shortcuts add missing songs locally and skip duplicates. In the SuperAdmin **Song Database Backup** widget, **Upload Excel song database** adds missing songs to the managed catalog and makes them available through sync. Use the catalog workbook exported by that widget, which includes artist and song IDs. For a single artist's three-column Excel sheet, use the existing bulk importer in **Song and Chord Management**. The workbook contains song records and chord sheets, with no accounts, chats, comments, or set lists.

## Guest sets, printing, and chat layout

Signed-out visitors can select **Guest Set List** next to the Song and Artist filters. The lists are saved in the current browser profile and stay separate from signed-in sets. A guest can also add the current song directly to a guest set.

Use the printer icon in a song to print the title, artist, and current sheet. The lyrics icon toggles chords and chord diagrams on or off, including for printing.

In **Chat Friends**, the left panel filters friends by username and lists group chats. Use the add-friend icon to send a request for the typed username, the refresh icon to reload status and messages, and the gear to create a group. A group owner can use the gear in the conversation header to edit its name or picture. Group pictures can be PNG, JPEG, WebP, or GIF, up to 128 KB.

## Alternate chord notation

In a chord sheet or an Excel chord-sheet cell, put multiple chords between angle brackets on their own line. Spaces position the chords over the lyrics on the following line. The question mark next to the song editor and Excel importer shows this example.

    <    G        Bm >
    this is a lyrics

The original `[G]` inline notation also works, and both styles can be used in the same song. The print layout uses two columns and respects the lyrics-only setting.

## Catalog sync

The Node server serves the current catalog at `/songs.json`. Approve a submission in the dashboard, then click **Sync** in the songbook to download the updated catalog. The server works without a GitHub connection.

## MIT App Inventor

For offline playback, upload `index.html`, `style.css`, `app.js`, `account-service.js`, `local-accounts.js`, `accounts.js`, `appearance.js`, `chords.js`, `excel-import.js`, `song-import-template.xlsx`, `favicon.svg`, `community-service.js`, `community-ui.js`, and `catalog-workbook.js` as assets. Set WebViewer HomeUrl to `http://localhost/index.html`. For Sync, configure `publishedCatalogUrl` in `app.js` to the HTTPS published catalog. Add a Web component with `SaveResponse` off and a 15-second timeout.

- On WebViewStringChange, handle `catalog-sync|REQUEST_ID|URL`. Save the request ID and GET your configured catalog URL using the Web component.
- On HTTP 200, set WebViewString to `catalog-result|REQUEST_ID|JSON_RESPONSE`. On failure or timeout, return the same prefix and ID with an empty response. Ignore change events containing `catalog-result|`.

For shared accounts instead of WebViewer-local accounts, set the `guitar-api` meta tag to your HTTPS account server and configure that server to accept the WebViewer page's origin (typically `http://localhost`). Set `GUITAR_WEB_ORIGIN` to the permitted frontend origin or a comma-separated list of origins. Test the installed build in airplane mode and on Wi-Fi. The ZIP supplies the source and bridge, with the App Inventor blocks assembled separately.
