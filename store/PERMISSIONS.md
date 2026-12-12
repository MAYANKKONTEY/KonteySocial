# Permission justifications (paste into the "Privacy practices" tab)

| Permission | Justification |
|---|---|
| `host_permissions: https://www.instagram.com/*` | The extension's panel runs on instagram.com and publishes the user's own posts through the logged-in session. |
| `host_permissions: https://*.cdninstagram.com/*`, `https://*.fbcdn.net/*` | Instagram serves images, videos and music from these hosts. Needed to edit a post the user reshares, to use a song, to analyze a reel the user picks, and to download media the user selects. |
| `storage` | Saves settings, the user's Grow data (predictions, follower history) and the dashboard data on the device. |
| `unlimitedStorage` | Scheduled posts store the prepared video until it is published; videos can exceed the default quota. |
| `alarms` | Wakes the extension at the time a user scheduled a post. |
| `notifications` | Tells the user when a scheduled post was published, failed or was missed. |
| `downloads` | Saves posts the user chose to download into Downloads/Instagram/. |

**Remote code:** none. All code is in the package. No `eval`, no remote scripts.

**Data use:** the extension does not collect or transmit user data to the developer or third parties.
