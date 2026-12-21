# SoundWave

A self-hosted music discovery player. Public Audius tracks are fetched on demand using the official API, with search, paginated results, artwork and direct playback. No third-party recordings are downloaded or stored. Restricted tracks are excluded and provider playback restrictions are respected. Commercial releases are not guaranteed to be available; Spotify search is an external link only. There is no claim that 100,000 tracks have been imported or verified.

Run `npm start` (Node 20+). Open http://localhost:3000. Optionally set `AUDIUS_API_KEY` for API request limits. Set `ADMIN_PASSWORD` to enable authorized uploads and `DATA_DIR` to a persistent storage directory. Upload only recordings you have rights to host. Local playlists and likes are saved in the browser. The player supports expanded, draggable floating and browser fullscreen modes.
