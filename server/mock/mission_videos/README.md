# Explore mock videos

Place MP4 videos directly in this directory, one video per file. Filenames are used as display titles. Example: `arm-flow.mp4`.
The development server exposes these files in the Explore feed after it is started (restart the server if needed). Videos are local mock references, not uploaded community posts. Avoid committing video files.

### Explore titles, creators and keyword search

Optionally add `metadata.json` next to the MP4 files. Keys must match the complete
video filename. Videos without metadata retain their filename-based title.
Creator names and tags are never fabricated by the app.

```json
{
  "my_practice.mp4": {
    "title": "Hot shot cover practice",
    "creator": "dancer_name",
    "tags": ["Locking", "Waacking"]
  }
}
```

Explore searches titles, creators and tags. Share opens the device share sheet
with this server's video URL; development URLs are accessible only to people
who can reach the same server.
